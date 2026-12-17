"""Saved Data Explorer projects (an area of interest and its loaded data), one list per signed-in user.

Stored in PostGIS (DATABASE_URL). Each project has a random UUID, used in its URL. Its data
(the region grid and the per-cell results the explorer loaded) is kept gzip-compressed, so a
project reopens without querying the data providers again. Every request must carry the Authentik access token as
`Authorization: Bearer …`; the token is checked against Authentik's userinfo endpoint and the
AOIs are keyed by the user's `sub`. Without DATABASE_URL the endpoints answer 503, and the rest
of the API is unaffected.
"""

from __future__ import annotations

import json
import os
import uuid
import zlib
import threading
import time
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix="/fwa-api/explorer/aois")

MAX_AOIS_PER_USER = 200
MAX_BOUNDARY_BYTES = 5_000_000
MAX_DATA_GZ_BYTES = 80_000_000
MAX_DATA_JSON_BYTES = 800_000_000
DATA_VERSION = 1

SCHEMA = """
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE IF NOT EXISTS explorer_aois (
    id          bigserial PRIMARY KEY,
    owner_sub   text NOT NULL,
    owner_email text,
    name        text NOT NULL,
    source      text NOT NULL,
    boundary    geometry(MultiPolygon, 4326) NOT NULL,
    area_km2    double precision NOT NULL,
    cell_count  integer NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    opened_at   timestamptz
);
CREATE INDEX IF NOT EXISTS explorer_aois_owner_idx ON explorer_aois (owner_sub, created_at DESC);
CREATE INDEX IF NOT EXISTS explorer_aois_boundary_idx ON explorer_aois USING gist (boundary);
ALTER TABLE explorer_aois ADD COLUMN IF NOT EXISTS uid uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS explorer_aois_uid_idx ON explorer_aois (uid);
ALTER TABLE explorer_aois ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
-- The project's loaded data: gzip of {version, region, cells, failedCells}
ALTER TABLE explorer_aois ADD COLUMN IF NOT EXISTS data bytea;
ALTER TABLE explorer_aois ADD COLUMN IF NOT EXISTS data_at timestamptz;
ALTER TABLE explorer_aois ADD COLUMN IF NOT EXISTS data_bytes integer;
ALTER TABLE explorer_aois DROP COLUMN IF EXISTS snapshot;
ALTER TABLE explorer_aois DROP COLUMN IF EXISTS snapshot_at;
"""

_schema_ready = False
_schema_lock = threading.Lock()


def _dsn() -> str:
    dsn = os.environ.get("DATABASE_URL", "").strip()
    if not dsn:
        raise HTTPException(status_code=503, detail="Saving AOIs is not set up on this server.")
    return dsn


def _connect():
    global _schema_ready
    import psycopg  # imported here so the API boots even where psycopg is missing

    conn = psycopg.connect(_dsn(), connect_timeout=5, autocommit=True)
    if not _schema_ready:
        with _schema_lock:
            if not _schema_ready:
                conn.execute(SCHEMA)
                _schema_ready = True
    return conn


# ── Authentik token → user ────────────────────────────────────

# Projects belong to the Data Explorers, so their tokens come from the Data Explorer app
_AUTHORITY = (
    os.environ.get("OIDC_AUTHORITY")
    or os.environ.get("VITE_EXPLORER_OIDC_AUTHORITY")
    or os.environ.get("VITE_OIDC_AUTHORITY")
    or ""
).strip()
_userinfo_url: Optional[str] = None
_token_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_TOKEN_TTL = 300


def _userinfo_endpoint() -> str:
    global _userinfo_url
    if _userinfo_url:
        return _userinfo_url
    if not _AUTHORITY:
        raise HTTPException(status_code=503, detail="Sign-in is not set up on this server.")
    base = _AUTHORITY if _AUTHORITY.endswith("/") else _AUTHORITY + "/"
    try:
        r = httpx.get(base + ".well-known/openid-configuration", timeout=10)
        r.raise_for_status()
        _userinfo_url = r.json()["userinfo_endpoint"]
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not reach the sign-in server: {exc}") from exc
    return _userinfo_url


