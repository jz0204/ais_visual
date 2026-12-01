"""Build the offline bathymetry. Run from any directory with NumPy, SciPy, Pillow and contourpy."""

import argparse
import concurrent.futures
import hashlib
import io
import json
import math
import re
import struct
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path

import contourpy
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SOURCE_DIR = ROOT / "data"
WCS = "https://ows.emodnet-bathymetry.eu/wcs"
NOAA = "https://www.ngdc.noaa.gov/thredds/dodsC/regional/san_francisco_13_mhw_2010.nc.dods"
NOAA_QUERY = "Band1[752:8:9184][4744:8:15656]"
NOAA_PAGE = "https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem:417/html"
EMODNET_DOI = "https://doi.org/10.12770/ff3aff8a-cff1-44a3-a2c8-1910bf109f85"

NOAA_CREDIT = {
    "name": "NOAA National Geophysical Data Center (2010), San Francisco Bay ⅓ arc-second MHW Coastal Digital Elevation Model",
    "url": NOAA_PAGE,
    "license": "U.S. government work, public domain in the United States",
}
EMODNET_CREDIT = {
    "name": "EMODnet Bathymetry Consortium (2022), EMODnet Digital Bathymetry (DTM 2022)",
    "url": EMODNET_DOI,
    "license": "CC BY 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "The European Union owns the EMODnet source product. Crossing Room resampled and styled this adapted map.",
}
REGIONS = {
    "sf": {
        "id": "san-francisco", "name": "San Francisco Bay", "bounds": [-122.859, 37.39, -121.851, 38.17],
        "width": 1280, "source": NOAA_CREDIT, "datum": "Mean high water (MHW)",
        "nominalResolution": "⅓ arc-second source, sampled every 8 cells (65–82 m)",
        "description": "NOAA’s 2010 coastal elevation model. Depth is metres below mean high water. The source surveys span 1922–2009.",
        "contours": [2, 5, 10, 20, 50, 100, 200],
    },
    "baltic": {
        "id": "baltic", "name": "Baltic Sea", "bounds": [9.3, 53.3, 32.2, 66.65],
        "requestGrid": (1428, 1450), "tiles": (7, 5), "width": 1210,
        "source": EMODNET_CREDIT, "datum": "Lowest astronomical tide (LAT)",
        "nominalResolution": "1/16 arc-minute source, atlas samples roughly 0.7–1.1 km apart",
        "description": "EMODnet 2022 European marine terrain model. Depth is metres below lowest astronomical tide. Source density varies.",
        "contours": [5, 10, 20, 50, 100, 200, 500],
    },
    "helsinki": {
        "id": "helsinki", "name": "Helsinki approaches", "bounds": [23.2, 59.55, 26.5, 60.45],
        "requestGrid": (1260, 800), "tiles": (1, 1), "width": 1280,
        "source": EMODNET_CREDIT, "datum": "Lowest astronomical tide (LAT)",
        "nominalResolution": "1/16 arc-minute source, atlas samples roughly 125–150 m apart",
        "description": "Finer sample of the EMODnet 2022 terrain model across the Gulf of Finland. Depth is metres below lowest astronomical tide.",
        "contours": [2, 5, 10, 20, 50, 100],
    },
}


