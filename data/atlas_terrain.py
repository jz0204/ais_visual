"""Generate land-only hillshade for the fleet atlas from the providers' elevation grids."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import urllib.parse

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.dont_write_bytecode = True
import atlas_depth_build as bathy


WIDTHS = {"sf": 2048, "baltic": 1210, "helsinki": 1280}
VERTICAL_EXAGGERATION = {"sf": 1.85, "baltic": 3.3, "helsinki": 2.45}
SF_QUERY = "Band1[752:4:9184][4744:4:15656]"
SF_SHA256 = "e731c4c6f917c7ecb5d57360b68dbd992be55c8c8985b30a5d6eeca89723483a"
EMODNET_GRID_SHA256 = {
    "baltic": "8c452c2ffcfe205b095fc08e3eaa30051e734498f1e79b973ee3a5f965e988e5",
    "helsinki": "5a479c2899430130a03d5706cb796f67f81a41beceebce42e65501c7b9163b31",
}


def terrain_grid(key, cache, noaa_subset):
    if key == "sf":
        path = noaa_subset or cache / "sf-terrain-stride-four.dods"
        if noaa_subset is None and not path.exists():
            url = bathy.NOAA + "?" + urllib.parse.quote(SF_QUERY, safe=":")
            payload = bathy.read_url(url)
            if hashlib.sha256(payload).hexdigest() != SF_SHA256:
                raise ValueError("NOAA returned an unexpected elevation grid")
            with tempfile.NamedTemporaryFile(dir=cache, delete=False) as temp:
                temp.write(payload)
                cache_file = Path(temp.name)
            cache_file.replace(path)
        z, lat, lon, digests = bathy.read_noaa(path)
        expected = [SF_SHA256]
    else:
        z, lat, lon, digests = bathy.read_emodnet(bathy.REGIONS[key], cache)
        # The original WCS GeoTIFFs contain both land and seabed. The bathymetric
        # excerpts retain each raw response's hash, including the land values.
        with np.load(bathy.SOURCE_DIR / f"atlas_depth_{key}.npz") as snapshot:
            expected = snapshot["raw_sha256"].tolist()
    if digests != expected:
        # GeoTIFF encoder updates may change headers without changing grid values.
        numeric_digest = hashlib.sha256(np.ascontiguousarray(z, dtype="<f4")).hexdigest()
        if numeric_digest != EMODNET_GRID_SHA256.get(key):
            raise ValueError(f"{key}: source responses differ from the pinned elevation model")
    return z, lat, lon


def js_data(filename, name):
    text = (bathy.DIST / filename).read_text()
    return json.loads(text.split(f"globalThis.{name} = ", 1)[1].strip().removesuffix(";"))


def overlaps(a, b):
    return a[2] > b[0] and b[2] > a[0] and a[3] > b[1] and b[3] > a[1]


def projected_ring(ring, bounds, width, height):
    west, south, east, north = bounds
    coords = np.asarray(ring)
    x = width * (coords[:, 0] - west) / (east - west)
    y = height * (bathy.mercator(north) - bathy.mercator(coords[:, 1])) / (bathy.mercator(north) - bathy.mercator(south))
    return np.stack((x, y), axis=-1)


def paint_polygons(target, polygons, bounds):
    width, height = target.size
    draw = ImageDraw.Draw(target)
    for polygon in polygons:
        shell = projected_ring(polygon[0], bounds, width, height)
        if shell[:, 0].max() < 0 or shell[:, 0].min() > width or shell[:, 1].max() < 0 or shell[:, 1].min() > height:
            continue
        if len(polygon) == 1:
            draw.polygon([tuple(p) for p in shell], fill=255)
            continue
        # A hole in one polygon must not erase an island drawn by another.
        ox, oy = np.maximum(np.floor(shell.min(axis=0)), [0, 0]).astype(int)
        right, bottom = np.minimum(np.ceil(shell.max(axis=0)) + 1, [width, height]).astype(int)
        if right <= ox or bottom <= oy:
            continue
        local = Image.new("L", (right - ox, bottom - oy))
        local_draw = ImageDraw.Draw(local)
        local_draw.polygon([tuple(p) for p in shell - [ox, oy]], fill=255)
        for hole in polygon[1:]:
            ring = projected_ring(hole, bounds, width, height)
            local_draw.polygon([tuple(p) for p in ring - [ox, oy]], fill=0)
        target.paste(255, (ox, oy, right, bottom), local)


def land_mask(key, region, geog, width, height):
    bounds = region["bounds"]
    mask = Image.new("L", (width, height))
    geo_id = "california" if key == "sf" else "baltic"
    for g in geog["regions"]:
        if g["id"] == geo_id:
            for chunk in g["land"]:
                if chunk["scale"] == "coastal" and overlaps(bounds, chunk["bounds"]):
                    paint_polygons(mask, chunk["polygons"], bounds)
    if key == "sf":
        bay = js_data("coasts.js", "CHART_GEOGRAPHY")
        detail = Image.new("L", mask.size)
        paint_polygons(detail, bay["polygons"], bounds)
        west, south, east, north = bay["bounds"]
        box = projected_ring([[west, north], [east, south]], bounds, width, height).ravel()
        rect = tuple(np.clip(np.rint(box), [0, 0, 0, 0], [width, height, width, height]).astype(int))
        mask.paste(detail.crop(rect), rect)
    return np.asarray(mask) != 0


def land_heights(grid, bounds, mask):
    z, lat, lon = grid
    height, width = mask.shape
    x, y = bathy.pixel_grid(bounds, width, height)
    u = (x - lon[0]) / (lon[-1] - lon[0]) * (len(lon) - 1)
    v = (y - lat[0]) / (lat[-1] - lat[0]) * (len(lat) - 1)
    coords = np.array(np.broadcast_arrays(v[:, None], u[None, :]), dtype=np.float32)
    valid = np.isfinite(z) & (z >= 0) & (z < 3500)
    weight = ndimage.map_coordinates(valid.astype(np.float32), coords, order=1, mode="nearest")
    heights = ndimage.map_coordinates(np.where(valid, z, 0).astype(np.float32), coords, order=1, mode="nearest")
    heights = np.divide(heights, weight, out=np.zeros_like(heights), where=weight > 0)
    land = mask & (weight >= 0.5)
    # Extend nearby land heights for the derivative only to prevent a false
    # coastal bevel from the adjacent depths. Clear all water from the final PNG.
    nearest = ndimage.distance_transform_edt(~land, return_distances=False, return_indices=True)
    return heights[tuple(nearest)], land


def illumination(z, spacing, exaggeration, sigma):
    smoothed = ndimage.gaussian_filter(z, sigma, mode="nearest")
    dy, dx = np.gradient(smoothed)
    dx = dx * exaggeration / spacing
    dy = dy * exaggeration / spacing
    length = np.sqrt(1 + dx**2 + dy**2)
    altitude = math.radians(41)
    horizontal = math.cos(altitude)
    vertical = math.sin(altitude)
    # Direction components for image axes east and south. NW is the main light;
    # a small west light keeps ridgelines parallel to the main azimuth legible.
    directional = 0.80 * (dx + dy) / math.sqrt(2) + 0.20 * dx
    return (horizontal * directional + vertical) / length - vertical


def transparent_relief(z, land, bounds, exaggeration):
    height, width = land.shape
    west, _, east, _ = bounds
    _, y = bathy.pixel_grid(bounds, width, height)
    spacing = 6378137 * math.radians(east - west) / width * np.cos(np.deg2rad(y[:, None]))
    light = 0.77 * illumination(z, spacing, exaggeration, 0.72) + 0.23 * illumination(z, spacing, exaggeration, 3.10)
    highlights = 0.24 * np.minimum(np.maximum(light, 0) / 0.31, 1) ** 0.88
    shadows = 0.34 * np.minimum(np.maximum(-light, 0) / 0.57, 1) ** 0.91
    edge_x = np.minimum(np.arange(width) + 0.5, width - np.arange(width) - 0.5)
    edge_y = np.minimum(np.arange(height) + 0.5, height - np.arange(height) - 0.5)
    taper = np.minimum(1, np.minimum(edge_y[:, None], edge_x[None, :]) / max(8, width*0.012))
    alpha_code = np.rint((highlights + shadows) * taper * land * 255 / 3).astype(np.uint8)
    indices = np.where((alpha_code > 0) & (light > 0), alpha_code + 128, alpha_code).astype(np.uint8)
    image = Image.fromarray(indices).convert("P")
    image.putpalette([15, 15, 15] * 128 + [248, 248, 248] * 128)
    transparency = bytes(min(255, (i % 128) * 3) for i in range(256))
    image.info["transparency"] = transparency
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "crossing-room-depth-wcs")
    parser.add_argument("--noaa-dods", type=Path, help="previously downloaded NOAA stride-four DAP response")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    geog = js_data("atlas-geography.js", "ATLAS_GEOGRAPHY")
    regions = []
    for key, width in WIDTHS.items():
        region = bathy.REGIONS[key]
        bounds = region["bounds"]
        height = round(width * (bathy.mercator(bounds[3]) - bathy.mercator(bounds[1])) /
                       math.radians(bounds[2] - bounds[0]))
        grid = terrain_grid(key, args.cache, args.noaa_dods)
        mask = land_mask(key, region, geog, width, height)
        z, land = land_heights(grid, bounds, mask)
        image = transparent_relief(z, land, bounds, VERTICAL_EXAGGERATION[key])
        filename = f"atlas-terrain-{key}.png"
        image.save(bathy.DIST / filename, optimize=True)
        source_spacing = "33–41 m (⅓ arc-second NOAA model sampled every four cells)" if key == "sf" else region["nominalResolution"]
        regions.append(dict(id=region["id"], name=region["name"], bounds=bounds, width=width, height=height,
                            image=filename, projection="EPSG:3857", source=region["source"], sourceSpacing=source_spacing))
        print(f"{key}: {width} × {height}, {land.sum():,} terrain cells, {(bathy.DIST/filename).stat().st_size:,} bytes", flush=True)
    manifest = dict(regions=regions, style="Neutral black and white with per-pixel alpha",
                    masks="GSHHG v2.3.7; Ranta10 (Syke and National Land Survey of Finland); California CDT / NOAA CUSP and U.S. Census TIGERweb")
    (bathy.DIST / "atlas-terrain.js").write_text("// Offline land hillshade. See data/atlas_depth_sources.md.\n"
        + "globalThis.CR_TERRAIN = " + json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    main()
