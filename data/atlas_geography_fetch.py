#!/usr/bin/python3
"""Refresh the packaged geographic names, harbor outlines and harbor cartography."""

import argparse
import csv
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import gzip
import io
import json
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import urlopen
import zipfile

from osgeo import ogr
import shapely
from shapely.geometry import box, shape

from atlas_geography_build import FEATURES, REGIONS, clean, fetch, parts

SOURCES = [
    {
        "id": "gshhg",
        "name": "Paul Wessel and Walter H. F. Smith · GSHHG 2.3.7",
        "url": "https://doi.org/10.5281/zenodo.7007502",
        "license": "LGPL-3.0-or-later",
    },
    {
        "id": "ranta10",
        "name": "Finnish Environment Institute (Syke) / National Land Survey of Finland · Ranta10",
        "url": "https://ckan.ymparisto.fi/dataset/ranta10-rantaviiva-1-10-000",
        "license": "CC BY 4.0",
    },
    {
        "id": "geonames",
        "name": "GeoNames geographical database",
        "url": "https://www.geonames.org/",
        "license": "CC BY 4.0",
    },
    {
        "id": "ne",
        "name": "Natural Earth · 1:10 million marine geography",
        "url": "https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-geography-regions/",
        "license": "Public domain",
    },
    {
        "id": "marineregions",
        "name": "Flanders Marine Institute · Marine Regions Gazetteer",
        "url": "https://www.marineregions.org/disclaimer.php",
        "license": "CC BY 4.0",
    },
    {
        "id": "noaa-enc",
        "name": "NOAA Office of Coast Survey · ENC Direct to GIS",
        "url": "https://nauticalcharts.noaa.gov/learn/encdirect/",
        "license": "U.S. government public domain",
    },
]
RANTA = "https://paikkatiedot.ymparisto.fi/geoserver/syke_rantaviiva/wfs"
NOAA = "https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_harbour/MapServer"
BALTIC_CITIES = set(
    "Helsinki,Espoo,Turku,Hanko,Mariehamn,Vaasa,Oulu,Kemi,Kokkola,Rauma,Pori,Kotka,Hamina,Porvoo,Naantali,Raahe,Tornio,Kristinestad,Somero,Ingå,Loviisa,Pargas,Stockholm,Umeå,Sundsvall,Gävle,Visby,Luleå,Malmö,Ystad,Karlskrona,Norrköping,Copenhagen,Rostock,Kiel,Gdańsk,Gdynia,Klaipėda,Riga,Liepāja,Ventspils,Tallinn,Pärnu,Kuressaare,Narva,Paldiski,Kunda,Haapsalu,Sillamäe,Saint Petersburg,Vyborg,Tampere,Lahti,Savonlinna,Lappeenranta,Kuopio,Joensuu".split(
        ","
    )
)
CA_CITIES = set(
    "San Francisco,Oakland,Alameda,San Jose,San Mateo,Richmond,Berkeley,Vallejo,Stockton,Monterey,Santa Cruz,Los Angeles,San Diego,Long Beach,Santa Barbara,Ventura,Eureka,Crescent City,Morro Bay,Half Moon Bay,Bodega Bay,Point Reyes Station,San Luis Obispo,Oxnard,Ensenada,Daly City,San Rafael,Sacramento,San Leandro,South San Francisco,Sausalito,Emeryville,Seattle,Astoria".split(
        ","
    )
)
MAJOR = set(
    "Helsinki,Tallinn,Stockholm,Turku,Vaasa,Oulu,Mariehamn,Kotka,Riga,Copenhagen,Gdańsk,San Francisco,Oakland,Los Angeles,San Diego".split(
        ","
    )
)
LOCAL_ISLANDS = {
    "Sveaborg",
    "Suomenlinna",
    "Pihlajasaari",
    "Vallisaari",
    "Lauttasaari",
    "Seurasaari",
    "Korkeasaari",
    "Kuusisaari",
    "Uunisaari",
    "Lonna",
    "Harmaja",
    "Kustaanmiekka",
    "Vasikkasaari",
    "Länsi-Mustasaari",
    "Suomenlinna C",
    "Tallholmen",
    "Pikku Mustasaari",
}
MAJOR_ISLANDS = {
    "Gotland",
    "Öland",
    "Bornholm",
    "Saaremaa",
    "Hiiumaa",
    "Ruhnu",
    "Naissaar",
    "Prangli",
    "Hailuoto",
    "Kökar",
    "Kumlinge",
    "Korpo",
    "Nagu",
    "Replot",
    "Björkö",
    "Ruissalo",
    "Suur-Pisi",
    "Kuusisto",
    "Rimito",
    "Suursaari",
    "Seili",
    "Seskarö",
    "Ytterlandet",
}
# Coordinates bound the harbor approach to areas dominantly inside surveyed Finnish waters.
HARBORS = {
    "Helsinki": (24.68, 60.038, 25.24, 60.235),
    "Turku": (21.91, 60.27, 22.32, 60.46),
    "Hanko": (22.78, 59.755, 23.09, 59.89),
    "Kotka": (26.79, 60.365, 27.12, 60.535),
    "Vaasa": (21.31, 63.005, 21.65, 63.21),
    "Oulu": (25.23, 64.916, 25.52, 65.11),
}
NOAA_BOUNDS = (-122.57, 37.63, -122.215, 37.944)
URL_NE = "https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_geography_marine_polys.zip"
GN_URL = "https://download.geonames.org/export/dump/"
RECORD_URLS = {}


