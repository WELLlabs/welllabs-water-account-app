"""TLBC canal reach: how far canal water travels down each distributary, per farm plot and per grid cell.

Reads the TLBC water map files (the "TLBC final map shapefiles" folder and TLBC_water_stops.xlsx,
made 11 December 2026 for https://d54-water-map.vercel.app), plus the water use per land part and the
dam and canal flow table from the map's own repo (see REPO below), and writes the T-Lab layer:

    api/.venv/bin/python scripts/build_tlab_canal_reach.py build [--src DIR] [--stops XLSX]
    api/.venv/bin/python scripts/build_tlab_canal_reach.py publish [--dry-run]

`build` writes .cache/tlab_canal_reach/:
  Raichur_canal_reach.json.gz     years; per distributary (in the sheet's order, dam end to tail end) its answer,
                                  stop, outline, line and stop pin per year; per-cell hectares by answer; totals
  Raichur_canal_reach_parts.geojson.gz  the land parts of every distributary, with their answer per year
  plots/<cellId>.json.gz          the farm fields in each S2 level-13 cell, with their answer per year
`publish` uploads them as TLAB_REACH_KEY, TLAB_REACH_PARTS_KEY and under TLAB_REACH_PREFIX.

Each farm field (5_farm_fields) takes the answer of the land part (3_land_parts_wet_dry) its
centre falls in, preferring a part of its own distributary. D-54 has three versions of its parts;
the "laterals/steps" one is used, like every other distributary. The answers are per rabi season
(January to March), from satellite pictures only, not checked on the ground.
"""

from __future__ import annotations

import argparse
import datetime
import gzip
import json
import os
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pyogrio
from dotenv import load_dotenv
from shapely.geometry import LineString, MultiLineString, Point, mapping
from shapely.ops import linemerge, unary_union

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

SRC = ROOT / "TLBC final map shapefiles"
STOPS = ROOT / "TLBC_water_stops.xlsx"
# The water map's own repo (https://github.com/Aarjav243/tlbc-water-map), only its data files:
#   git clone --depth 1 --filter=blob:none --sparse https://github.com/Aarjav243/tlbc-water-map.git .cache/tlbc-water-map
#   git -C .cache/tlbc-water-map sparse-checkout set --no-cone '/map/data.js' '/map/d36/data.js' '/map/tl/*/data.js' '/season_table.xlsx'
REPO = ROOT / ".cache" / "tlbc-water-map"
GRID = ROOT / "static" / "tlab" / "raichur_s2_l13.geojson"
OUT = ROOT / ".cache" / "tlab_canal_reach"

BUCKET = os.environ.get("TLAB_LAYERS_BUCKET") or os.environ.get("AWS_S3_BUCKET_NAME")
REACH_KEY = os.environ.get("TLAB_REACH_KEY", "Raichur_canal_reach.json.gz")
REACH_PREFIX = os.environ.get("TLAB_REACH_PREFIX", "Raichur_canal_reach_plots/")
PARTS_KEY = os.environ.get("TLAB_REACH_PARTS_KEY", "Raichur_canal_reach_parts.geojson.gz")

SPLIT = "laterals/steps"
METRIC = 32643  # UTM 43N, for km along a distributary
SIMPLIFY_M = 15

# One letter per answer on the water map; the order is the order of the hectare arrays
CODES = {
    "got water": "W",
    "some water, but less than half of the start": "S",
    "dry here": "D",
    "no water": "N",
    "some water here, but after the stop: probably not canal water (maybe a borewell)": "B",
}
ORDER = ["W", "S", "D", "N", "B", "-"]


def year_label(col: str) -> str:
    """y2019_20 -> 2019-20"""
    return col[1:].replace("_", "-")


def read_parts(src: Path) -> tuple[gpd.GeoDataFrame, list[str]]:
    parts = gpd.read_file(src / "3_land_parts_wet_dry" / "land_parts_wet_dry.shp").to_crs(4326)
    parts = parts[parts["split"] == SPLIT].reset_index(drop=True)
    cols = sorted(c for c in parts.columns if c.startswith("y") and c[1:5].isdigit())
    unknown = {v for c in cols for v in parts[c].dropna().unique()} - set(CODES)
    if unknown:
        raise SystemExit(f"Unknown answers in land_parts_wet_dry: {sorted(unknown)}")
    parts["status"] = ["".join(CODES.get(r[c], "-") if isinstance(r[c], str) else "-" for c in cols) for _, r in parts.iterrows()]
    return parts, cols


