"""Ready-made boundaries for the Data Explorers: India districts and canal command areas
(India-WRIS and state WRIS layers, built by scripts/build_command_areas.py).

Each dataset is a FlatGeobuf in WGS84. The file is read from BOUNDARY_DIR when present
(local development), otherwise downloaded once from the project S3 bucket and revalidated
against its ETag every TLAB_LAYER_TTL seconds.

The list endpoint returns a compact search index (name, state, district, area) built once per
file version; the geometry endpoint reads only the selected features from the file by FID, so
the full geometries never stay in memory.
"""

from __future__ import annotations

import dataclasses
import hashlib
import logging
import os
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

import geopandas as gpd
import orjson
import pandas as pd
import pyogrio
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from shapely.geometry import mapping
from shapely.ops import unary_union
from shapely.validation import make_valid

from .layers import BUCKET, TTL_SECONDS, _s3

log = logging.getLogger(__name__)

router = APIRouter(prefix="/fwa-api/boundaries")

ROOT = Path(__file__).resolve().parent.parent
BOUNDARY_DIR = Path(os.environ.get("BOUNDARY_DIR", ROOT / "data" / "boundaries"))
CACHE_DIR = Path(os.environ.get("BOUNDARY_CACHE_DIR", Path(tempfile.gettempdir()) / "welllabs-boundaries"))
# Equal-area CRS for km² in the index
AREA_CRS = 6933
# Features read at a time while indexing: the district file is 50 MB of detailed outlines,
# which take ~350 MB as shapes if read whole
BATCH = int(os.environ.get("BOUNDARY_INDEX_BATCH", "64"))
# Bump when Entry or a build function changes, so saved indexes are rebuilt
INDEX_FORMAT = "1"

STATES = {
    "AN": "Andaman and Nicobar Islands", "AP": "Andhra Pradesh", "AR": "Arunachal Pradesh", "AS": "Assam",
    "BR": "Bihar", "CG": "Chhattisgarh", "CH": "Chandigarh", "DD": "Daman and Diu",
    "DL": "Delhi", "DN": "Dadra and Nagar Haveli", "GA": "Goa", "GJ": "Gujarat", "HP": "Himachal Pradesh",
    "HR": "Haryana", "JH": "Jharkhand", "JK": "Jammu and Kashmir", "KA": "Karnataka", "KL": "Kerala",
    "LD": "Lakshadweep", "LK": "Ladakh", "MH": "Maharashtra", "MS": "Maharashtra", "ML": "Meghalaya",
    "MN": "Manipur", "MP": "Madhya Pradesh", "MZ": "Mizoram", "NL": "Nagaland", "OD": "Odisha", "OR": "Odisha",
    "PB": "Punjab", "PY": "Puducherry", "RJ": "Rajasthan", "SK": "Sikkim", "TN": "Tamil Nadu", "TR": "Tripura",
    "TS": "Telangana", "UK": "Uttarakhand", "UP": "Uttar Pradesh", "WB": "West Bengal",
}


def _text(value) -> str:
    return "" if value is None or pd.isna(value) else str(value).strip()


def _state(code) -> str:
    code = _text(code).upper()
    return STATES.get(code, code)


@dataclass
class Entry:
    id: str
    name: str
    fids: list[int]
    state: str = ""
    district: str = ""
    area_km2: float = 0.0
    extra: dict = field(default_factory=dict)

    def public(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "state": self.state,
            "district": self.district,
            "areaKm2": round(self.area_km2, 1),
            **self.extra,
        }


