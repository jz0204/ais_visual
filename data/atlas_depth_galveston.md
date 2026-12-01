# Galveston Bay bathymetry

The Galveston layer covers 95.33–94.43° W and 28.96–29.79° N, including lower Galveston Bay, Bolivar Roads, Galveston Channel and the western Gulf approaches. Two color images and a numerical probe share one source surface. The 1,536-pixel-wide map has approximately 57 m cells near its center. The probe has approximately 71 m cells.

NOAA National Centers for Environmental Information (2023), *Coastal Relief Models*, Western Gulf, Volume 5. NOAA released this integrated topographic and bathymetric grid on one-arc-second postings in WGS 84. Its `z` variable is positive-up elevation in metres above the Earth Gravitational Model 2008 geoid (EPSG:3855). NOAA identifies the source product as a U.S. government work in the public domain in the United States. [NOAA dataset DOI](https://doi.org/10.25921/5zn5-kn44) · [Volume 5 download and services](https://www.ngdc.noaa.gov/thredds/catalog/crm/cudem/catalog.html?dataset=crmDatasetScan/cudem/crm_vol5_2023.nc) · [Grid attributes](https://www.ngdc.noaa.gov/thredds/dodsC/crm/cudem/crm_vol5_2023.nc.das)

The atlas samples every second NOAA posting, about 54 m east–west and 62 m north–south. The included `atlas_depth_galveston.npz` stores below-datum elevations in decimetres, original latitude and longitude arrays, and the SHA-256 digest of the source response. Cells at or above the geoid share a zero code. Missing source values use −32768. The generator selects connected below-datum marine cells, resamples them to Web Mercator and clips them to the map’s detailed 2023 U.S. Census Bureau TIGER/Line shoreline. The mask removes mapped land from the probe and visual layers. Narrow waterways and very shallow water can have no sample. [TIGER/Line hydrography](https://www2.census.gov/geo/tiger/TIGER2023/AREAWATER/)

The day and night views retain the same geometry. The 1, 2, 5, 10, 15 and 20 m isobaths come from the modelled surface with subpixel smoothing. The numerical probe reads its own packed raster. A displayed 10 m means the modelled seabed lies approximately 10 m below the EGM2008 geoid at that location. Vessel clearance additionally depends on the tide relative to that reference, current channel conditions and draft. NOAA designates these data for research and modelling. Official nautical charts and current notices support navigation. [Provider’s use limitations](https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem%3A999901/html)

Checks on the exported probe give 17.6 m at Bolivar Roads (94.783333° W, 29.348333° N), 3.1 m in central Galveston Bay (94.935° W, 29.545° N), and 17.7 m offshore (94.605° W, 29.103° N). Downtown Galveston and Pelican Island return no value. An independent evaluation of 4,706 probe cell centers matched interpolation of the stored NOAA samples to within 0.05 m, the expected rounding from decimetre encoding.

## Integrate

Load `dist/atlas-depth-galveston.js` after `atlas-depth.js`. The script exposes `CR_GALVESTON_DEPTH` and adds that record once to `CR_DEPTH.regions`. The record supplies `image`, `dayImage`, `valueImage`, Web Mercator image dimensions and geographic bounds in west/south/east/north order. The probe uses `q = 256 * R + G` and `depth_m = (q - 1) / 10`. Zero alpha or zero `q` means no probe value. Display `datumShort` beside the value. The geoid is the common reference throughout the region.

## Rebuild

Run `python data/atlas_depth_galveston.py` to rebuild the three PNGs and the manifest offline from the included numerical excerpt and `dist/atlas-galveston.js`. Dependencies match the other atlas bathymetry layers. The builder reuses their geographic projection, color scales, hillshade, contour and probe encoding.

Run `python data/atlas_depth_galveston.py --refresh` to retrieve the original numeric subset from NOAA OPeNDAP. The saved constraint is `z[17854:2:20846][13210:2:16454]`. Its original response has SHA-256 `4b84cf7c19f191cdd16cd4ae87ef6739738b2127a322ec73266da7809ec55288`. An existing copy can be passed with `--noaa-dods PATH`.
