#!/usr/bin/python3
"""Build the public-domain Galveston regional fleet-map layer from Census, NOAA and USGS data."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import json
from pathlib import Path
import shutil
from urllib.parse import urlencode
from urllib.request import urlopen

import shapely
from shapely.geometry import Point, box, shape
from osgeo import ogr, osr

ROOT = Path(__file__).resolve().parent.parent
REGION = (-95.48, 28.82, -94.24, 29.94)
COUNTIES = {
    "48039": "Brazoria",
    "48071": "Chambers",
    "48157": "Fort Bend",
    "48167": "Galveston",
    "48201": "Harris",
    "48245": "Jefferson",
    "48291": "Liberty",
}
CENSUS = "https://www2.census.gov/geo/tiger/TIGER2023/"
ENC = "https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_harbour/MapServer"
GNIS = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer"
OVERVIEW = ROOT / "dist" / "atlas-galveston.js"
SNAPSHOT = ROOT / "data" / "galveston_geography_features.json.gz"
MANIFEST = ROOT / "data" / "galveston_geography_manifest.json"
SOURCES = [
    {
        "id": "tiger-2023-tx",
        "name": "U.S. Census Bureau · 2023 TIGER/Line counties and areal hydrography",
        "url": CENSUS,
        "license": "U.S. government public domain",
    },
    {
        "id": "tiger-tx-roads",
        "name": "U.S. Census Bureau · 2023 TIGER/Line roads",
        "url": CENSUS + "ROADS/",
        "license": "U.S. government public domain",
    },
    {
        "id": "noaa-tx-enc",
        "name": "NOAA Office of Coast Survey · ENC Direct to GIS harbor features",
        "url": "https://nauticalcharts.noaa.gov/learn/encdirect/",
        "license": "U.S. government public domain",
    },
    {
        "id": "usgs-gnis",
        "name": "USGS Geographic Names Information System",
        "url": GNIS,
        "license": "U.S. government public domain",
    },
    {
        "id": "noaa-pilot-tx",
        "name": "NOAA U.S. Coast Pilot 5, chapter 2 · Houston–Galveston precautionary area centers",
        "url": "https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp5/CPB5_C02_WEB.pdf",
        "license": "U.S. government public domain",
    },
]
# GNIS identifiers distinguish repeated place names. A rank of one is the regional scale.
NAMES = {
    3: {
        1380948: ("city", 1),
        1377745: ("city", 1),
        1376420: ("city", 1),
        1380966: ("city", 2),
        1339426: ("city", 2),
        1375528: ("city", 2),
        1339021: ("city", 3),
        1346840: ("city", 3),
        1357720: ("city", 2),
        1329510: ("city", 3),
        1377177: ("city", 3),
    },
    5: {
        1357843: ("island", 2),
        1372670: ("landmark", 2),
        1365017: ("island", 3),
        1380965: ("island", 3),
        1347282: ("landmark", 3),
        1344913: ("island", 4),
        1388191: ("landmark", 3),
    },
    7: {1332944: ("sea", 3), 1357842: ("sea", 3), 1381025: ("sea", 3)},
}
BAY_NAMES = {
    "Galveston Bay": 1,
    "Trinity Bay": 2,
    "West Bay": 3,
    "East Bay": 3,
    "Christmas Bay": 4,
    "Gulf of Mexico": 1,
}
CHANNELS = {
    "Houston Ship Channel",
    "Texas City Channel",
    "Galveston Channel",
    "Galveston Bay Channel",
    "Bayport Channel",
    "Barbour Terminal Channel",
    "Gulf Intracoastal Waterway",
    "Intracoastal Waterway",
    "Buffalo Bayou / HSC Light-Draft Channel",
    "Freeport Harbor Channel",
    "Houston Barge Lane",
    "Texas City Industrial Canal",
    "Jacintoport Channel",
    "Highway Ferry Channel",
    "Alternate northbound route to Houston Ship Channel",
    "Upper San Jacinto Bay Channel",
}
BRIDGES = {
    "State Highway 99 Bridge",
    "Sheldon Road Bridge",
    "T & N Rail Road Swing Bridge North Draw",
}
AIDS = {
    "Galveston Bay Entrance Lighted Buoy GB",
    "Galveston Bay Entrance Lighted  Buoy GA",
    "Houston Ship Channel Lighted Buoy 33",
    "Houston Ship Channel Lighted Buoy 145",
}
ogr.UseExceptions()


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def download(cache, name, url):
    p = cache / name
    if not p.exists():
        temp = p.with_suffix(p.suffix + ".part")
        with urlopen(url, timeout=90) as reply, temp.open("wb") as out:
            shutil.copyfileobj(reply, out)
        temp.replace(p)
    return p


def parts(geom):
    if geom.geom_type == "Polygon" and not geom.is_empty:
        yield geom
    elif hasattr(geom, "geoms"):
        for x in geom.geoms:
            yield from parts(x)


def clean(geom):
    return geom if geom.is_valid else shapely.make_valid(geom)


def point_label(name, pt, kind, rank, source, **fields):
    return {
        "name": name,
        "lon": round(pt.x, 6),
        "lat": round(pt.y, 6),
        "kind": kind,
        "rank": rank,
        "source": source,
        **fields,
    }


def coords(points):
    return [[round(x, 6), round(y, 6)] for x, y, *_ in points]


def county_features(path, attribute_filter=None):
    ds = ogr.Open("/vsizip/" + str(path))
    layer = ds.GetLayer(0)
    layer.SetSpatialFilterRect(*REGION)
    if attribute_filter:
        layer.SetAttributeFilter(attribute_filter)
    source = layer.GetSpatialRef()
    target = osr.SpatialReference()
    target.ImportFromEPSG(4326)
    for ref in (source, target):
        ref.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    transform = osr.CoordinateTransformation(source, target)
    for ft in layer:
        transformed = ft.GetGeometryRef().Clone()
        transformed.Transform(transform)
        geometry = shapely.from_wkb(bytes(transformed.ExportToWkb()))
        local = clean(shapely.clip_by_rect(geometry, *REGION))
        if not local.is_empty:
            yield ft.items(), local


def make_base(cache, manifest):
    paths = {"county": ("tl_2023_us_county.zip", CENSUS + "COUNTY/tl_2023_us_county.zip")}
    for code in COUNTIES:
        n = f"tl_2023_{code}_areawater.zip"
        paths[code] = (n, CENSUS + "AREAWATER/" + n)

    def fetch(item):
        key, (file, url) = item
        p = download(cache, file, url)
        return key, p, {"sourceUrl": url, "archiveSHA256": digest(p)}

    with ThreadPoolExecutor(max_workers=5) as ex:
        archives = list(ex.map(fetch, paths.items()))
    inputs = {k: p for k, p, _ in archives}
    manifest["archives"] = {k: m for k, _, m in archives}
    counties = {}
    water_groups = []
    names = defaultdict(list)
    for attr, g in county_features(inputs["county"]):
        if attr["GEOID"] in COUNTIES:
            counties[attr["GEOID"]] = g
    if set(counties) != set(COUNTIES):
        raise ValueError("County coverage differs from the intended regional extent")
    footprint = shapely.union_all(list(counties.values()), grid_size=0.0000001)
    for code in COUNTIES:
        water = []
        for attr, g in county_features(inputs[code]):
            water.extend(parts(g))
            if attr["FULLNAME"] in BAY_NAMES or attr["FULLNAME"] == "Houston Ship Chnnl":
                names[attr["FULLNAME"]].extend(parts(g))
        water_groups.append(clean(shapely.union_all(water, grid_size=0.0000001)))
    water = shapely.union_all(water_groups, grid_size=0.0000001)
    land = clean(shapely.difference(footprint, water, grid_size=0.0000001))
    labels = []
    for name, gs in names.items():
        area = shapely.union_all(gs, grid_size=0.0000001)
        anchor = max(parts(area), key=lambda p: p.area).representative_point()
        text = "Houston Ship Channel" if name == "Houston Ship Chnnl" else name
        rank = BAY_NAMES.get(name, 2)
        labels.append(
            point_label(
                text,
                anchor,
                "sea" if name != "Houston Ship Chnnl" else "strait",
                rank,
                "tiger-2023-tx",
            )
        )
    return land, labels


def named_bridges(cache, land, manifest):
    roads = {
        "48167": {
            "Galveston Cswy": "Galveston Causeway",
            "Pelican Island Cswy": "Pelican Island Causeway",
        },
        "48201": {"Fred Hartman Brg": "Fred Hartman Bridge"},
    }
    lines = []
    labels = []
    for code, names in roads.items():
        archive = f"tl_2023_{code}_roads.zip"
        url = CENSUS + "ROADS/" + archive
        path = download(cache, archive, url)
        manifest["archives"][code + "-roads"] = {"sourceUrl": url, "archiveSHA256": digest(path)}
        selected = defaultdict(list)
        where = "FULLNAME IN (" + ",".join("'" + n + "'" for n in names) + ")"
        for attributes, geom in county_features(path, where):
            name = names[attributes["FULLNAME"]]
            for g in shapely.get_parts(geom):
                if g.geom_type == "LineString":
                    selected[name].append(g)
        if set(selected) != set(names.values()):
            raise ValueError(f"Missing named bridge in {archive}")
        for name, parts_ in selected.items():
            for row in parts_:
                lines.append(
                    {
                        "name": name,
                        "kind": "bridge",
                        "source": "tiger-tx-roads",
                        "geometryRole": "named road centerline",
                        "coordinates": coords(row.simplify(0.000022).coords),
                    }
                )
            # Anchor the label on the water crossing, not the longer road approach.
            crossings = shapely.get_parts(
                shapely.difference(max(parts_, key=lambda g: g.length), land)
            )
            over_water = max(
                (g for g in crossings if g.geom_type == "LineString"), key=lambda g: g.length
            )
            labels.append(
                point_label(
                    name,
                    over_water.interpolate(0.5, normalized=True),
                    "bridge",
                    3,
                    "tiger-tx-roads",
                )
            )
    return lines, labels


def geographic_scale(land, scale):
    if scale == "coastal":
        tolerance = 0.000095
        min_land = 0.00000018
        min_hole = 0.0000011
    else:
        tolerance = 0.00068
        min_land = 0.000007
        min_hole = 0.000015
    output = defaultdict(list)
    for piece in parts(land):
        if piece.area < min_land:
            continue
        retained = [r for r in piece.interiors if abs(shapely.Polygon(r).area) >= min_hole]
        clipped = shapely.Polygon(piece.exterior, retained).simplify(
            tolerance, preserve_topology=True
        )
        snapped = shapely.set_precision(clean(clipped), 0.000001)
        for p in parts(snapped):
            if p.area < min_land:
                continue
            w, s, e, n = p.bounds
            key = (
                ("main", len(output))
                if max(e - w, n - s) > 0.14
                else (int((w + 96) * 7), int((s - 28) * 7))
            )
            rings = [coords(r.coords) for r in [p.exterior, *p.interiors]]
            output[key].append((p.bounds, rings))
    chunks = []
    for items in output.values():
        bounds = [
            min(g[i] for g, _ in items) if i < 2 else max(g[i] for g, _ in items) for i in range(4)
        ]
        chunks.append(
            {
                "bounds": [round(v, 6) for v in bounds],
                "scale": scale,
                "polygons": [r for _, r in items],
            }
        )
    return chunks


def arc_query(cache, key, base, params):
    url = base + "?" + urlencode(params)
    path = download(cache, key + ".json", url)
    obj = json.loads(path.read_text())
    if not obj.get("features") or obj.get("error") or obj.get("exceededTransferLimit"):
        raise ValueError(f"Empty or incomplete source query {key}: {obj.get('error')}")
    return obj, {"sourceUrl": url, "responseSHA256": digest(path)}


def get_features(cache):
    bbox = {
        "geometry": ",".join(map(str, REGION)),
        "inSR": 4326,
        "geometryType": "esriGeometryEnvelope",
        "spatialRel": "esriSpatialRelIntersects",
        "returnGeometry": "true",
        "outSR": 4326,
    }
    queries = {}
    labels = []
    lines = []
    controls = []
    for lname, values in NAMES.items():
        url = f"{GNIS}/{lname}/query"
        clause = "gaz_id IN (" + ",".join(map(str, values)) + ")"
        d, queries[f"gnis-{lname}"] = arc_query(
            cache,
            f"gnis-{lname}",
            url,
            {**bbox, "f": "json", "outFields": "gaz_id,gaz_name,gaz_featureclass", "where": clause},
        )
        seen = set()
        for ft in d["features"]:
            a = ft["attributes"]
            identifier = a["gaz_id"]
            if identifier in seen:
                continue
            seen.add(identifier)
            g = ft["geometry"]
            xy = g["points"][0] if "points" in g else (g["x"], g["y"])
            k, r = values[identifier]
            labels.append(
                point_label(a["gaz_name"], Point(*xy), k, r, "usgs-gnis", gnis=identifier)
            )
    # The published precautionary-area center serves only as a text anchor here.
    labels.append(
        point_label(
            "Bolivar Roads", Point(-(94 + 47 / 60), 29 + 20.9 / 60), "strait", 2, "noaa-pilot-tx"
        )
    )
    groups = defaultdict(list)
    for layer, kind, field in [
        (6, "aid", "OBJNAM"),
        (7, "aid", "OBJNAM"),
        (134, "route", "OBJNAM"),
        (136, "traffic", "INFORM"),
        (141, "bridge", "OBJNAM"),
        (208, "channel", "OBJNAM"),
    ]:
        url = f"{ENC}/{layer}/query"
        d, queries[f"enc-{layer}"] = arc_query(
            cache,
            f"enc-{layer}",
            url,
            {**bbox, "f": "geojson", "where": "1=1", "outFields": field, "geometryPrecision": 6},
        )
        for ft in d["features"]:
            name = (ft["properties"].get(field) or "").strip()
            g = clean(shape(ft["geometry"]).intersection(box(*REGION)))
            if g.is_empty:
                continue
            if kind == "aid":
                if name in AIDS:
                    for pt in g.geoms if g.geom_type == "MultiPoint" else [g]:
                        labels.append(
                            point_label(" ".join(name.split()), pt, kind, 4, "noaa-tx-enc")
                        )
                continue
            if kind == "channel" and name not in CHANNELS:
                continue
            if kind == "channel" and name in {
                "Texas City Industrial Canal",
                "Texas City Channel",
                "Houston Ship Channel",
                "Buffalo Bayou / HSC Light-Draft Channel",
                "Barbour Terminal Channel",
                "Bayport Channel",
                "Galveston Channel",
                "Freeport Harbor Channel",
            }:
                p = g.representative_point()
                controls.append({"name": name, "lon": round(p.x, 6), "lat": round(p.y, 6)})
            if kind == "bridge" and name not in BRIDGES:
                continue
            if kind == "traffic":
                name = "Traffic separation scheme boundary"
            if kind == "route":
                if not name:
                    continue
                kind_out = "channel"
            else:
                kind_out = kind
            role = "charted outline" if kind in ("bridge", "channel") else "charted line"
            groups[(name, kind_out, role)].append(g)
    for key, geometries in groups.items():
        name, kind, role = key
        combined = clean(shapely.union_all(geometries, grid_size=0.000001))
        for p in shapely.get_parts(combined):
            if p.geom_type == "Polygon":
                paths = [p.exterior, *p.interiors]
            elif p.geom_type in ("LineString", "LinearRing"):
                paths = [p]
            else:
                continue
            for path in paths:
                line = coords(path.simplify(0.000035).coords)
                if len(line) >= 2:
                    lines.append(
                        {
                            "name": name,
                            "kind": kind,
                            "coordinates": line,
                            "source": "noaa-tx-enc",
                            "geometryRole": role,
                        }
                    )
    # Store the fixed local feature extract. Public-service queries can change independently.
    return {"queries": queries, "labels": labels, "lines": lines, "channelControls": controls}


def validate(chunks, controls):
    stats = {}
    for level in ("overview", "coastal"):
        polygons = [
            shape({"type": "Polygon", "coordinates": poly})
            for chunk in chunks
            if chunk["scale"] == level
            for poly in chunk["polygons"]
        ]
        if not all(p.is_valid and not p.is_empty for p in polygons):
            raise ValueError(f"Invalid land polygon at {level} scale")
        index = shapely.STRtree(polygons)
        checks = [
            ("Galveston downtown", -94.799, 29.298, True),
            ("Texas City downtown", -94.905, 29.386, True),
            ("Houston downtown", -95.369, 29.758, True),
            ("Bolivar Peninsula", -94.644, 29.448, True),
            ("Pelican Island", -94.806, 29.328, True),
            ("Offshore Gulf", -94.48, 29.00, False),
            ("Bolivar Roads", -94.78333, 29.34833, False),
            ("Galveston Bay", -94.858, 29.477, False),
            ("Trinity Bay", -94.73, 29.674, False),
            ("Houston Turning Basin", -95.2896, 29.75, False),
        ]
        if level == "coastal":
            checks.extend((c["name"], c["lon"], c["lat"], False) for c in controls)
        for name, x, y, expected_land in checks:
            if bool(len(index.query(Point(x, y), predicate="intersects"))) != expected_land:
                raise ValueError(f"{name} has incorrect land/water class for {level}")
        stats[level] = {
            "validPolygons": len(polygons),
            "landWaterControlPoints": len(checks),
            "noaaIndependentChannelInteriorPoints": len(controls) if level == "coastal" else 0,
        }
    return stats


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache", type=Path, default=Path("/tmp/galveston-atlas-source"))
    p.add_argument("--refresh-features", action="store_true")
    args = p.parse_args()
    cache = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    if args.refresh_features or not SNAPSHOT.exists():
        features = get_features(cache)
        SNAPSHOT.write_bytes(
            gzip.compress(
                json.dumps(features, separators=(",", ":"), sort_keys=True).encode(),
                compresslevel=9,
                mtime=0,
            )
        )
    features = json.loads(gzip.decompress(SNAPSHOT.read_bytes()))
    manifest = {
        "bounds": REGION,
        "counties": COUNTIES,
        "sources": SOURCES,
        "queries": features["queries"],
    }
    land, water_labels = make_base(cache, manifest)
    bridge_lines, bridge_labels = named_bridges(cache, land, manifest)
    if MANIFEST.exists() and not args.refresh_features:
        expected = json.loads(MANIFEST.read_text())
        if (
            manifest["archives"] != expected["archives"]
            or digest(SNAPSHOT) != expected["featureExtractSHA256"]
        ):
            raise ValueError("Input checksums differ from the archived regional source snapshot.")
    chunks = geographic_scale(land, "overview") + geographic_scale(land, "coastal")
    manifest["validation"] = validate(chunks, features["channelControls"])
    labels = {}
    for l in features["labels"] + water_labels + bridge_labels:
        k = (l["name"], round(l["lon"], 3), round(l["lat"], 3))
        labels.setdefault(k, l)
    result = {
        "id": "galveston",
        "bounds": list(REGION),
        "source": SOURCES[0],
        "sources": SOURCES,
        "land": chunks,
        "labels": sorted(labels.values(), key=lambda l: (l["rank"], l["name"])),
        "lines": features["lines"] + bridge_lines,
    }
    tmp = OVERVIEW.with_suffix(".tmp")
    tmp.write_text(
        "// Offline U.S. Census, NOAA and USGS cartography. Rebuild: data/galveston_geography.py.\n"
        + "globalThis.CR_GALVESTON = "
        + json.dumps(result, separators=(",", ":"), ensure_ascii=False)
        + ";\n"
    )
    tmp.replace(OVERVIEW)
    manifest.update(
        {
            "assetSHA256": digest(OVERVIEW),
            "featureExtractSHA256": digest(SNAPSHOT),
            "counts": {
                "labels": len(result["labels"]),
                "lineStrings": len(result["lines"]),
                "landPolygons": {
                    scale: sum(len(c["polygons"]) for c in chunks if c["scale"] == scale)
                    for scale in ["coastal", "overview"]
                },
            },
        }
    )
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(manifest["counts"], OVERVIEW.stat().st_size, "bytes", flush=True)


if __name__ == "__main__":
    main()