class _Source:
    """One FlatGeobuf, local or from S3, with a search index rebuilt when the file changes."""

    def __init__(self, key_env: str, default_key: str, build: Callable[["_Source", Path], list[Entry]]):
        self.key = os.environ.get(key_env, default_key)
        self.key_env = key_env
        self.build = build
        self.lock = threading.Lock()
        self.path: Optional[Path] = None
        self.etag: Optional[str] = None
        self.checked = 0.0
        self.entries: dict[str, Entry] = {}
        self.body: Optional[bytes] = None

    def _local(self) -> Optional[Path]:
        p = BOUNDARY_DIR / self.key
        return p if p.is_file() else None

    def _refresh(self) -> None:
        local = self._local()
        if local is not None:
            version = f"{local.stat().st_mtime_ns}:{local.stat().st_size}"
            if version != self.etag:
                self._load(local, version)
            return
        if not BUCKET:
            raise HTTPException(
                status_code=503,
                detail=f"{self.key} is not in {BOUNDARY_DIR} and no layer bucket is configured (set AWS_S3_BUCKET_NAME).",
            )
        if self.path is not None and time.monotonic() - self.checked < TTL_SECONDS:
            return
        s3 = _s3()
        try:
            head = s3.head_object(Bucket=BUCKET, Key=self.key)
            if self.path is not None and head["ETag"] == self.etag:
                self.checked = time.monotonic()
                return
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            tag = head["ETag"].strip('"')
            dest = CACHE_DIR / f"{tag}-{Path(self.key).name}"
            if not dest.is_file():
                tmp = dest.with_suffix(".part")
                s3.download_file(BUCKET, self.key, str(tmp))
                tmp.replace(dest)
        except (ClientError, BotoCoreError) as e:
            if self.path is not None:
                log.warning("Serving cached %s; could not revalidate s3://%s/%s: %s", self.key_env, BUCKET, self.key, e)
                self.checked = time.monotonic()
                return
            raise HTTPException(status_code=502, detail=f"Could not read s3://{BUCKET}/{self.key}: {e}") from e
        self._load(dest, head["ETag"])
        self.checked = time.monotonic()

    def _saved(self, version: str) -> Path:
        """Where the index of this file version is kept, so a restart or deploy does not rebuild it."""
        parts = [INDEX_FORMAT, self.key, version]
        if self is COMMANDS:
            # Command areas are labelled from the district map, so its version is part of theirs
            with DISTRICTS.lock:
                DISTRICTS._refresh()
                parts.append(DISTRICTS.etag or "")
        digest = hashlib.sha1("|".join(parts).encode()).hexdigest()[:16]
        return CACHE_DIR / f"index-{Path(self.key).stem}-{digest}.json"

    def _load(self, path: Path, version: str) -> None:
        saved = self._saved(version)
        try:
            entries = [Entry(**e) for e in orjson.loads(saved.read_bytes())]
        except (OSError, ValueError, TypeError):
            entries = None
        if entries is None:
            try:
                entries = self.build(self, path)
            except HTTPException:
                raise
            except Exception as e:
                raise HTTPException(status_code=502, detail=f"Could not index {self.key}: {e}") from e
            try:
                CACHE_DIR.mkdir(parents=True, exist_ok=True)
                for old in CACHE_DIR.glob(f"index-{Path(self.key).stem}-*.json"):
                    old.unlink(missing_ok=True)
                tmp = saved.with_suffix(".part")
                tmp.write_bytes(orjson.dumps([dataclasses.asdict(e) for e in entries]))
                tmp.replace(saved)
            except OSError as e:
                log.warning("Could not save the %s index: %s", self.key, e)
        entries.sort(key=lambda e: (e.name.lower(), e.state, e.district))
        self.entries = {e.id: e for e in entries}
        self.body = orjson.dumps({"items": [e.public() for e in entries]})
        old = self.path
        self.path, self.etag = path, version
        if old is not None and old != path and old.parent == CACHE_DIR:
            old.unlink(missing_ok=True)

    def index(self) -> bytes:
        with self.lock:
            self._refresh()
            assert self.body is not None
            return self.body

    def feature(self, entry_id: str) -> dict:
        with self.lock:
            self._refresh()
            entry = self.entries.get(entry_id)
            path = self.path
        if entry is None or path is None:
            raise HTTPException(status_code=404, detail="Unknown boundary; reload the list and pick it again.")
        gdf = pyogrio.read_dataframe(path, fids=entry.fids, columns=[])
        geom = unary_union([make_valid(g) for g in gdf.geometry if g is not None and not g.is_empty])
        return {
            "type": "FeatureCollection",
            "features": [{"type": "Feature", "properties": entry.public(), "geometry": mapping(geom)}],
        }


