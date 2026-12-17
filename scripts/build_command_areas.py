"""Build one national file of canal command areas from the public WRIS archives.

Sources (ArcGIS REST, queried page by page):
  wris-wrp   India-WRIS Water Resource Projects: major, medium and ERM project commands (CWC)
  wris-cwc   India-WRIS CWC command areas (the older national layer)
  apsac      Andhra Pradesh Space Applications Centre: major and medium commands
  kgis       Karnataka GIS (KSRSAC), Water Resources Department command areas
  bihar-wrd  Bihar WRD (FMISC): Eastern Gandak command
  nhp-bihar  National Hydrology Project GIS gateway: Bihar canal commands
  nhp-wb-rvc National Hydrology Project GIS gateway: West Bengal river valley corporation commands
  wbadmip    West Bengal Accelerated Development of Minor Irrigation: scheme commands

Every polygon keeps its source, so the Data Explorer can say where each boundary came from.
Output: data/boundaries/India_Command_Areas.fgb (WGS84). Upload it to the layer bucket under
BOUNDARY_COMMANDS_KEY for the servers.

    api/.venv/bin/python scripts/build_command_areas.py
"""

from __future__ import annotations

import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "boundaries" / "India_Command_Areas.fgb"
# Raw downloads, reused on the next run; delete the folder to fetch everything again
CACHE = ROOT / "data" / "boundaries" / ".command_cache"

WRIS = "https://arc.indiawris.gov.in/server/rest/services"
APSAC = "https://apsac.ap.gov.in/gisserver/rest/services"
KGIS = "https://kgis.ksrsac.in/kgismaps/rest/services"
NHP = "https://nhpgw.wb.gov.in/gisserver/rest/services"
BIHAR = "https://gis.fmiscwrdbihar.gov.in/arcgis/rest/services"

STATUS = {
    "COMPLETED": "Completed", "ONGOING": "Ongoing", "PRPOSED": "Proposed", "PROPOSED": "Proposed",
    "MJC": "Completed", "MJO": "Ongoing", "MDC": "Completed", "MDO": "Ongoing",
}


def _get(url: str, params: dict, tries: int = 4) -> dict:
    q = url + "?" + urllib.parse.urlencode(params)
    for attempt in range(tries):
        try:
            req = urllib.request.Request(q, headers={"User-Agent": "welllabs-command-areas/1.0"})
            with urllib.request.urlopen(req, timeout=120) as r:
                body = json.load(r)
            if "error" in body:
                raise RuntimeError(body["error"])
            return body
        except Exception as e:
            if attempt == tries - 1:
                raise
            print(f"    retry {attempt + 1}: {e}", file=sys.stderr)
            time.sleep(3 * (attempt + 1))
    raise AssertionError


def _esri_polygon(g: dict | None) -> dict | None:
    """Esri JSON rings → GeoJSON: clockwise rings are outer shells, the others holes in them."""
    rings = [r for r in (g or {}).get("rings", []) if len(r) >= 4]
    if not rings:
        return None
    shells, holes = [], []
    for r in rings:
        area = sum(x0 * y1 - x1 * y0 for (x0, y0, *_), (x1, y1, *_) in zip(r, r[1:]))
        (shells if area < 0 else holes).append(r)
    if not shells:
        shells, holes = holes, []
    polys = [[s] for s in shells]
    for h in holes:
        hp = Polygon(h)
        for poly in polys:
            if Polygon(poly[0]).contains(hp.representative_point()):
                poly.append(h)
                break
    return {"type": "MultiPolygon", "coordinates": polys}