def rounded(coords, decimals=5):
    return [[round(c[0], decimals), round(c[1], decimals)] for c in coords]


def save_polygon(g):
    return [rounded(r.coords) for r in [g.exterior, *g.interiors]]


def json_cached(cache, key, url):
    path = cache / (key + ".json")
    if not path.exists():
        with urlopen(url, timeout=90) as r:
            raw = r.read()
        d = json.loads(raw)
        if not d.get("features") or d.get("error") or d.get("exceededTransferLimit"):
            raise ValueError(f"Invalid or incomplete response for {key}: {str(d)[:150]}")
        path.write_bytes(raw)
    RECORD_URLS[key] = url
    return json.loads(path.read_bytes())


def harbor_patch(item, cache):
    name, bounds = item
    crs = "urn:ogc:def:crs:OGC:1.3:CRS84"
    params = {
        "service": "WFS",
        "version": "2.0.0",
        "request": "GetFeature",
        "typeNames": "syke_rantaviiva:Ranta10_Meri",
        "bbox": ",".join(map(str, bounds)) + "," + crs,
        "srsName": crs,
        "outputFormat": "application/json",
        "count": 750,
    }
    data = json_cached(cache, "ranta-" + name, RANTA + "?" + urlencode(params))
    if int(data.get("numberReturned", len(data["features"]))) != int(
        data.get("numberMatched", len(data["features"]))
    ):
        raise ValueError("Incomplete Ranta10 window")
    waters = []
    for ft in data["features"]:
        water = clean(shapely.clip_by_rect(shape(ft["geometry"]), *bounds))
        waters.extend(parts(water))
    water_union = shapely.union_all(waters, grid_size=1e-7)
    land = clean(box(*bounds).difference(water_union))
    # Generalize harbor shapes to a few metres. Remove exceptionally small isolated rocks.
    polys = []
    for p in parts(land):
        if p.area < 0.00000009:
            continue
        tidy = shapely.set_precision(p.simplify(0.000075, preserve_topology=True), 1e-5)
        polys.extend(save_polygon(g) for g in parts(tidy))
    print(f"{name} official harbor shore: {len(polys)} polygons", flush=True)
    return {"name": name, "bounds": bounds, "polygons": polys}


def new_label(name, x, y, kind, rank, source, **fields):
    return {
        "name": name,
        "lon": round(x, 5),
        "lat": round(y, 5),
        "kind": kind,
        "rank": rank,
        "source": source,
        **fields,
    }


def in_bbox(x, y, b):
    return b[0] <= x <= b[2] and b[1] <= y <= b[3]


def gnrows(path, table):
    with zipfile.ZipFile(path) as z, z.open(table) as f:
        yield from csv.reader(io.TextIOWrapper(f, "utf8"), delimiter="\t", quoting=csv.QUOTE_NONE)


