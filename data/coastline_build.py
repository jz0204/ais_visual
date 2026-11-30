#!/usr/bin/python3
"""Rebuild San Francisco Bay display land and geographic labels from the included source extract.

Requires GDAL Python bindings with GEOS. Run /usr/bin/python3 data/coastline_build.py
in a Debian environment with python3-gdal. Pass --refresh to obtain current source data.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from osgeo import ogr

ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / 'data' / 'coastline_sources.json.gz'
OUTPUT = ROOT / 'dist' / 'coasts.js'
BBOX = (-122.85, 37.35, -121.90, 38.20)
HARBOR_BBOX = (-122.345, 37.725, -122.194, 37.816)
COAST = 'https://services3.arcgis.com/uknczv4rpevve42E/arcgis/rest/services/California_Cartographic_Coastal_Polygons/FeatureServer/31'
HYDRO = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/1'
GAZETTEER = 'https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer'
CATALOG = 'https://www.arcgis.com/home/item.html?id=f7c7ac7e62c645779c98f46a117cf062'
COAST_PILOT = 'https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp7/CPB7_WEB.pdf'

# GNIS multiplexes coordinates for some place names. Use the first published coordinate.
# Priorities within a given zoom level may be used for decluttering, smaller first.
PLACES = {
    3: {
        'San Francisco': 1, 'Oakland': 1, 'Alameda': 2, 'Sausalito': 2,
        'Berkeley': 2, 'Tiburon': 3, 'Richmond': 3, 'San Leandro': 3,
        'Emeryville': 3, 'Daly City': 4, 'San Mateo': 4, 'San Rafael': 4,
    },
    5: {
        'Alcatraz Island': 1, 'Angel Island': 1, 'Treasure Island': 1,
        'Yerba Buena Island': 2, 'Bay Farm Island': 2,
        'Point Bonita': 3, 'Point Blunt': 4, 'Hunters Point': 3,
        'Red Rock Island': 4, 'Brooks Island': 4, 'Point Cavallo': 4,
        'Lime Point': 3, 'Fort Point': 3, 'Point San Quentin': 4,
    },
    7: {'Oakland Inner Harbor': 3, 'Oakland Outer Harbor': 3, 'Horseshoe Bay': 3},
}
# Display positions for wide waterway names in NOAA Coast Pilot 7, ch. 7.
# These are text anchors chosen for legibility, not surveyed feature points.
WATER_LABELS = [
    ('San Francisco Bay', -122.338, 37.862, 1),
    ('Golden Gate', -122.497, 37.819, 1),
    ('Raccoon Strait', -122.446, 37.876, 2),
    ('San Pablo Bay', -122.397, 38.061, 2),
    ('Richardson Bay', -122.487, 37.870, 3),
]


def query(url, params):
    request_url = url + '/query?' + urlencode(params)
    with urlopen(request_url, timeout=45) as reply:
        original = reply.read()
    body = json.loads(original)
    if 'error' in body or not body.get('features') or body.get('exceededTransferLimit'):
        raise ValueError(f'Incomplete GIS query response for {url}: {str(body.get("error"))[:300]}')
    return {'url': request_url, 'sha256': hashlib.sha256(original).hexdigest(), 'data': body}


def download():
    envelope = ','.join(str(n) for n in BBOX)
    base = {'geometryType': 'esriGeometryEnvelope', 'geometry': envelope, 'inSR': 4326,
            'spatialRel': 'esriSpatialRelIntersects', 'outSR': 4326, 'returnGeometry': 'true'}
    shoreline = query(COAST, {
        **base, 'f': 'geojson', 'where': "OFFSHORE IN ('bay','ocean')",
        'outFields': 'OBJECTID,OFFSHORE', 'maxAllowableOffset': 0.00007,
        'geometryPrecision': 6, 'orderByFields': 'OBJECTID',
    })
    if {f['properties']['OFFSHORE'] for f in shoreline['data']['features']} != {'ocean', 'bay'}:
        raise ValueError('The source did not return both ocean and San Francisco Bay water polygons.')
    harbor = query(HYDRO, {
        **base, 'f': 'geojson', 'where': 'AREAWATER > 0',
        'geometry': ','.join(map(str, HARBOR_BBOX)),
        'outFields': 'BASENAME,NAME', 'maxAllowableOffset': 0.000035,
        'geometryPrecision': 6, 'orderByFields': 'OBJECTID',
    })
    names = {}
    for layer, places in PLACES.items():
        selected = ','.join("'" + s.replace("'", "''") + "'" for s in places)
        names[str(layer)] = query(f'{GAZETTEER}/{layer}', {
            **base, 'f': 'json', 'where': f'gaz_name IN ({selected})',
            'outFields': 'gaz_id,gaz_name,gaz_featureclass', 'orderByFields': 'gaz_id,OBJECTID',
        })
    return {'shoreline': shoreline, 'harbor': harbor, 'names': names}


def polygon_parts(feature):
    if feature.GetGeometryName() == 'POLYGON':
        yield feature
    elif feature.GetGeometryName() in ('MULTIPOLYGON', 'GEOMETRYCOLLECTION'):
        for part in feature:
            yield from polygon_parts(part)


def box(bounds):
    west, south, east, north = bounds
    ring = ogr.Geometry(ogr.wkbLinearRing)
    for x, y in [(west, south), (east, south), (east, north), (west, north), (west, south)]:
        ring.AddPoint_2D(x, y)
    result = ogr.Geometry(ogr.wkbPolygon)
    result.AddGeometry(ring)
    return result


def coast_polygons(records):
    land = box(BBOX)
    for key, extent in [('shoreline', box(BBOX)), ('harbor', box(HARBOR_BBOX))]:
        for feature in records[key]['data']['features']:
            water = ogr.CreateGeometryFromJson(json.dumps(feature['geometry'])).MakeValid()
            land = land.Difference(water.Intersection(extent))
    if not land.IsValid():
        raise ValueError('Invalid regional land mask')
    shapes = []
    for part in sorted(polygon_parts(land), key=lambda p: -p.GetArea()):
        # Omit sub-meter slivers made by intersections of the two land/water sources.
        if part.GetArea() < 1e-10:
            continue
        coords = []
        for i in range(part.GetGeometryCount()):
            raw_ring = part.GetGeometryRef(i)
            points = [[round(x, 8), round(y, 8)] for x, y, *_ in raw_ring.GetPoints()]
            if points[0] != points[-1]:
                raise ValueError('Unclosed coastline ring')
            coords.append(points)
        shapes.append(coords)
    return shapes


def chart_labels(names):
    labels = []
    seen = set()
    for key, response in names.items():
        layer = int(key)
        for f in response['data']['features']:
            attr = f['attributes']
            name, identifier = attr['gaz_name'], attr['gaz_id']
            if identifier in seen:
                continue
            seen.add(identifier)
            geom = f['geometry']
            lon, lat = geom['points'][0][:2] if 'points' in geom else (geom['x'], geom['y'])
            labels.append({'name': name, 'lon': round(lon, 6), 'lat': round(lat, 6),
                           'kind': {3: 'city', 5: 'landmark', 7: 'water'}[layer],
                           'priority': PLACES[layer][name], 'gnis': identifier})
    for name, lon, lat, rank in WATER_LABELS:
        labels.append({'name': name, 'lon': lon, 'lat': lat, 'kind': 'water', 'priority': rank})
    return sorted(labels, key=lambda l: (l['priority'], l['name']))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh', action='store_true')
    args = parser.parse_args()
    if args.refresh or not ARCHIVE.exists():
        records = download()
        contents = json.dumps(records, separators=(',', ':')).encode()
        ARCHIVE.write_bytes(gzip.compress(contents, compresslevel=9, mtime=0))
    else:
        records = json.loads(gzip.decompress(ARCHIVE.read_bytes()))
    result = {
        'source': {'name': 'California CDT / NOAA CUSP and U.S. Census TIGERweb', 'url': CATALOG,
                   'license': 'Public domain government work',
                   'harborUrl': HYDRO,
                   'labelSource': 'USGS Geographic Names Information System and NOAA Coast Pilot 7',
                   'labelUrl': GAZETTEER, 'waterLabelUrl': COAST_PILOT,
                   'scope': 'Generalized bay and ocean shoreline for geographic context.'},
        'bounds': list(BBOX),
        'polygons': coast_polygons(records),
        'labels': chart_labels(records['names']),
    }
    OUTPUT.write_text('// Offline San Francisco Bay cartography. Rebuild with data/coastline_build.py.\n'
                      + 'globalThis.CHART_GEOGRAPHY = '
                      + json.dumps(result, separators=(',', ':'), ensure_ascii=False) + ';\n')
    print(f'{len(result["polygons"])} land polygons, {len(result["labels"])} labels, '
          f'{OUTPUT.stat().st_size:,} bytes.')


if __name__ == '__main__':
    main()