def _load_js(path: Path) -> dict:
    """window.D = {...} or TL_LOAD("D-40", {...}) → the object"""
    s = path.read_text()
    return json.loads(s[s.index("{") : s.rindex("}") + 1])


def read_water_use(repo: Path, parts: gpd.GeoDataFrame, years: list[str]) -> dict[str, dict[str, dict]]:
    """Water use (mm per 8 days) and % of farmland wet per land part and year, from the water map's data files.

    Sets parts["mm"] and parts["v"] (one value per year, or None) and returns, per distributary and year, its wet line
    and bar. The parts are in the same order as the water map's "top" pieces; the names are checked to make sure.
    D-54 has no mm: its values are % of farmland using more water than dry land outside.
    """
    files = {"D-54": repo / "map" / "data.js", "D-36": repo / "map" / "d36" / "data.js"}
    mm_col: list = [None] * len(parts)
    v_col: list = [None] * len(parts)
    lines: dict[str, dict[str, dict]] = {}
    for canal, idx in parts.groupby("canal").groups.items():
        path = files.get(canal, repo / "map" / "tl" / canal / "data.js")
        if not path.exists():
            print(f"  {canal}: no water map data file, colours fall back to the answer")
            continue
        d = _load_js(path)
        names = d["names"]["top"]
        rows = list(idx)
        if len(names) != len(rows) or any(n.replace(" · ", " - ") != parts.at[i, "part"] for n, i in zip(names, rows)):
            raise SystemExit(f"{canal}: the water map's pieces do not match land_parts_wet_dry")
        per_year: dict[str, dict] = {}
        for i, row in enumerate(rows):
            mm_col[row] = []
            v_col[row] = []
        for y in years:
            a = d["answers"].get(f"{y}|top|B") or {}
            mm = a.get("mm")
            vals = a.get("values") or []
            for i, row in enumerate(rows):
                mm_col[row].append(None if not mm or mm[i] is None else round(float(mm[i]), 1))
                v_col[row].append(None if i >= len(vals) or vals[i] is None else round(float(vals[i])))
            per_year[y] = {"lineMm": a.get("line_mm"), "bar": a.get("bar"), "unit": a.get("unit"), "mm": bool(mm)}
        lines[canal] = per_year
    parts["mm"] = mm_col
    parts["v"] = v_col
    return lines


def read_flow(path: Path) -> list[dict]:
    """Dam storage and TLBC flow per rabi season, from the water map's season table"""
    if not path.exists():
        return []
    df = pyogrio.read_dataframe(path, layer="Seasons")
    df.columns = [str(c).strip() for c in df.columns]

    def col(prefix: str) -> str:
        return next(c for c in df.columns if c.lower().startswith(prefix.lower()))

    num = lambda v: None if pd.isna(v) else float(v)  # noqa: E731
    out = []
    for _, r in df.iterrows():
        out.append(
            {
                "year": str(r[col("Season")]).strip(),
                "damPct": num(r[col("Dam storage, % full")]),
                "damTmc": num(r[col("Dam storage, TMC")]),
                "tlbc": num(r[col("TLBC flow, cusecs (average, all days)")]),
                "days": num(r[col("Days TLBC")]),
                "release": num(r[col("Dam release")]),
                "note": None if pd.isna(r[col("Note")]) else str(r[col("Note")]),
            }
        )
    return out