def geo_names(cache, regions):
    cities = fetch(cache / "geonames-cities5000.zip", GN_URL + "cities5000.zip")
    for row in gnrows(cities, "cities5000.txt"):
        name = row[1]
        x, y = float(row[5]), float(row[4])
        for reg, names in [("baltic", BALTIC_CITIES), ("california", CA_CITIES)]:
            if name in names and in_bbox(x, y, REGIONS[reg]):
                regions[reg]["labels"].append(
                    new_label(name, x, y, "city", 1 if name in MAJOR else 2, "geonames", id=row[0])
                )
    for cc in ("FI", "SE", "EE", "DK"):
        path = fetch(cache / (cc + ".zip"), GN_URL + cc + ".zip")
        for row in gnrows(path, cc + ".txt"):
            name, code = row[1], row[7]
            if code not in ("HBR", "PRT", "ISL", "STRT", "GULF", "SEA", "LTHSE"):
                continue
            x, y = float(row[5]), float(row[4])
            if not in_bbox(x, y, REGIONS["baltic"]):
                continue
            if code == "PRT":
                kind, rank = "port", 3
            elif code == "HBR" and cc in ("FI", "EE"):
                kind, rank = "port", 4
            elif code == "ISL" and (
                name in MAJOR_ISLANDS
                or (name in LOCAL_ISLANDS and in_bbox(x, y, (24.56, 59.99, 25.28, 60.27)))
            ):
                kind, rank = "island", 3
            elif code == "LTHSE" and cc == "FI":
                kind, rank = "aid", 4
            elif code in ("GULF", "SEA", "STRT") and cc == "FI":
                if name in ("Saaristomeri", "Skärgårdshavet"):
                    name = "Archipelago Sea"
                elif name in ("Perämeri", "Bottenviken"):
                    name = "Bothnian Bay"
                elif name in ("Selkämeri", "Bottenhavet"):
                    name = "Bothnian Sea"
                elif row[0] == "646200":
                    name = "Kvarken"
                elif name not in ("Archipelago Sea", "Bothnian Bay", "Bothnian Sea"):
                    continue
                kind, rank = "sea", 1
            else:
                continue
            regions["baltic"]["labels"].append(
                new_label(name, x, y, kind, rank, "geonames", id=row[0])
            )
    ne = fetch(cache / "ne_10m_geography_marine_polys.zip", URL_NE)
    ds = ogr.Open("/vsizip/" + str(ne))
    lyr = ds.GetLayer(0)
    names = {
        "Baltic Sea",
        "Gulf of Finland",
        "Gulf of Bothnia",
        "Gulf of Riga",
        "Kattegat",
        "Skagerrak",
        "Øresund",
        "North Pacific Ocean",
    }
    for f in lyr:
        name = f["name"]
        if name not in names:
            continue
        g = shapely.from_wkb(bytes(f.GetGeometryRef().ExportToWkb()))
        for key, bounds in REGIONS.items():
            local = g.intersection(box(*bounds))
            if local.is_empty:
                continue
            anchor = local.representative_point()
            regions[key]["labels"].append(
                new_label(
                    name,
                    anchor.x,
                    anchor.y,
                    "sea" if name != "Øresund" else "strait",
                    1,
                    "ne",
                    id=str(f["ne_id"]),
                )
            )

    # VLIZ provides point locations for these distinct basins and its island group.
    for name, mrid, kind in [
        ("Archipelago Sea", 2403, "sea"),
        ("Bothnian Bay", 2440, "sea"),
        ("Bothnian Sea", 24051, "sea"),
        ("Sea of Åland", 19383, "sea"),
        ("Åland Islands", 18556, "island"),
    ]:
        url = (
            "https://www.marineregions.org/rest/getGazetteerRecordsByName.json/" + quote(name) + "/"
        )
        entry_file = fetch(cache / f"marineregions-{mrid}.json", url)
        records = json.loads(entry_file.read_text())
        record = next(f for f in records if f["MRGID"] == mrid)
        RECORD_URLS[f"mrgid-{mrid}"] = url
        regions["baltic"]["labels"].append(
            new_label(
                name,
                float(record["longitude"]),
                float(record["latitude"]),
                kind,
                1,
                "marineregions",
                id=str(mrid),
            )
        )


