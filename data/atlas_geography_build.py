#!/usr/bin/python3
"""Build the Baltic and California fleet-map geography. See atlas_geography.md."""

import argparse
from collections import defaultdict
import gzip
import hashlib
import json
import math
from pathlib import Path
import shutil
from urllib.request import urlopen
import zipfile

from osgeo import ogr
import shapely
from shapely.geometry import box, shape

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
GSHHG_URL = (
    "https://github.com/GenericMappingTools/gshhg-gmt/releases/download/2.3.7/gshhg-shp-2.3.7.zip"
)
GSHHG_SHA256 = "8dbbe7e071e77e9e75f2d639239099ebca8d5c16d6a07df8169729d49f15cf41"
REGIONS = {"baltic": (9.3, 53.3, 32.2, 66.65), "california": (-128.0, 30.0, -114.0, 43.2)}
FEATURES = DATA / "atlas_geography_features.json.gz"
OUTPUT = ROOT / "dist" / "atlas-geography.js"
ogr.UseExceptions()


def fetch(path, url):
    if not path.exists():
        temp = path.with_suffix(path.suffix + ".part")
        with urlopen(url, timeout=90) as reply, temp.open("wb") as out:
            shutil.copyfileobj(reply, out)
        temp.replace(path)
    return path


def parts(g):
    if g.geom_type == "Polygon" and not g.is_empty:
        yield g
    elif hasattr(g, "geoms"):
        for member in g.geoms:
            yield from parts(member)


def clean(g):
    return shapely.make_valid(g) if not g.is_valid else g


def read_gshhg(cache, zip_path, bounds, resolution, level, min_km2, tolerance):
    member = f"GSHHS_shp/{resolution}/GSHHS_{resolution}_L{level}"
    src = cache / f"{member}.shp"
    if not src.exists():
        with zipfile.ZipFile(zip_path) as archive:
            for ext in ["shp", "shx", "dbf", "prj"]:
                archive.extract(member + "." + ext, cache)
    ds = ogr.Open(str(src))
    layer = ds.GetLayer(0)
    layer.SetSpatialFilterRect(*bounds)
    layer.SetAttributeFilter(f"area >= {min_km2}")
    for f in layer:
        g = shapely.from_wkb(bytes(f.GetGeometryRef().ExportToWkb()))
        west, south, east, north = g.bounds
        if west < bounds[0] or south < bounds[1] or east > bounds[2] or north > bounds[3]:
            g = clean(shapely.clip_by_rect(g, *bounds))
        if not g.is_empty:
            g = clean(g.simplify(tolerance, preserve_topology=True))
            yield int(str(f["id"]).split("-")[0]), int(f["parent_id"]), g


def make_land(cache, archive, region, scale, harbor_polygons):
    bounds = REGIONS[region]
    detailed = scale == "coastal"
    resolution = "h" if detailed else "i"
    # GSHHG's area attribute is in square km. Tolerance is in WGS 84 degrees.
    island_min = 0.055 if detailed else 5
    lake_min = 0.35 if detailed else 10
    tolerance = 0.00145 if detailed else 0.010
    if region == "california":
        tolerance = 0.0008 if detailed else 0.008
    current = list(read_gshhg(cache, archive, bounds, resolution, 1, island_min, tolerance))
    lakes = list(read_gshhg(cache, archive, bounds, resolution, 2, lake_min, tolerance))
    lake_islands = list(read_gshhg(cache, archive, bounds, resolution, 3, island_min, tolerance))
    holes = defaultdict(list)
    for _, parent, geom in lakes:
        holes[parent].extend(parts(geom))
    # Add nested lake islands only when their parent lake was retained.
    lake_ids = {idx for idx, _, _ in lakes}
    current.extend(item for item in lake_islands if item[1] in lake_ids)
    emphasis = [] if not detailed else harbor_polygons
    detailed_boxes = [box(*o["bounds"]) for o in emphasis]
    combined_boxes = shapely.union_all(detailed_boxes) if detailed_boxes else None
    pieces = []
    for idx, _, geom in current:
        if idx in holes:
            geom = clean(geom.difference(shapely.union_all(holes[idx])))
        if combined_boxes is not None and geom.intersects(combined_boxes):
            geom = clean(geom.difference(combined_boxes))
        pieces.extend(parts(geom))
    if emphasis:
        # Seamless union of the finer harbor shoreline with neighboring mainland.
        junction = combined_boxes.buffer(0.00015)
        nearby = [g for g in pieces if g.intersects(junction)]
        rest = [g for g in pieces if not g.intersects(junction)]
        for patch in emphasis:
            nearby.extend(
                shape({"type": "Polygon", "coordinates": coords}) for coords in patch["polygons"]
            )
        pieces = rest + list(parts(clean(shapely.union_all(nearby))))

    # Keep each large mainland whole. Block-index the islands for viewport culling.
    groups = defaultdict(list)
    for idx, g in enumerate(pieces):
        if g.area < 0.00000045:
            continue
        w, s, e, n = g.bounds
        key = (
            ("mainland", idx)
            if max(e - w, n - s) > 1.5
            else (math.floor((w + e) / 2), math.floor((s + n) / 2))
        )
        # Set a ~1 m decimal grid; the published coordinate precision is for compactness.
        simple = shapely.set_precision(g, 1e-5)
        groups[key].extend(parts(simple))
    chunks = []
    for _, group in groups.items():
        if not group:
            continue
        bbox = [
            min(g.bounds[i] for g in group) if i < 2 else max(g.bounds[i] for g in group)
            for i in range(4)
        ]
        polys = []
        for g in group:
            rings = []
            for ring in [g.exterior, *g.interiors]:
                rings.append([[round(x, 5), round(y, 5)] for x, y in ring.coords])
            polys.append(rings)
        chunks.append({"bounds": [round(v, 5) for v in bbox], "scale": scale, "polygons": polys})
    chunks.sort(key=lambda c: (c["bounds"][0], c["bounds"][1], c["bounds"][2]))
    print(f"{region} {scale}: {sum(len(c['polygons']) for c in chunks)} polygons", flush=True)
    return chunks


def read_input(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache", type=Path, default=Path("/tmp/crossing-atlas-source"))
    args = p.parse_args()
    cache = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    gshhg = fetch(cache / "gshhg-2.3.7.zip", GSHHG_URL)
    with gshhg.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != GSHHG_SHA256:
            raise ValueError("GSHHG archive differs from release 2.3.7")
    features = read_input(FEATURES)
    result = {"sources": features["sources"], "regions": []}
    for region, bounds in REGIONS.items():
        f = features["regions"][region]
        land = []
        for scale in ("overview", "coastal"):
            land.extend(make_land(cache, gshhg, region, scale, f.get("harbors", [])))
        result["regions"].append(
            {
                "id": region,
                "bounds": list(bounds),
                "land": land,
                "labels": f["labels"],
                "lines": f["lines"],
            }
        )
    license_text = (DATA / "atlas_geography_license.txt").read_text()
    encoded = json.dumps(result, separators=(",", ":"), ensure_ascii=False)
    text = "/*\n" + license_text + "\n*/\n" + "globalThis.ATLAS_GEOGRAPHY = " + encoded + ";\n"
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_text(text)
    temp.replace(OUTPUT)
    print(
        f"{OUTPUT.stat().st_size:,} bytes; SHA-256 "
        + hashlib.sha256(OUTPUT.read_bytes()).hexdigest(),
        flush=True,
    )


if __name__ == "__main__":
    main()