def fetch(layer: str, batch: int = 50) -> list[dict]:
    """Every feature of an ArcGIS layer as GeoJSON in WGS84, fetched by object id."""
    cached = CACHE / (urllib.parse.quote(layer, safe="") + ".json")
    if cached.is_file():
        out = json.loads(cached.read_text())
        print(f"    {len(out)} from cache", file=sys.stderr)
        return out
    ids = sorted(_get(f"{layer}/query", {"where": "1=1", "returnIdsOnly": "true", "f": "json"})["objectIds"] or [])
    out: list[dict] = []
    fmt = "geojson"
    for i in range(0, len(ids), batch):
        part = ids[i : i + batch]
        params = {"objectIds": ",".join(map(str, part)), "outFields": "*", "outSR": 4326, "geometryPrecision": 6}
        try:
            body = _get(f"{layer}/query", {**params, "f": fmt}, tries=1 if fmt == "geojson" else 4)
        except Exception:
            if fmt != "geojson":
                raise
            # Older ArcGIS servers (before 10.4) answer only in Esri JSON
            fmt = "json"
            body = _get(f"{layer}/query", {**params, "f": fmt})
        if fmt == "json":
            body = {
                "features": [
                    {"type": "Feature", "properties": f.get("attributes") or {}, "geometry": _esri_polygon(f.get("geometry"))}
                    for f in body.get("features", [])
                ]
            }
        out += body.get("features", [])
        print(f"    {len(out)}/{len(ids)}", end="\r", file=sys.stderr)
    print(f"    {len(out)}/{len(ids)}", file=sys.stderr)
    CACHE.mkdir(parents=True, exist_ok=True)
    cached.write_text(json.dumps(out))
    return out


def _polygons(g):
    """The polygon parts of a geometry, valid; None when there are none."""
    if g is None or g.is_empty:
        return None
    g = make_valid(g)
    if isinstance(g, (Polygon, MultiPolygon)):
        return g
    parts = [p for p in getattr(g, "geoms", []) if isinstance(p, (Polygon, MultiPolygon)) and not p.is_empty]
    return unary_union(parts) if parts else None


def _s(v) -> str:
    return "" if v is None else str(v).strip()


def _num(v) -> float | None:
    try:
        f = float(v)
        return f if f > 0 else None
    except (TypeError, ValueError):
        return None


def _status(v) -> str:
    s = _s(v)
    return STATUS.get(s.upper(), s.capitalize() if s.isupper() else s)


def rows_wris_wrp() -> list[dict]:
    rows = []
    for f in fetch(f"{WRIS}/DataDownload/Water_Resource_Project_Data/FeatureServer/7"):
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        rows.append(
            dict(
                name=_s(p.get("cname")).title() if _s(p.get("cname")).isupper() else _s(p.get("cname")),
                state=_s(p.get("state")),
                type=_s(p.get("type")),
                status=_status(p.get("status")),
                code=_s(p.get("cmdcode")) or _s(p.get("prjcode")),
                cca_ha=_num(p.get("cca")),
                source="wris-wrp",
                geometry=f.get("geometry"),
            )
        )
    return rows


def rows_wris_cwc() -> list[dict]:
    rows = []
    for f in fetch(f"{WRIS}/DataDownload/Water_Resource_Project_Data/FeatureServer/8"):
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        rows.append(
            dict(
                name=_s(p.get("cname")),
                state=_s(p.get("state")),
                type=_s(p.get("type")),
                status=_status(p.get("status")),
                code=_s(p.get("cmdcode")),
                cca_ha=None,
                source="wris-cwc",
                geometry=f.get("geometry"),
            )
        )
    return rows


def rows_apsac() -> list[dict]:
    rows = []
    for layer, kind in ((10, "Major"), (11, "Medium")):
        for f in fetch(f"{APSAC}/HYDROLOGY/hydrology_final_ap/MapServer/{layer}"):
            p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
            ac = _num(p.get("ayacut_ac"))
            rows.append(
                dict(
                    name=_s(p.get("name")) or _s(p.get("name_short")),
                    state="AP",
                    type=kind,
                    status=_status(p.get("status")),
                    code="",
                    cca_ha=round(ac * 0.404686, 1) if ac else None,
                    source="apsac",
                    geometry=f.get("geometry"),
                )
            )
    return rows


def rows_kgis() -> list[dict]:
    rows = []
    for f in fetch(f"{KGIS}/WR/Water_Resource/MapServer/11"):
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        name = _s(p.get("command_ar")) or _s(p.get("project_na"))
        rows.append(
            dict(
                name=name,
                state="KA",
                type="",
                status="",
                code=_s(p.get("commandarea_code")),
                cca_ha=None,
                source="kgis",
                geometry=f.get("geometry"),
                detail=_zone(_s(p.get("zone"))),
            )
        )
    return rows


def _zone(z: str) -> str:
    return z if not z or "zone" in z.lower() else f"{z} zone"


