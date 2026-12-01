# Offline bathymetry

The atlas draws the seabed from digital elevation models. Each region includes georeferenced shaded relief, labelled contour levels in the manifest and a separate raster for sampling model depth. The source year, datum and sampling scale vary by region.

| Area | Source | Reference level | Relief pixel at center | Probe pixel at center |
| --- | --- | --- | ---: | ---: |
| San Francisco Bay | NOAA coastal DEM, 2010 | Mean high water (MHW) | 69 m | 87 m |
| Baltic Sea | EMODnet DTM 2022 | Lowest astronomical tide (LAT) | 1,054 m | 1,318 m |
| Helsinki approaches | EMODnet DTM 2022 | Lowest astronomical tide (LAT) | 143 m | 179 m |

## Providers and changes

NOAA National Geophysical Data Center (2010), *San Francisco Bay, California 1/3 arc-second MHW Coastal Digital Elevation Model*. NOAA National Centers for Environmental Information. The original survey dates span 1922–2009. NOAA released the model on 20 July 2010. Its source postings are ⅓ arc-second, roughly 8 by 10 m in the bay. This extract takes every eighth posting, roughly 65 by 82 m. The NOAA product is a U.S. government work in the public domain in the United States. The bay land mask also uses the project’s California CDT / NOAA CUSP and U.S. Census TIGERweb cartography. [NOAA dataset record](https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem:417/html) · [Source attributes](https://www.ngdc.noaa.gov/thredds/dodsC/regional/san_francisco_13_mhw_2010.nc.das)

EMODnet Bathymetry Consortium (2022), *EMODnet Digital Bathymetry (DTM 2022)*. EMODnet created the source data product. The European Union owns it and licenses it under Creative Commons Attribution 4.0 International. Crossing Room resampled the published mean-depth layer, selected marine cells and generated the colors, shaded relief and isobaths. Source surveys, interpolation and resolution vary across the region. The model grid uses 1/16 arc-minute postings, approximately 116 m north–south. East–west spacing decreases with latitude. [Dataset DOI](https://doi.org/10.12770/ff3aff8a-cff1-44a3-a2c8-1910bf109f85) · [Provider, datums and methodology](https://emodnet.ec.europa.eu/en/bathymetry) · [Terms of use](https://emodnet.ec.europa.eu/en/terms-use-emodnet-online-services-data-and-data-products) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Sampling and portrayal

The SF extent ends at 121.851° W near the NOAA model’s eastern edge. The Baltic mosaic contains 35 EPSG:4326 GeoTIFF responses for the versioned Web Coverage Service layer `emodnet:mean_2022`. A separate, finer request covers the Helsinki approaches. The provider samples the target geographic grids by nearest neighbor. The three input archives store rounded elevations in decimetres, ascending latitude and longitude, and SHA-256 digests of the original responses. A zero elevation represents any cell at or above the datum. The archive reserves −32768 for missing elevations. [EMODnet coverage service description](https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=1.0.0&request=DescribeCoverage&coverage=emodnet%3Amean_2022)

Marine cells are below the datum and connected on the sampled grid to known marine waters. This excludes land depressions and some narrow or enclosed basins. The San Francisco layer also clips cells against the offline shoreline. The renderer projects the marine cells to north-up Web Mercator and interpolates depth from adjacent wet cells. Northwest hill shading and a depth-dependent color scale portray the model. Contours use a 0.65-pixel Gaussian filter at the display resolution. Shading and contour generalization leave the probe values intact.

Colors and values describe depths below the specified reference surface. Estimating under-keel clearance also requires the tide at the AIS message time, a vessel’s draft and up-to-date channel conditions. NOAA designates its model for planning and modeling. Use current official nautical charts for navigation. Source surveys and sampling constrain accuracy at every zoom level.

## Offline use

Load `dist/atlas-depth.js` as a classic script. Each `CR_DEPTH.regions` entry contains its image paths, WGS 84 bounds in west/south/east/north order, dimensions, contour levels, datum, source record and license. The `image` and `dayImage` PNGs apply different colors to the same wet cells, contour geometry and shaded relief. The shared `valueImage` supplies the probe for both. The latitude of each raster row follows Web Mercator. Place the upper left corner at west/north and the lower right at east/south. Draw the Baltic overview first and the Helsinki detail over it.

The probe PNG uses opaque red and green channel bytes to store a positive integer. An alpha or packed value of zero means no depth sample. Given a point inside the region, read the original pixel without image smoothing. Use the finest covering raster and retain its land mask when sampling inside the Helsinki inset. The following formula uses latitude in radians for `M`.

```text
M(latitude) = asinh(tan(latitude))
column = floor(width * (longitude - west) / (east - west))
row = floor(height * (M(north) - M(latitude)) / (M(north) - M(south)))
packed = 256 * red + green
depth_metres = (packed - 1) / 10
```

Use the probe image’s own width and height. Check the pixel indices before reading. The exact east and south edges fall just outside the raster. At approximately 122.479° W, 37.820° N, the SF probe gives 96.3 m below MHW. A point on Alcatraz at 122.4228° W, 37.8267° N has no sample.

## Rebuild

Run `python data/atlas_depth_build.py` to regenerate all nine bathymetry PNGs and the JavaScript manifest from the included regional model excerpts and `dist/coasts.js`. An offline build requires Python, NumPy, SciPy, Pillow and contourpy. The delivered assets were built with Python 3.12, NumPy 2.3.5, SciPy 1.17.0, Pillow 13.0.0 and contourpy 1.3.3.

Run `python data/atlas_depth_build.py --refresh` to fetch the numeric subsets from NOAA OPeNDAP and EMODnet WCS. The builder caches versioned WCS responses under the system temporary directory. Use a fresh directory with `--cache DIRECTORY` to fetch them again. NOAA returns the exact DAP constraint `Band1[752:8:9184][4744:8:15656]`. The bounds, target dimensions and source grid strides are in `atlas_depth_build.py`.

## Land relief

`dist/atlas-terrain.js` exposes `CR_TERRAIN.regions`. Each land-only PNG has matching geographic bounds, actual pixel dimensions, source attribution and a Web Mercator projection. Composite it over the land fill with normal source-over blending. Neutral shadows and highlights encode illumination of actual terrain slopes. Open water, out-of-coverage cells and flat terrain are transparent.

San Francisco uses the land elevations in NOAA’s 2010 coastal DEM, sampled every fourth posting (roughly 33 by 41 m) for the Bay, Marin Headlands and East Bay hills. The 2,048-pixel-wide display has about 43 m cells near its center. The EMODnet 2022 combined model supplies finite terrain throughout the Baltic and Helsinki study rectangles. Helsinki uses the finer existing extraction at roughly 125–150 m spacing. The Baltic overview is sampled about 0.7–1.1 km apart. These hillshades show relative slope and illumination.

The generator reprojects the source elevations and calculates gradients using the ground spacing at each latitude. A primarily northwestern light at 41° and a secondary western light retain definition along ridges with different orientations. A small contribution from broader terrain gradients helps the shaded land read at regional scale. Vertical exaggeration is 1.85× in the Bay, 2.45× around Helsinki and 3.3× on the Baltic overview. A boundary taper softens the outer edge. The project shoreline clips the relief to land. Its regional GSHHG 2.3.7 outline (LGPL 3 or later), Finnish Ranta10 harbor shorelines (Syke and National Land Survey of Finland, CC BY 4.0), and Bay shoreline sources and permissions are documented with the map. [GSHHG release](https://doi.org/10.5281/zenodo.7007502) · [Finnish Ranta10 source](https://ckan.ymparisto.fi/dataset/ranta10-rantaviiva-1-10-000)

Run `python data/atlas_terrain.py` to download the versioned numeric source grids, verify their SHA-256 digests and make all three land PNGs and their manifest. The WCS requests and cache are shared with the bathymetry builder. The combined source responses retain land elevations, while the compact seabed archives store a single dry code. The finer NOAA terrain request uses `Band1[752:4:9184][4744:4:15656]`. Use `--cache DIRECTORY` and `--noaa-dods PATH` to rebuild entirely from cached numeric responses.
