#!/usr/bin/python3
"""Build an offline street context layer from the 2023 Census TIGER/Line road files."""

import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path

from osgeo import ogr, osr
import shapely

from atlas_geography_build import ROOT, fetch

BOUNDS = (-122.565, 37.615, -122.170, 37.940)
COUNTIES = ["06001", "06013", "06041", "06075", "06081"]
SOURCE = "https://www2.census.gov/geo/tiger/TIGER2023/ROADS/"
OUTPUT = ROOT / "dist" / "atlas-roads.js"
METRES_PER_LONGITUDE = math.cos(math.radians(37.78)) * 111320
METRES_PER_LATITUDE = 111100


def linear_parts(geom):
    if geom.geom_type == "LineString" and not geom.is_empty:
        yield geom
    elif hasattr(geom, "geoms"):
        for part in geom.geoms:
            yield from linear_parts(part)


def length_m(line):
    points = line.coords
    return sum(
        math.hypot((b[0] - a[0]) * METRES_PER_LONGITUDE, (b[1] - a[1]) * METRES_PER_LATITUDE)
        for a, b in zip(points, points[1:])
    )


def road_groups(cache):
    groups = defaultdict(list)
    checksums = {}
    for county in COUNTIES:
        name = f"tl_2023_{county}_roads.zip"
        path = fetch(cache / name, SOURCE + name)
        with path.open("rb") as stream:
            checksums[county] = hashlib.file_digest(stream, "sha256").hexdigest()
        ds = ogr.Open("/vsizip/" + str(path))
        layer = ds.GetLayer(0)
        layer.SetSpatialFilterRect(*BOUNDS)
        layer.SetAttributeFilter("MTFCC IN ('S1100','S1200','S1400')")
        src = layer.GetSpatialRef()
        wgs84 = osr.SpatialReference()
        wgs84.ImportFromEPSG(4326)
        for srs in (src, wgs84):
            srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
        to_wgs84 = osr.CoordinateTransformation(src, wgs84)
        for feature in layer:
            geom = feature.GetGeometryRef().Clone()
            geom.Transform(to_wgs84)
            line = shapely.from_wkb(bytes(geom.ExportToWkb()))
            clipped = shapely.clip_by_rect(line, *BOUNDS)
            if clipped.is_empty:
                continue
            # An unnamed road can remain a standalone feature without joining unrelated streets.
            key = (feature["MTFCC"], feature["FULLNAME"] or str(feature["LINEARID"]))
            groups[key].extend(linear_parts(clipped))
    return groups, checksums


def compile_roads(groups):
    lines = []
    seen = set()
    for (classification, _), geometries in groups.items():
        merged = shapely.line_merge(shapely.union_all(geometries, grid_size=0.000001))
        for path in linear_parts(merged):
            distance = length_m(path)
            if classification == "S1100":
                rank = 1
            elif classification == "S1200" or distance >= 3100:
                rank = 2
            else:
                rank = 3
            # Keep the local grid at harbor scale. Discard short cul-de-sacs and tiny fragments.
            if distance < (420 if rank == 3 else 45):
                continue
            path = path.simplify(0.00010, preserve_topology=False)
            coords = []
            for x, y in path.coords:
                point = (round(x, 5), round(y, 5))
                if not coords or coords[-1] != point:
                    coords.append(point)
            if len(coords) < 2:
                continue
            signature = (rank, min(tuple(coords), tuple(reversed(coords))))
            if signature in seen:
                continue
            seen.add(signature)
            lo, la = zip(*coords)
            lines.append(
                {
                    "bounds": [min(lo), min(la), max(lo), max(la)],
                    "rank": rank,
                    "coordinates": coords,
                }
            )
    return sorted(lines, key=lambda f: (f["rank"], f["bounds"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path("/tmp/crossing-atlas-source"))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    groups, checksums = road_groups(args.cache)
    lines = compile_roads(groups)
    result = {
        "source": {
            "name": "U.S. Census Bureau · 2023 TIGER/Line roads",
            "url": SOURCE,
            "license": "U.S. government public domain",
            "year": 2023,
            "countyArchiveSHA256": checksums,
        },
        "bounds": list(BOUNDS),
        "lines": lines,
    }
    src = (
        "// Generalized street context. Source and transformation: data/atlas_geography_roads.py.\n"
    )
    src += "globalThis.CR_ROADS = " + json.dumps(result, separators=(",", ":")) + ";\n"
    tmp = OUTPUT.with_suffix(".tmp")
    tmp.write_text(src)
    tmp.replace(OUTPUT)
    counts = {rank: sum(f["rank"] == rank for f in lines) for rank in (1, 2, 3)}
    print(f"{OUTPUT.stat().st_size:,} bytes, {counts} road lines by display rank")


if __name__ == "__main__":
    main()