def _batches(path: Path, columns: list[str]):
    """The file's non-empty features, BATCH at a time, indexed by FID, so the whole file's shapes never sit in memory."""
    total = pyogrio.read_info(path)["features"]
    for skip in range(0, total, BATCH):
        gdf = pyogrio.read_dataframe(path, columns=columns, fid_as_index=True, skip_features=skip, max_features=BATCH)
        if gdf.crs is None:
            gdf = gdf.set_crs(4326)
        elif not gdf.crs.equals("EPSG:4326"):
            raise ValueError(f"expected WGS84, got {gdf.crs}")
        yield gdf[gdf.geometry.notna() & ~gdf.geometry.is_empty]


def _summaries(path: Path, columns: list[str], points: bool = False) -> pd.DataFrame:
    """Attributes, area in km² and (with points) a point inside each feature, without the outlines."""
    parts = []
    for gdf in _batches(path, columns):
        df = pd.DataFrame(gdf.drop(columns="geometry"))
        df["area_km2"] = gdf.geometry.to_crs(AREA_CRS).area / 1e6
        if points:
            df["point"] = gdf.geometry.representative_point()
        parts.append(df)
    return pd.concat(parts) if parts else pd.DataFrame(columns=[*columns, "area_km2"])


def _build_districts(_: _Source, path: Path) -> list[Entry]:
    df = _summaries(path, ["district_c", "District", "State"])
    return [
        Entry(
            id=_text(row.district_c) or str(fid),
            name=_text(row.District) or f"District {fid}",
            fids=[int(fid)],
            state=_state(row.State),
            area_km2=float(row.area_km2),
        )
        for fid, row in df.iterrows()
    ]


def _districts_at(points: gpd.GeoDataFrame) -> Optional[pd.DataFrame]:
    """District and state for each point, to label canal commands that have no name or state."""
    try:
        with DISTRICTS.lock:
            DISTRICTS._refresh()
            path = DISTRICTS.path
        if path is None:
            return None
        found = []
        for districts in _batches(path, ["District", "State"]):
            hits = gpd.sjoin(points, districts, how="inner", predicate="within")
            found.append(hits[["District", "State"]])
        hits = pd.concat(found)
        return hits[~hits.index.duplicated()].reindex(points.index)
    except Exception as e:
        log.warning("Canal commands indexed without district names: %s", e)
        return None


# Where each command area came from, as shown in the explorer's list
COMMAND_SOURCES = {
    "wris-wrp": ("India-WRIS · Projects", "India-WRIS Water Resource Projects: CWC major, medium and ERM project commands"),
    "wris-cwc": ("India-WRIS · CWC (older)", "India-WRIS CWC command areas, the earlier national layer"),
    "apsac": ("APSAC · Andhra Pradesh", "Andhra Pradesh Space Applications Centre: major and medium commands"),
    "kgis": ("KGIS · Karnataka WRD", "Karnataka GIS (KSRSAC): Water Resources Department command areas"),
    "bihar-wrd": ("Bihar WRD · FMISC", "Bihar Water Resources Department (FMISC) GIS: Eastern Gandak command"),
    "nhp-bihar": ("NHP GIS · Bihar", "National Hydrology Project GIS gateway: Bihar canal commands"),
    "nhp-wb-rvc": ("NHP GIS · West Bengal", "National Hydrology Project GIS gateway: West Bengal river valley corporation commands"),
    "wbadmip": ("WBADMIP · West Bengal", "West Bengal Accelerated Development of Minor Irrigation Project: scheme commands"),
}


# Sources whose polygons are each their own scheme, never parts of one project
SEPARATE_SOURCES = {"wbadmip"}