def read_stops(path: Path, years: list[str]) -> dict[str, dict[str, dict]]:
    """Per distributary, per year: the row of the "Water stops" sheet"""
    df = pyogrio.read_dataframe(path, layer="Water stops")
    df.columns = [str(c).strip() for c in df.columns]

    def col(prefix: str) -> str:
        return next(c for c in df.columns if c.lower().startswith(prefix.lower()))

    c_year, c_open, c_canal = col("Year"), col("Canal open"), col("Distributary")
    c_len, c_ans = col("Length"), col("Answer on the map")
    c_last, c_words = col("Last lateral"), col("Map answer in words")
    out: dict[str, dict[str, dict]] = {}
    order: list[str] = []
    for _, r in df.iterrows():
        if str(r[c_canal]).strip() not in order:
            order.append(str(r[c_canal]).strip())
        year = str(r[c_year]).strip()
        if year not in years:
            continue
        num = lambda v: None if pd.isna(v) else round(float(v), 2)  # noqa: E731
        out.setdefault(str(r[c_canal]).strip(), {})[year] = {
            "open": str(r[c_open]).strip().lower() == "open",
            "lengthKm": num(r[c_len]),
            "stopKm": num(r[c_ans]),
            "last": None if pd.isna(r[c_last]) else str(r[c_last]),
            "words": None if pd.isna(r[c_words]) else str(r[c_words]),
        }
    out["__order__"] = order  # type: ignore[assignment]
    return out


def _main_line(lines: gpd.GeoDataFrame, name: str):
    """The distributary's own line (the row with no lateral, as the water map measures km on it), merged into one piece (the longest when it stays split)"""
    rows = lines[(lines["canal"] == name) & (lines["kind"] == "distributary")]
    if rows.empty:
        return None
    own = rows[rows["lateral"].isna()]
    geom = unary_union(list((own if not own.empty else rows).geometry))
    if isinstance(geom, MultiLineString):
        geom = linemerge(geom)
    if isinstance(geom, MultiLineString):
        geom = max(geom.geoms, key=lambda g: g.length)
    return geom if isinstance(geom, LineString) else None


def distributary_shapes(src: Path, parts: gpd.GeoDataFrame, stops: dict, years: list[str]):
    """Outline, line and stop pin per year for each distributary in the sheet, and the land parts"""
    lines = gpd.read_file(src / "2_canal_lines" / "canal_lines.shp").to_crs(METRIC)
    main_canal = unary_union(list(lines[lines["kind"] == "main canal"].geometry))
    parts_m = parts.to_crs(METRIC)
    shapes: dict[str, dict] = {}
    for name in stops["__order__"]:
        own = parts_m[parts_m["canal"] == name]
        outline = unary_union(list(own.geometry)).buffer(20).buffer(-20).simplify(SIMPLIFY_M) if not own.empty else None
        line = _main_line(lines, name)
        pins: dict[str, list[float] | None] = {}
        start = None
        if line is not None:
            a, b = line.coords[0], line.coords[-1]
            if Point(b).distance(main_canal) < Point(a).distance(main_canal):
                line = LineString(list(line.coords)[::-1])
            start = line.coords[0]
            for y in years:
                st = stops.get(name, {}).get(y, {})
                km = st.get("stopKm")
                pins[y] = None if not km else _ll(line.interpolate(min(km * 1000, line.length)))
        shapes[name] = {
            "outline": _geo(outline),
            "line": _geo(line.simplify(SIMPLIFY_M) if line is not None else None),
            "start": _ll_xy(start) if start else None,
            "pins": pins,
        }
    feats = []
    for r in parts.itertuples():
        g = mapping(r.geometry.simplify(0.00008))
        feats.append(
            {
                "type": "Feature",
                "properties": {
                    "canal": r.canal,
                    "part": r.part,
                    "from": r.from_km,
                    "to": r.to_km,
                    "s": r.status,
                    "mm": r.mm,
                    "v": r.v,
                },
                "geometry": {"type": g["type"], "coordinates": _round(g["coordinates"], 5)},
            }
        )
    return shapes, {"type": "FeatureCollection", "features": feats}


def _to_ll(geom):
    return gpd.GeoSeries([geom], crs=METRIC).to_crs(4326).iloc[0]


def _ll(pt) -> list[float]:
    p = _to_ll(pt)
    return [round(p.y, 5), round(p.x, 5)]


def _ll_xy(xy) -> list[float]:
    return _ll(Point(xy))


def _geo(geom):
    if geom is None or geom.is_empty:
        return None
    g = mapping(_to_ll(geom))
    return {"type": g["type"], "coordinates": _round(g["coordinates"], 5)}


def _round(obj, places: int = 6):
    if isinstance(obj, (list, tuple)):
        if obj and isinstance(obj[0], (int, float)):
            return [round(v, places) for v in obj]
        return [_round(v, places) for v in obj]
    return obj


