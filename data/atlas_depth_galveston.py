"""Build the local Galveston bathymetry and its numerical depth probe."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import struct
import sys
import tempfile
import urllib.parse

import numpy as np
from PIL import Image
from scipy import ndimage

sys.dont_write_bytecode = True
import atlas_depth_build as atlas
from atlas_terrain import overlaps, paint_polygons


SNAPSHOT = atlas.SOURCE_DIR / "atlas_depth_galveston.npz"
MODEL = "https://www.ngdc.noaa.gov/thredds/dodsC/crm/cudem/crm_vol5_2023.nc"
CONSTRAINT = "z[17854:2:20846][13210:2:16454]"
RAW_SHA256 = "4b84cf7c19f191cdd16cd4ae87ef6739738b2127a322ec73266da7809ec55288"
REGION = {
    "id": "galveston", "name": "Galveston Bay and offshore approaches",
    "bounds": [-95.33, 28.96, -94.43, 29.79],
    "source": {
        "name": "NOAA National Centers for Environmental Information (2023), U.S. Coastal Relief Model, Western Gulf (Volume 5)",
        "url": "https://doi.org/10.25921/5zn5-kn44",
        "modelUrl": "https://www.ngdc.noaa.gov/thredds/catalog/crm/cudem/catalog.html?dataset=crmDatasetScan/cudem/crm_vol5_2023.nc",
        "license": "U.S. government work, public domain in the United States",
    },
    "datum": "EGM2008 geoid", "datumShort": "EGM2008", "verticalCRS": "EPSG:3855",
    "nominalResolution": "1 arc-second source, sampled every two postings (about 54 × 62 m)",
    "description": "NOAA's 2023 gridded terrain model. Values represent approximate depths below the EGM2008 geoid. Tides and clearance are separate.",
    "contours": [1, 2, 5, 10, 15, 20],
}


def source_grid(refresh, fixture):
    if refresh or fixture or not SNAPSHOT.exists():
        url = MODEL + ".dods?" + urllib.parse.quote(CONSTRAINT, safe=":")
        raw = fixture.read_bytes() if fixture else atlas.read_url(url)
        digest = hashlib.sha256(raw).hexdigest()
        if digest != RAW_SHA256:
            raise ValueError("The downloaded NOAA subset differs from the pinned 2023 model")
        header, body = raw.split(b"\nData:\n", 1)
        rows, cols = map(int, re.search(rb"Float32 z\[lat = (\d+)\]\[lon = (\d+)\]", header).groups())
        offset = 0

        def array(length, dtype):
            nonlocal offset
            if struct.unpack_from(">II", body, offset) != (length, length):
                raise ValueError("Unexpected DAP dimension header")
            values = np.frombuffer(body, dtype=dtype, count=length, offset=offset + 8)
            offset += 8 + values.nbytes
            return values

        z = array(rows * cols, ">f4").reshape(rows, cols)
        lat = array(rows, ">f8")
        lon = array(cols, ">f8")
        if offset != len(body) or not (np.all(np.diff(lat) > 0) and np.all(np.diff(lon) > 0)):
            raise ValueError("Unexpected coordinate order or trailing DAP data")
        valid = np.isfinite(z) & (z > -3000) & (z < 3000)
        q = np.full(z.shape, -32768, dtype=np.int16)
        q[valid] = np.minimum(0, np.rint(z[valid] * 10)).astype(np.int16)
        with tempfile.NamedTemporaryFile(dir=SNAPSHOT.parent, delete=False) as temp:
            np.savez_compressed(temp, elevation_dm=q, lat=lat, lon=lon, raw_sha256=digest)
            temp_path = Path(temp.name)
        temp_path.replace(SNAPSHOT)
    with np.load(SNAPSHOT) as source:
        return source["elevation_dm"], source["lat"], source["lon"]


def marine_cells(q, lat, lon):
    labels, _ = ndimage.label((q != -32768) & (q < 0), structure=np.ones((3, 3)))
    # An open Gulf point and known embayments identify water even if a narrow
    # channel spans less than one sampled cell. The land mask further clips it.
    marine_points = [(-94.605, 29.103), (-94.805, 29.311), (-94.725, 29.356),
                     (-94.95, 29.59), (-95.02, 29.175), (-94.599, 29.52)]
    ids = {int(labels[np.abs(lat-y).argmin(), np.abs(lon-x).argmin()]) for x, y in marine_points}
    ids.discard(0)
    if not ids:
        raise ValueError("Marine reference points missed the source grid")
    return np.isin(labels, list(ids))


def geography():
    script = (atlas.DIST / "atlas-galveston.js").read_text()
    prefix = re.search(r"globalThis\.CR_GALVESTON\s*=\s*", script)
    if not prefix:
        raise ValueError("Galveston shoreline bundle has an unrecognized format")
    return json.JSONDecoder().raw_decode(script[prefix.end():])[0]


def project(q, source_wet, lat, lon, coast, width, height):
    depths, wet = atlas.reproject("galveston", REGION, q, source_wet, lat, lon, width, height)
    mask = Image.new("L", (width, height))
    for chunk in coast["land"]:
        if chunk["scale"] == "coastal" and overlaps(REGION["bounds"], chunk["bounds"]):
            paint_polygons(mask, chunk["polygons"], REGION["bounds"])
    if not np.any(np.asarray(mask)):
        raise ValueError("Empty shoreline mask")
    return depths, wet & (np.asarray(mask) == 0)


def build(grid):
    q, lat, lon = grid
    west, south, east, north = REGION["bounds"]
    width = 1536
    height = round(width * (atlas.mercator(north) - atlas.mercator(south)) / math.radians(east - west))
    source_wet = marine_cells(q, lat, lon)
    coast = geography()
    depths, wet = project(q, source_wet, lat, lon, coast, width, height)
    hillshade, strokes = atlas.water_shading(REGION, depths, wet)
    stem = "atlas-depth-galveston"
    image = stem + ".png"
    day = stem + "-day.png"
    values = stem + "-values.png"
    atlas.relief_image(depths, wet, hillshade, strokes, atlas.COLOR_STOPS, np.array([82, 133, 148])).save(
        atlas.DIST / image, optimize=True, transparency=255)
    atlas.relief_image(depths, wet, hillshade, strokes*0.67, atlas.DAY_COLOR_STOPS, np.array([60, 116, 128])).save(
        atlas.DIST / day, optimize=True, transparency=255)
    value_width, value_height = round(width * 0.8), round(height * 0.8)
    depths, wet = project(q, source_wet, lat, lon, coast, value_width, value_height)
    atlas.value_image(depths, wet).save(atlas.DIST / values, optimize=True)
    width_metres = 6378137 * math.radians(east-west) * math.cos(math.radians((south+north)/2))
    record = dict(REGION, width=width, height=height, image=image, dayImage=day, valueImage=values,
                  valueWidth=value_width, valueHeight=value_height, valueScale=0.1, valueOffset=-0.1, nodata=0,
                  reference="metres below the EGM2008 geoid", projection="EPSG:3857",
                  displayCellMetresAtCenter=round(width_metres/width, 1),
                  valueCellMetresAtCenter=round(width_metres/value_width, 1))
    literal = json.dumps(record, ensure_ascii=False, separators=(",", ":"))
    (atlas.DIST / (stem + ".js")).write_text(
        "// NOAA 2023 Western Gulf relief model. See data/atlas_depth_galveston.md.\n"
        + "(() => {\n  const region = " + literal + ";\n"
        + "  globalThis.CR_GALVESTON_DEPTH = region;\n"
        + "  const regions = globalThis.CR_DEPTH?.regions;\n"
        + "  if (regions && !regions.some(item => item.id === region.id)) regions.push(region);\n"
        + "})();\n")
    print(f"{width} × {height}, {wet.sum():,} valid sampled depths", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="download and verify the NOAA source subset")
    parser.add_argument("--noaa-dods", type=Path, help="read the original pinned NOAA DAP response from disk")
    args = parser.parse_args()
    build(source_grid(args.refresh, args.noaa_dods))