def get_noaa(cache, ca):
    opt = {
        "f": "geojson",
        "where": "1=1",
        "geometryType": "esriGeometryEnvelope",
        "geometry": ",".join(map(str, NOAA_BOUNDS)),
        "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects",
        "outSR": 4326,
        "returnGeometry": "true",
        "geometryPrecision": 6,
    }
    definitions = [
        (6, "aid", "OBJNAM"),
        (7, "aid", "OBJNAM"),
        (49, "port", "OBJNAM"),
        (135, "traffic", "INFORM"),
        (136, "traffic", "INFORM"),
        (141, "bridge", "OBJNAM"),
        (208, "channel", "OBJNAM"),
    ]

    def get(item):
        n, kind, field = item
        url = f"{NOAA}/{n}/query?" + urlencode({**opt, "outFields": field})
        return (n, kind, field, json_cached(cache, "enc-harbor-" + str(n), url))

    with ThreadPoolExecutor(max_workers=5) as e:
        layers = list(e.map(get, definitions))
    linear = defaultdict(list)
    for n, kind, field, data in layers:
        for ft in data["features"]:
            g = shape(ft["geometry"])
            a = ft["properties"]
            name = (a.get(field) or "").strip()
            if kind in ("port", "aid"):
                if not name or name.isdigit():
                    continue
                for p in g.geoms if g.geom_type == "MultiPoint" else [g]:
                    ca["labels"].append(new_label(name, p.x, p.y, kind, 4, "noaa-enc"))
            elif kind == "bridge":
                if not any(
                    t in name.lower()
                    for t in [
                        "golden gate",
                        "san francisco-oakland",
                        "drawbridge",
                        "railway bridge",
                    ]
                ):
                    continue
                if "Golden Gate" in name:
                    name = "Golden Gate Bridge"
                elif "San Francisco-Oakland" in name:
                    name = "San Francisco–Oakland Bay Bridge"
                linear[(name, kind)].append(clean(g))
            elif kind == "channel":
                if name:
                    linear[(name, kind)].append(clean(g))
            elif kind == "traffic":
                name = "Traffic separation boundary" if n == 136 else "Traffic separation line"
                linear[(name, kind)].append(clean(g))
    for (name, kind), geoms in linear.items():
        geom = clean(shapely.union_all(geoms, grid_size=1e-6))
        if kind == "bridge":
            p = geom.representative_point()
            ca["labels"].append(new_label(name, p.x, p.y, kind, 2, "noaa-enc"))
        for part in shapely.get_parts(geom):
            if part.geom_type == "Polygon":
                rings = [part.exterior]
            elif part.geom_type in ("LineString", "LinearRing"):
                rings = [part]
            else:
                continue
            for r in rings:
                coords = rounded(r.simplify(0.000025).coords)
                if len(coords) >= 2:
                    ca["lines"].append(
                        {
                            "name": name,
                            "kind": kind,
                            "coordinates": coords,
                            "source": "noaa-enc",
                            "geometryRole": "charted outline"
                            if kind in ("channel", "bridge")
                            else "charted line",
                        }
                    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache", type=Path, default=Path("/tmp/crossing-atlas-source"))
    args = p.parse_args()
    cache = args.cache
    cache.mkdir(exist_ok=True, parents=True)
    regions = {k: {"labels": [], "lines": [], "harbors": []} for k in REGIONS}
    geo_names(cache, regions)
    get_noaa(cache, regions["california"])
    with ThreadPoolExecutor(max_workers=3) as pool:
        regions["baltic"]["harbors"] = list(
            pool.map(lambda it: harbor_patch(it, cache), HARBORS.items())
        )
    for r in regions.values():
        index = {}
        for ft in r["labels"]:
            key = (ft["name"], round(ft["lon"], 3), round(ft["lat"], 3), ft["kind"])
            index.setdefault(key, ft)
        r["labels"] = sorted(
            index.values(), key=lambda a: (a["rank"], a["kind"], a["name"], a["lat"])
        )
    out = {"sources": SOURCES, "queryUrls": RECORD_URLS, "regions": regions}
    FEATURES.write_bytes(
        gzip.compress(
            json.dumps(out, separators=(",", ":"), sort_keys=True).encode(),
            mtime=0,
            compresslevel=9,
        )
    )
    print(f"{FEATURES.stat().st_size:,} byte source extract", flush=True)


if __name__ == "__main__":
    main()