def _gz(obj) -> bytes:
    return gzip.compress(json.dumps(obj, separators=(",", ":")).encode(), compresslevel=9)


def build(src: Path, stops_path: Path, repo: Path) -> None:
    parts, cols = read_parts(src)
    years = [year_label(c) for c in cols]
    nyears = len(years)
    print(f"{len(parts)} land parts ({SPLIT}), years {years[0]} to {years[-1]}")
    if not (repo / "map").exists():
        raise SystemExit(f"No water map data at {repo}: clone it as shown at the top of this script.")
    wet_lines = read_water_use(repo, parts, years)
    parts["pidx"] = parts.index

    grid = gpd.read_file(GRID)[["cellId", "id", "geometry"]].set_crs(4326, allow_override=True)

    print("Reading farm fields…")
    fields = gpd.read_file(src / "5_farm_fields" / "farm_fields.shp", engine="pyogrio").to_crs(4326)
    fields = fields.reset_index(drop=True)
    fields["fid"] = fields.index
    print(f"{len(fields):,} farm fields")
    pts = gpd.GeoDataFrame(fields[["fid", "canal"]], geometry=fields.geometry.representative_point(), crs=4326)

    # Land part per field: its own distributary's part where the centre falls in more than one
    hit = gpd.sjoin(pts, parts[["canal", "part", "status", "pidx", "geometry"]], how="left", predicate="within")
    hit["own"] = hit["canal_left"] == hit["canal_right"]
    hit = hit.sort_values(["fid", "own"], ascending=[True, False]).drop_duplicates("fid")
    hit = hit.set_index("fid").reindex(fields["fid"])
    fields["part"] = hit["part"].values
    fields["partCanal"] = hit["canal_right"].values
    fields["status"] = hit["status"].fillna("-" * nyears).values
    fields["pidx"] = hit["pidx"].values

    cell = gpd.sjoin(pts[["fid", "geometry"]], grid, how="left", predicate="within").drop_duplicates("fid")
    fields["cellId"] = cell.set_index("fid").reindex(fields["fid"])["cellId"].values
    outside = fields["cellId"].isna().sum()
    fields = fields[fields["cellId"].notna()]
    print(f"{(fields['part'].notna()).sum():,} fields in a land part; {outside:,} outside the Raichur grid left out")

    def ha_by_code(df: pd.DataFrame) -> list[list[float]]:
        """Hectares per answer (ORDER) for each year"""
        out = []
        for y in range(nyears):
            codes = df["status"].str[y]
            sums = df.groupby(codes)["ha"].sum()
            out.append([round(float(sums.get(c, 0.0)), 2) for c in ORDER])
        return out

    plots_dir = OUT / "plots"
    plots_dir.mkdir(parents=True, exist_ok=True)
    for old in plots_dir.glob("*.json.gz"):
        old.unlink()

    cells = []
    for cell_id, df in fields.groupby("cellId", sort=False):
        cells.append({"id": str(cell_id), "plots": int(len(df)), "ha": round(float(df["ha"].sum()), 2), "y": ha_by_code(df)})
        features = []
        for r in df.itertuples():
            g = mapping(r.geometry)
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "pid": f"r{r.fid}",
                        "canal": r.canal if isinstance(r.canal, str) else None,
                        "part": r.part if isinstance(r.part, str) else None,
                        "ha": round(float(r.ha), 3),
                        "s": r.status,
                        # water use of its land part per year (mm per 8 days), as the water map colours its fields
                        "m": parts.at[int(r.pidx), "mm"] if not pd.isna(r.pidx) else None,
                    },
                    "geometry": {"type": g["type"], "coordinates": _round(g["coordinates"])},
                }
            )
        (plots_dir / f"{cell_id}.json.gz").write_bytes(_gz({"type": "FeatureCollection", "features": features}))

    stops = read_stops(stops_path, years)
    order = stops.pop("__order__")

    # Only distributaries with most of their land in Raichur; the upstream ones are in Koppal
    raichur = unary_union(list(grid.to_crs(METRIC).geometry))
    parts_m = parts.to_crs(METRIC)
    inside = {}
    for name, df in parts_m.groupby("canal"):
        land = unary_union(list(df.geometry))
        inside[name] = land.intersection(raichur).area / land.area if land.area else 0.0
    left_out = [n for n in order if inside.get(n, 0.0) < 0.5]
    order = [n for n in order if n not in left_out]
    parts = parts[parts["canal"].isin(order)]
    print(f"{len(order)} distributaries in Raichur; left out (outside Raichur): {', '.join(left_out) or 'none'}")

    shapes, parts_fc = distributary_shapes(src, parts, {**stops, "__order__": order}, years)
    fields_by = {n: d for n, d in fields.groupby(fields["canal"].fillna("")) if n}
    canals = []
    for name in order:
        df = fields_by.get(name)
        by_year = ha_by_code(df) if df is not None else [[0.0] * len(ORDER) for _ in years]
        canals.append(
            {
                "name": name,
                "plots": int(len(df)) if df is not None else 0,
                "ha": round(float(df["ha"].sum()), 2) if df is not None else 0.0,
                **shapes.get(name, {}),
                "years": {
                    y: {**stops.get(name, {}).get(y, {}), **wet_lines.get(name, {}).get(y, {}), "y": by_year[i]}
                    for i, y in enumerate(years)
                },
            }
        )
    shut = {y: not any(v.get(y, {}).get("open", True) for v in stops.values()) for y in years}
    summary = {
        "version": 2,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "source": {"map": "https://d54-water-map.vercel.app", "made": "2026-12-11", "split": SPLIT},
        "years": years,
        "shut": [y for y, s in shut.items() if s],
        "order": ORDER,
        "totals": {"plots": int(len(fields)), "ha": round(float(fields["ha"].sum()), 2), "y": ha_by_code(fields)},
        "cells": cells,
        "flow": read_flow(repo / "season_table.xlsx"),
        "leftOut": left_out,
        "canals": canals,
    }
    path = OUT / REACH_KEY
    path.write_bytes(_gz(summary))
    (OUT / PARTS_KEY).write_bytes(_gz(parts_fc))
    print(f"{len(parts_fc['features']):,} land parts → {OUT / PARTS_KEY} ({(OUT / PARTS_KEY).stat().st_size / 1e3:.0f} kB)")
    size = sum(p.stat().st_size for p in plots_dir.glob("*.json.gz"))
    print(f"{len(cells):,} cells, {len(canals)} distributaries → {path} ({path.stat().st_size / 1e3:.0f} kB)")
    print(f"plot files: {len(cells):,} in {plots_dir} ({size / 1e6:.1f} MB gzipped)")