def _bihar(features: list[dict], source: str, fallback: str) -> list[dict]:
    rows = []
    for f in features:
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        canal = _s(p.get("canal"))
        rows.append(
            dict(
                name=_s(p.get("command")) or fallback,
                state="BR",
                type="",
                status="",
                code="",
                cca_ha=None,
                source=source,
                geometry=f.get("geometry"),
                detail=canal,
            )
        )
    return rows


def rows_bihar_wrd() -> list[dict]:
    return _bihar(fetch(f"{BIHAR}/MMC/GIS_Canal_MMC/MapServer/1"), "bihar-wrd", "Eastern Gandak Command")


def rows_nhp_bihar() -> list[dict]:
    return _bihar(fetch(f"{NHP}/test/BH_cmd/MapServer/1"), "nhp-bihar", "")


def rows_nhp_wb_rvc() -> list[dict]:
    rows = []
    for f in fetch(f"{NHP}/WBADMIP/BaseLayers/MapServer/13"):
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        rows.append(
            dict(name=_s(p.get("name")), state="WB", type="Major", status="", code="", cca_ha=None,
                 source="nhp-wb-rvc", geometry=f.get("geometry"), detail="River valley corporation")
        )
    return rows


# WBADMIP scheme codes, most specific first
WB_SCHEME = [
    ("SFMIS", "Surface-flow minor irrigation"), ("SFIS", "Surface-flow irrigation"),
    ("MINI", "Mini river lift irrigation"), ("MIDI", "Midi river lift irrigation"), ("RLI", "River lift irrigation"),
    ("LDTW", "Large-diameter tube well"), ("MDTW", "Medium-duty tube well"), ("STW", "Shallow tube well"),
    ("PDW", "Pump dug well"), ("WDS", "Water detention structure"), ("CD", "Check dam"),
    ("SPRINKLER", "Sprinkler"), ("TW", "Tube well"), ("LI", "Lift irrigation"),
]


def _wb_scheme(*codes) -> str:
    for code in codes:
        c = _s(code).upper().replace(" ", "")
        for key, label in WB_SCHEME:
            if c.startswith(key):
                return label
    return ""


def rows_wbadmip() -> list[dict]:
    rows = []
    for f in fetch(f"{NHP}/WBADMIP/BaseLayers/MapServer/3"):
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        rows.append(
            dict(
                name=_s(p.get("schemename")).title(),
                state="WB",
                type="Minor",
                status="",
                code="",
                cca_ha=_num(p.get("cmdarea")),
                source="wbadmip",
                geometry=f.get("geometry"),
                detail=_wb_scheme(p.get("schemetype"), p.get("schm_type")),
            )
        )
    return rows


def main() -> None:
    rows: list[dict] = []
    for label, fn in (
        ("India-WRIS water resource project commands", rows_wris_wrp),
        ("India-WRIS CWC command areas", rows_wris_cwc),
        ("APSAC Andhra Pradesh commands", rows_apsac),
        ("KGIS Karnataka command areas", rows_kgis),
        ("Bihar WRD Eastern Gandak command", rows_bihar_wrd),
        ("NHP Bihar canal commands", rows_nhp_bihar),
        ("NHP West Bengal river valley commands", rows_nhp_wb_rvc),
        ("WBADMIP West Bengal minor irrigation schemes", rows_wbadmip),
    ):
        print(f"{label}…", file=sys.stderr)
        got = fn()
        print(f"  {len(got)} polygons", file=sys.stderr)
        rows += got

    geoms = []
    for r in rows:
        g = r.pop("geometry")
        geoms.append(_polygons(shape(g)) if g else None)
    gdf = gpd.GeoDataFrame(pd.DataFrame(rows), geometry=geoms, crs=4326)
    dropped = int(gdf.geometry.isna().sum())
    gdf = gdf[gdf.geometry.notna()].reset_index(drop=True)
    if dropped:
        print(f"  {dropped} without a usable polygon dropped", file=sys.stderr)
    if "detail" not in gdf:
        gdf["detail"] = ""
    gdf["detail"] = gdf["detail"].fillna("")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".part.fgb")
    gdf.to_file(tmp, driver="FlatGeobuf")
    tmp.replace(OUT)
    print(f"Wrote {len(gdf)} polygons to {OUT}", file=sys.stderr)
    print(gdf.groupby("source").size().to_string(), file=sys.stderr)


if __name__ == "__main__":
    main()