def read_url(url):
    request = urllib.request.Request(url, headers={"User-Agent": "CrossingRoom-OfflineBathymetry/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=65) as response:
                return response.read()
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def read_noaa(cached):
    url = NOAA + "?" + urllib.parse.quote(NOAA_QUERY, safe=":")
    raw = cached.read_bytes() if cached else read_url(url)
    header, data = raw.split(b"\nData:\n", 1)
    rows, cols = map(int, re.search(rb"Float32 Band1\[lat = (\d+)\]\[lon = (\d+)\]", header).groups())
    offset = 0

    def array(dtype, length):
        nonlocal offset
        if struct.unpack_from(">II", data, offset) != (length, length):
            raise ValueError("Unexpected DAP array length")
        values = np.frombuffer(data, dtype=dtype, count=length, offset=offset + 8)
        offset += 8 + length * values.dtype.itemsize
        return values

    z = array(">f4", cols * rows).reshape(rows, cols)
    lat = array(">f8", rows)
    lon = array(">f8", cols)
    if offset != len(data) or np.any(np.diff(lat) <= 0) or np.any(np.diff(lon) <= 0):
        raise ValueError("Unexpected DAP dimensions or coordinate order")
    return z, lat, lon, [hashlib.sha256(raw).hexdigest()]


def read_emodnet(region, cache_dir):
    nx, ny = region["requestGrid"]
    tile_cols, tile_rows = region["tiles"]
    west, south, east, north = region["bounds"]
    x_edges = np.linspace(west, east, nx + 1)
    y_edges = np.linspace(north, south, ny + 1)
    col_groups = np.array_split(np.arange(nx), tile_cols)
    row_groups = np.array_split(np.arange(ny), tile_rows)
    tiles = [(r, c) for r in row_groups for c in col_groups]
    grid = np.empty((ny, nx), dtype=np.float32)
    payload_hashes = []

    def get_tile(tile):
        rows, cols = tile
        r0, c0 = rows[0], cols[0]
        box = [x_edges[c0], y_edges[rows[-1] + 1], x_edges[cols[-1] + 1], y_edges[r0]]
        params = dict(service="WCS", version="1.0.0", request="GetCoverage", coverage="emodnet:mean_2022",
                      CRS="EPSG:4326", BBOX=",".join(f"{n:.10f}" for n in box), WIDTH=len(cols), HEIGHT=len(rows),
                      FORMAT="GeoTIFF", INTERPOLATION="nearest neighbor")
        url = WCS + "?" + urllib.parse.urlencode(params)
        path = cache_dir / (hashlib.sha256(url.encode()).hexdigest() + ".tif")
        raw = path.read_bytes() if path.exists() else read_url(url)
        if not raw.startswith((b"II", b"MM")):
            raise ValueError(f"Unusable WCS response for {box}: {raw[:350]}")
        if not path.exists():
            path.write_bytes(raw)
        with Image.open(io.BytesIO(raw)) as im:
            if im.size != (len(cols), len(rows)):
                raise ValueError("Unexpected WCS size")
            z = np.asarray(im, dtype=np.float32).copy()
            matrix = im.tag_v2.get(34264)
            if matrix and not np.allclose([matrix[0], matrix[5], matrix[3], matrix[7]],
                                          [(box[2]-box[0])/len(cols), -(box[3]-box[1])/len(rows), box[0], box[3]]):
                raise ValueError("WCS returned unexpected georeferencing")
        return r0, c0, z, hashlib.sha256(raw).hexdigest()

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for r0, c0, z, digest in pool.map(get_tile, tiles):
            grid[r0:r0+z.shape[0], c0:c0+z.shape[1]] = z
            payload_hashes.append(digest)
    return grid[::-1], ((y_edges[:-1] + y_edges[1:]) / 2)[::-1], (x_edges[:-1] + x_edges[1:]) / 2, payload_hashes


def source_grid(key, refresh, cache_dir, noaa_fixture):
    path = SOURCE_DIR / f"atlas_depth_{key}.npz"
    if refresh or not path.exists():
        if key == "sf":
            z, lat, lon, digests = read_noaa(noaa_fixture)
        else:
            z, lat, lon, digests = read_emodnet(REGIONS[key], cache_dir)
        # The portable archive stores decimetre elevations. Discard out-of-range nodata and sentinel values.
        valid = np.isfinite(z) & (z > -3000) & (z < 3000)
        q = np.full(z.shape, -32768, dtype=np.int16)
        q[valid] = np.rint(z[valid] * 10).astype(np.int16)
        if not np.any((q < -50) & valid) or not np.any(q > 10):
            raise ValueError("Coverage lacks expected land and sea elevations")
        # Retain bathymetry, compress all at/above-datum terrain to a common dry code.
        q[q > 0] = 0
        np.savez_compressed(path, elevation_dm=q, lat=lat, lon=lon, raw_sha256=digests)
    with np.load(path) as source:
        return source["elevation_dm"], source["lat"], source["lon"]


# Reference points select connected marine cells in each combined land/seafloor model.
# These include the areas that continue outside the geographic crop.
SEA_POINTS = {
    "sf": [(-122.6, 37.77), (-122.85, 38.1)],
    "baltic": [(19.5, 58.6), (10.1, 64.5), (21.2, 55.3), (9.45, 53.84)],
    "helsinki": [(24.85, 59.85)],
}
COLOR_STOPS = [
    (0, "#315968"), (2, "#2a5261"), (5, "#234b5b"), (10, "#1e4352"),
    (20, "#193c4b"), (50, "#153442"), (100, "#122e3c"), (200, "#102a38"),
    (500, "#0e2634"), (850, "#0c2331"),
]
DAY_COLOR_STOPS = [
    (0, "#cce8df"), (2, "#bddfd6"), (5, "#add7d1"), (10, "#9ccfd0"),
    (20, "#8ac0c9"), (50, "#74afbd"), (100, "#659fb1"), (200, "#568fa4"),
    (500, "#487f98"), (850, "#416f8b"),
]


def mercator(lat):
    return np.arcsinh(np.tan(np.deg2rad(lat)))


def marine_cells(key, q, lat, lon):
    # Negative terrestrial depressions in a topo-bathymetric model are not soundings.
    labels, _ = ndimage.label((q != -32768) & (q < 0), structure=np.ones((3, 3)))
    ids = set()
    for x, y in SEA_POINTS[key]:
        label = labels[np.abs(lat-y).argmin(), np.abs(lon-x).argmin()]
        if label:
            ids.add(label)
    if not ids:
        raise ValueError("Open-water reference points did not intersect marine cells")
    return np.isin(labels, list(ids))


def pixel_grid(bounds, width, height):
    west, south, east, north = bounds
    northing = mercator(north)
    span = northing - mercator(south)
    y = northing - ((np.arange(height) + 0.5) / height) * span
    x = west + ((np.arange(width) + 0.5) / width) * (east - west)
    return x, np.rad2deg(np.arctan(np.sinh(y)))


def clip_bay_land(wet, bounds):
    text = (DIST / "coasts.js").read_text()
    coast = json.loads(text.split(" = ", 1)[1].strip().removesuffix(";"))
    west, south, east, north = bounds
    height, width = wet.shape
    dy = mercator(north) - mercator(south)
    land = Image.new("L", (width, height))
    draw = ImageDraw.Draw(land)
    for polygon in coast["polygons"]:
        for i, ring in enumerate(polygon):
            coords = np.asarray(ring)
            x = (coords[:, 0] - west) / (east - west) * width
            y = (mercator(north) - mercator(coords[:, 1])) / dy * height
            draw.polygon(list(zip(x, y)), fill=255 if i == 0 else 0)
    return wet & (np.asarray(land) == 0)


def reproject(key, region, q, source_wet, lat, lon, width, height):
    x, y = pixel_grid(region["bounds"], width, height)
    j = ((x - lon[0]) / (lon[-1] - lon[0])) * (len(lon) - 1)
    i = ((y - lat[0]) / (lat[-1] - lat[0])) * (len(lat) - 1)
    coords = np.array(np.broadcast_arrays(i[:, None], j[None, :]))
    wet = ndimage.map_coordinates(source_wet.astype(np.uint8), coords, order=0, mode="nearest") != 0
    # Average adjacent marine cells only. Land and fill values do not enter the water depth.
    numer = ndimage.map_coordinates(np.where(source_wet, -q.astype(np.float32)*0.1, 0),
                                    coords, order=1, mode="nearest")
    denom = ndimage.map_coordinates(source_wet.astype(np.float32), coords, order=1, mode="nearest")
    depth = np.divide(numer, denom, out=np.zeros_like(numer), where=denom>0)
    if key == "sf":
        wet = clip_bay_land(wet, region["bounds"])
    return depth, wet


def water_shading(region, depth, wet):
    height, width = depth.shape
    west, south, east, north = region["bounds"]
    nearest_wet = ndimage.distance_transform_edt(~wet, return_distances=False, return_indices=True)
    extended = depth[tuple(nearest_wet)]
    smooth = ndimage.gaussian_filter(extended, 0.85)
    dy, dx = np.gradient(smooth)
    _, latitudes = pixel_grid(region["bounds"], width, height)
    spacing = 6378137 * math.radians(east - west) * np.cos(np.deg2rad(latitudes[:, None])) / width
    # Northwest light. Keep the modulation bounded so color remains a depth cue.
    relief = np.clip((-(dx + dy) / spacing) * 14, -0.8, 0.8) * 8
    # The 0.65-pixel filter generalizes contour linework at display resolution.
    # Every path comes from interpolation along the specified metre isovalue.
    contour_depth = ndimage.gaussian_filter(extended, 0.65)
    contour = contourpy.contour_generator(z=np.ma.array(contour_depth, mask=~wet))
    supersample = 2
    strokes = Image.new("L", (width * supersample, height * supersample))
    draw = ImageDraw.Draw(strokes)
    for level in region["contours"]:
        major = level in (10, 50, 100, 200, 500)
        for path in contour.lines(level):
            if len(path) < 4 or np.ptp(path, axis=0).max() < 3:
                continue
            draw.line([tuple(v) for v in (path + 0.5)*supersample],
                      fill=105 if major else 73, width=2 if major else 1)
    strokes = np.asarray(strokes.resize((width, height), Image.Resampling.LANCZOS)) / 255
    return relief, strokes


def relief_image(depth, wet, relief, strokes, color_stops, line_color):
    stops = np.array([point for point, _ in color_stops], dtype=float)
    rgb_stops = np.array([tuple(bytes.fromhex(color[1:])) for _, color in color_stops])
    rgb = np.stack([np.interp(np.log1p(depth), np.log1p(stops), rgb_stops[:, c]) for c in range(3)], axis=-1)
    rgb += relief[:, :, None]
    rgb += (line_color - rgb) * strokes[:, :, None]
    rgb[~wet] = 0
    palette_image = Image.fromarray(np.clip(np.rint(rgb), 0, 255).astype(np.uint8)).quantize(
        colors=224, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    indices = np.array(palette_image)
    indices[~wet] = 255
    result = Image.fromarray(indices).convert("P")
    palette = palette_image.getpalette()
    result.putpalette(palette + [0]*(768-len(palette)))
    result.info["transparency"] = 255
    return result


def value_image(depth, wet):
    q = np.where(wet, np.maximum(1, np.rint(depth * 10) + 1), 0).astype(np.uint16)
    values = np.zeros((*q.shape, 4), dtype=np.uint8)
    values[..., 0] = q >> 8
    values[..., 1] = q & 255
    values[..., 3] = wet.astype(np.uint8) * 255
    return Image.fromarray(values)


def render(key, grid):
    region = REGIONS[key]
    q, lat, lon = grid
    bounds = region["bounds"]
    width = region["width"]
    height = round(width * (mercator(bounds[3]) - mercator(bounds[1])) / math.radians(bounds[2] - bounds[0]))
    value_width = round(width * 0.8)
    value_height = round(height * 0.8)
    source_wet = marine_cells(key, q, lat, lon)
    d, wet = reproject(key, region, q, source_wet, lat, lon, width, height)
    image = f"atlas-depth-{key}.png"
    day_image = f"atlas-depth-{key}-day.png"
    relief, strokes = water_shading(region, d, wet)
    night = relief_image(d, wet, relief, strokes, COLOR_STOPS, np.array([82, 133, 148]))
    night.save(DIST / image, optimize=True, transparency=255)
    day = relief_image(d, wet, relief, strokes * 0.67, DAY_COLOR_STOPS, np.array([60, 116, 128]))
    day.save(DIST / day_image, optimize=True, transparency=255)
    d, wet = reproject(key, region, q, source_wet, lat, lon, value_width, value_height)
    value_file = f"atlas-depth-{key}-values.png"
    value_image(d, wet).save(DIST / value_file, optimize=True)
    meta = {k: v for k, v in region.items() if k not in ("tiles", "requestGrid")}
    width_metres = (6378137 * math.radians(bounds[2] - bounds[0]) *
                    math.cos(math.radians((bounds[1] + bounds[3]) * 0.5)))
    meta.update(width=width, height=height, image=image, dayImage=day_image, valueImage=value_file,
                valueWidth=value_width, valueHeight=value_height, valueScale=0.1, valueOffset=-0.1,
                nodata=0, reference="metres below datum", projection="EPSG:3857",
                displayCellMetresAtCenter=round(width_metres / width, 1),
                valueCellMetresAtCenter=round(width_metres / value_width, 1))
    print(f"{key}: {width} × {height}, {wet.sum():,} sampled wet cells; "
          f"{(DIST / image).stat().st_size + (DIST / value_file).stat().st_size:,} bytes shipped", flush=True)
    return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="redownload the version-pinned model grids")
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "crossing-room-depth-wcs")
    parser.add_argument("--noaa-dods", type=Path, help="use a previously saved, identical NOAA DAP subset")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    regions = []
    for key in REGIONS:
        grid = source_grid(key, args.refresh, args.cache, args.noaa_dods)
        regions.append(render(key, grid))
    metadata = dict(regions=regions, colorStops=COLOR_STOPS, dayColorStops=DAY_COLOR_STOPS,
                    unit="m", encoding="q = 256*R + G; metres = (q-1)/10; q=0 or alpha=0 is missing")
    (DIST / "atlas-depth.js").write_text("// Offline modelled depths. See data/atlas_depth_sources.md.\n"
        + "globalThis.CR_DEPTH = " + json.dumps(metadata, ensure_ascii=False, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    main()