def publish(dry_run: bool) -> None:
    import boto3

    summary = OUT / REACH_KEY
    plots = sorted((OUT / "plots").glob("*.json.gz"))
    if not summary.exists() or not plots:
        raise SystemExit("Run `build` first.")
    if not BUCKET:
        raise SystemExit("Set AWS_S3_BUCKET_NAME (or TLAB_LAYERS_BUCKET).")
    s3 = None if dry_run else boto3.client("s3", region_name=os.environ.get("AWS_DEFAULT_REGION", "ap-south-1"))
    uploads = [(summary, REACH_KEY), (OUT / PARTS_KEY, PARTS_KEY)] + [(p, f"{REACH_PREFIX}{p.name[: -len('.gz')]}") for p in plots]
    for i, (path, key) in enumerate(uploads, 1):
        if s3:
            s3.put_object(Bucket=BUCKET, Key=key, Body=path.read_bytes(), ContentType="application/json", ContentEncoding="gzip")
        if i % 500 == 0 or i == len(uploads):
            print(f"{i:,}/{len(uploads):,}")
    where = "(dry run, nothing uploaded)" if dry_run else f"→ s3://{BUCKET}/"
    print(f"{REACH_KEY}, {PARTS_KEY} and {len(plots):,} files under {REACH_PREFIX} {where}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="cmd", required=True)
    bp = sub.add_parser("build")
    bp.add_argument("--src", type=Path, default=SRC)
    bp.add_argument("--stops", type=Path, default=STOPS)
    bp.add_argument("--repo", type=Path, default=REPO)
    pp = sub.add_parser("publish")
    pp.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if args.cmd == "build":
        build(args.src, args.stops, args.repo)
    else:
        publish(args.dry_run)


if __name__ == "__main__":
    sys.exit(main())