def _user(authorization: Optional[str]) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in to view and save projects.")
    token = authorization[7:].strip()
    now = time.time()
    hit = _token_cache.get(token)
    if hit and hit[0] > now:
        return hit[1]
    try:
        r = httpx.get(_userinfo_endpoint(), headers={"Authorization": f"Bearer {token}"}, timeout=10)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail=f"Could not reach the sign-in server: {exc}") from exc
    if r.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Your sign-in has expired. Sign in again.")
    if r.status_code != 200 or not r.json().get("sub"):
        raise HTTPException(status_code=502, detail="The sign-in server gave an unexpected answer.")
    info = r.json()
    if len(_token_cache) > 1000:
        _token_cache.clear()
    _token_cache[token] = (now + _TOKEN_TTL, info)
    return info


# ── Endpoints ─────────────────────────────────────────────────

class AoiIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    source: str = Field(default="upload", max_length=40)
    boundary: dict[str, Any]
    cellCount: int = Field(default=0, ge=0)


class AoiRename(BaseModel):
    name: str = Field(min_length=1, max_length=200)


def _geometry(boundary: dict[str, Any]) -> str:
    """A FeatureCollection, Feature or bare geometry → one GeoJSON geometry for ST_GeomFromGeoJSON."""
    text = json.dumps(boundary)
    if len(text) > MAX_BOUNDARY_BYTES:
        raise HTTPException(status_code=413, detail="This boundary is too detailed to save.")
    kind = boundary.get("type")
    if kind == "FeatureCollection":
        geoms = [f.get("geometry") for f in boundary.get("features", []) if f.get("geometry")]
        if not geoms:
            raise HTTPException(status_code=400, detail="The boundary has no geometry.")
        if len(geoms) == 1:
            return json.dumps(geoms[0])
        return json.dumps({"type": "GeometryCollection", "geometries": geoms})
    if kind == "Feature":
        return json.dumps(boundary.get("geometry"))
    return text


def _row(r: tuple) -> dict[str, Any]:
    return {
        "id": str(r[0]),
        "name": r[1],
        "source": r[2],
        "areaKm2": r[3],
        "cellCount": r[4],
        "createdAt": r[5].isoformat() if r[5] else None,
        "openedAt": r[6].isoformat() if r[6] else None,
        "updatedAt": r[7].isoformat() if r[7] else None,
        "bounds": [round(v, 6) for v in r[8:12]],
        "dataAt": r[12].isoformat() if r[12] else None,
        "dataBytes": r[13],
    }


_LIST_COLS = """uid, name, source, area_km2, cell_count, created_at, opened_at, updated_at,
    ST_XMin(boundary), ST_YMin(boundary), ST_XMax(boundary), ST_YMax(boundary), data_at, data_bytes"""
_N = 14


def _uid(project_id: str) -> str:
    try:
        return str(uuid.UUID(project_id))
    except ValueError:
        raise HTTPException(status_code=404, detail="Project not found.") from None


# A light outline for the project card thumbnails: simplified to ~1/300 of the boundary's size and
# projected to Web Mercator (EPSG:3857, metres) as an SVG path, whose y axis points down (y = -northing)
_OUTLINE = """ST_AsSVG(ST_Transform(ST_SimplifyPreserveTopology(boundary,
    greatest(ST_XMax(boundary) - ST_XMin(boundary), ST_YMax(boundary) - ST_YMin(boundary)) / 300), 3857), 0, 0)"""


@router.get("")
def list_aois(authorization: Optional[str] = Header(default=None)):
    user = _user(authorization)
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT {_LIST_COLS}, {_OUTLINE} FROM explorer_aois WHERE owner_sub = %s "
            "ORDER BY coalesce(opened_at, updated_at) DESC",
            (user["sub"],),
        ).fetchall()
    return {"aois": [{**_row(r[:_N]), "outline": r[_N]} for r in rows]}


@router.post("")
def create_aoi(body: AoiIn, authorization: Optional[str] = Header(default=None)):
    user = _user(authorization)
    geom = _geometry(body.boundary)
    with _connect() as conn:
        (count,) = conn.execute("SELECT count(*) FROM explorer_aois WHERE owner_sub = %s", (user["sub"],)).fetchone()
        if count >= MAX_AOIS_PER_USER:
            raise HTTPException(
                status_code=409, detail=f"You can keep up to {MAX_AOIS_PER_USER} projects. Delete some first."
            )
        try:
            row = conn.execute(
                f"""INSERT INTO explorer_aois (owner_sub, owner_email, name, source, boundary, area_km2, cell_count, opened_at)
                SELECT %s, %s, %s, %s, g, ST_Area(g::geography) / 1e6, %s, now()
                FROM (SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))), 3)) AS g) s
                RETURNING {_LIST_COLS}""",
                (user["sub"], user.get("email"), body.name.strip(), body.source, body.cellCount, geom),
            ).fetchone()
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Could not save this boundary: {exc}") from exc
    return _row(row)