def _build_commands(_: _Source, path: Path) -> list[Entry]:
    """Command areas from scripts/build_command_areas.py: one row per polygon, with its source."""
    gdf = _summaries(path, ["name", "state", "type", "status", "code", "cca_ha", "source", "detail"], points=True)
    area = gdf["area_km2"]
    points = gpd.GeoDataFrame(geometry=gpd.GeoSeries(gdf.pop("point").to_numpy(), index=gdf.index, crs=4326))

    district = pd.Series("", index=gdf.index)
    district_state = pd.Series("", index=gdf.index)
    hits = _districts_at(points)
    if hits is not None:
        district = hits["District"].map(_text)
        district_state = hits["State"].map(_state)

    # One entry per project in a state and source; a project drawn in several parts stays one entry
    groups: dict[tuple[str, str, str], list[int]] = {}
    for fid, row in gdf.iterrows():
        name = _text(row["name"])
        # Today's state from the district map (Telangana split from Andhra Pradesh), else the layer's own
        state = district_state.loc[fid] or _state(row["state"])
        source = _text(row["source"])
        # Minor schemes are separate sites even when two share a village name
        merge = name and source not in SEPARATE_SOURCES
        key = (source, name.lower(), state) if merge else (source, f"#{fid}", state)
        groups.setdefault(key, []).append(int(fid))

    entries = []
    for (source, _, state), fids in groups.items():
        first = gdf.loc[fids[0]]
        name = _text(first["name"])
        codes = sorted({_text(gdf.loc[f, "code"]) for f in fids} - {""})
        districts = sorted({district.loc[f] for f in fids} - {""})
        cca = gdf.loc[fids, "cca_ha"].dropna()
        extra = {
            "type": _text(first["type"]),
            "status": _text(first["status"]),
            "parts": len(fids),
            "source": source,
            "sourceLabel": COMMAND_SOURCES.get(source, (source, ""))[0],
            "sourceName": COMMAND_SOURCES.get(source, (source, source))[1],
        }
        if len(cca):
            extra["ccaHa"] = round(float(cca.max()))
        detail = _text(first["detail"])
        if detail:
            extra["detail"] = detail
        entries.append(
            Entry(
                id=f"{source}-{codes[0] if codes else 'f' + str(fids[0])}",
                name=name or f"Unnamed command {codes[0] if codes else fids[0]}",
                fids=fids,
                state=state,
                district=", ".join(districts[:3]) + ("…" if len(districts) > 3 else ""),
                area_km2=float(area.loc[fids].sum()),
                extra=extra,
            )
        )
    # Codes repeat across a few groups; keep ids unique
    seen: dict[str, int] = {}
    for e in entries:
        n = seen.get(e.id, 0)
        seen[e.id] = n + 1
        if n:
            e.id = f"{e.id}-{n}"
    return entries


DISTRICTS = _Source("BOUNDARY_DISTRICTS_KEY", "India_District.fgb", _build_districts)
COMMANDS = _Source("BOUNDARY_COMMANDS_KEY", "India_Command_Areas.fgb", _build_commands)
SOURCES = {"districts": DISTRICTS, "commands": COMMANDS}


def _source(dataset: str) -> _Source:
    src = SOURCES.get(dataset)
    if src is None:
        raise HTTPException(status_code=404, detail=f"Unknown boundary set {dataset!r}.")
    return src


@router.get("/{dataset}")
def boundary_index(dataset: str):
    """Every boundary in the set, for the explorer's search box (no geometry)."""
    return Response(_source(dataset).index(), media_type="application/json", headers={"Cache-Control": "no-cache"})


@router.get("/{dataset}/{entry_id}")
def boundary_feature(dataset: str, entry_id: str):
    """One boundary as a WGS84 FeatureCollection, ready for /fwa-api/agri/region/cells."""
    body = orjson.dumps(_source(dataset).feature(entry_id))
    return Response(body, media_type="application/geo+json", headers={"Cache-Control": "no-cache"})