@router.get("/{project_id}")
def get_aoi(project_id: str, authorization: Optional[str] = Header(default=None)):
    """One project with its boundary as a FeatureCollection; also marks it as opened."""
    user = _user(authorization)
    with _connect() as conn:
        row = conn.execute(
            f"""UPDATE explorer_aois SET opened_at = now() WHERE uid = %s AND owner_sub = %s
            RETURNING {_LIST_COLS}, ST_AsGeoJSON(boundary, 6)""",
            (_uid(project_id), user["sub"]),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found.")
    out = _row(row[:_N])
    out["boundary"] = {
        "type": "FeatureCollection",
        "features": [{"type": "Feature", "geometry": json.loads(row[_N]), "properties": {"name": out["name"]}}],
    }
    return out


def _check_data(raw: bytes) -> None:
    """The body must be gzip of a JSON project: {version, region, cells, failedCells}."""
    if len(raw) > MAX_DATA_GZ_BYTES:
        raise HTTPException(status_code=413, detail="This project's data is too large to save.")
    try:
        d = zlib.decompressobj(16 + zlib.MAX_WBITS)
        text = d.decompress(raw, MAX_DATA_JSON_BYTES)
        if d.unconsumed_tail:
            raise HTTPException(status_code=413, detail="This project's data is too large to save.")
        doc = json.loads(text)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Project data must be gzip-compressed JSON.") from exc
    region = doc.get("region") if isinstance(doc, dict) else None
    if (
        not isinstance(doc, dict)
        or doc.get("version") != DATA_VERSION
        or not isinstance(region, dict)
        or not isinstance(region.get("grid"), dict)
        or not isinstance(region.get("boundary"), dict)
        or not isinstance(doc.get("cells"), list)
    ):
        raise HTTPException(status_code=400, detail="Project data is not in the expected shape.")


@router.put("/{project_id}/data")
async def put_data(project_id: str, request: Request, authorization: Optional[str] = Header(default=None)):
    """Store the project's loaded data (gzip JSON body), replacing the older copy."""
    user = _user(authorization)
    uid = _uid(project_id)
    raw = await request.body()
    _check_data(raw)
    with _connect() as conn:
        row = conn.execute(
            f"""UPDATE explorer_aois SET data = %s, data_at = now(), data_bytes = %s, updated_at = now()
            WHERE uid = %s AND owner_sub = %s RETURNING {_LIST_COLS}""",
            (raw, len(raw), uid, user["sub"]),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found.")
    return _row(row)


@router.get("/{project_id}/data")
def get_data(project_id: str, authorization: Optional[str] = Header(default=None)):
    """The saved data as stored (gzip JSON), or 404 when the project has none yet."""
    user = _user(authorization)
    with _connect() as conn:
        row = conn.execute(
            "SELECT data FROM explorer_aois WHERE uid = %s AND owner_sub = %s", (_uid(project_id), user["sub"])
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found.")
    if row[0] is None:
        raise HTTPException(status_code=404, detail="This project has no saved data yet.")
    return Response(content=bytes(row[0]), media_type="application/gzip", headers={"Cache-Control": "no-store"})


@router.patch("/{project_id}")
def rename_aoi(project_id: str, body: AoiRename, authorization: Optional[str] = Header(default=None)):
    user = _user(authorization)
    with _connect() as conn:
        row = conn.execute(
            f"UPDATE explorer_aois SET name = %s, updated_at = now() WHERE uid = %s AND owner_sub = %s "
            f"RETURNING {_LIST_COLS}",
            (body.name.strip(), _uid(project_id), user["sub"]),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found.")
    return _row(row)


@router.delete("/{project_id}")
def delete_aoi(project_id: str, authorization: Optional[str] = Header(default=None)):
    user = _user(authorization)
    with _connect() as conn:
        cur = conn.execute("DELETE FROM explorer_aois WHERE uid = %s AND owner_sub = %s", (_uid(project_id), user["sub"]))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Project not found.")
    return {"deleted": project_id}
