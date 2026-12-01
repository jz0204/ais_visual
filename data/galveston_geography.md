# Galveston Bay and Houston Ship Channel geography

The offline map covers 95.48°W to 94.24°W and 28.82°N to 29.94°N. It includes the Gulf approach, Bolivar Peninsula, Galveston and Pelican islands, Texas City, Galveston and Trinity bays, and the upper Houston Ship Channel. The bounds extend beyond all three June 2023 fleet extracts. Coordinates are WGS 84 longitude and latitude. [Regional fleet coverage](archive_fleet_galveston.md)

## Land and water

The U.S. Census Bureau's 2023 TIGER/Line county footprints and water polygons supply the shoreline. The builder combines the footprints of Brazoria, Chambers, Fort Bend, Galveston, Harris, Jefferson and Liberty counties, transforms their coordinates from NAD83, then subtracts the union of the mapped water areas. Offshore areas beyond the county footprints remain water. This preserves narrow channels, docks cut into the shore and gaps between barrier islands at the detail available in TIGER/Line. [County and water archives](https://www2.census.gov/geo/tiger/TIGER2023/) · [Water polygon files](https://www2.census.gov/geo/tiger/TIGER2023/AREAWATER/)

The regional overview contains 74 land polygons, simplified with a 0.00068° tolerance (about 65–76 m here). The coastal level contains 314, simplified with a 0.000095° tolerance (about 9–11 m). Small islands below 0.000007 square degrees at overview or 0.00000018 square degrees at coastal scale are omitted. Holes below 0.000015 or 0.0000011 square degrees respectively are also omitted. These are display tolerances. Tidal shorelines, dredging, and port construction can differ from the mapped water edges.

## Chart features and names

- NOAA ENC Direct to GIS harbor layers provide fairway outlines (208), recommended tracks (134), traffic-separation boundaries (136), bridge outlines (141), and selected safe-water and lateral buoy locations (6 and 7). Fairway polygons are drawn using their actual outlines. The `geometryRole` field distinguishes these outlines from charted lines such as the Bolivar Roads alternate inbound range. Depth, channel clearance, and current buoy positions require current nautical products. [NOAA ENC Direct to GIS](https://nauticalcharts.noaa.gov/learn/encdirect/) · [Harbor layer catalog](https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_harbour/MapServer)
- The named Galveston Causeway, Pelican Island Causeway and Fred Hartman Bridge centerlines come from the 2023 Galveston and Harris County TIGER/Line road files. Each crossing label sits at the midpoint of its longest over-water segment. [Census road archives](https://www2.census.gov/geo/tiger/TIGER2023/ROADS/)
- USGS Geographic Names Information System records identify populated places, islands, landforms and water features. Each GNIS label retains its identifier. Named Census water polygons anchor the major bay and Gulf labels using a point inside the largest mapped part of the named water. The Bolivar Roads label uses the center of the precautionary area published in U.S. Coast Pilot 5, chapter 2, at 29°20.9′N, 94°47.0′W. [National Map geographic names](https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer) · [U.S. Coast Pilot 5, chapter 2](https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp5/CPB5_C02_WEB.pdf)

The source works are in the U.S. public domain. The output contains 36 labels and 62 line strings, comprising 41 channel pieces, 12 traffic-separation pieces and 9 bridge pieces. Each line and label carries its source identifier. The Census edition is fixed at 2023. The separately archived NOAA and USGS extracts represent the retrieved service data, which can differ from conditions during the AIS replay. [Source URLs, query parameters and SHA-256 hashes](galveston_geography_manifest.json)

## Rebuild and verification

From the project root, run the following with Python 3.11 or later, GDAL with its Python bindings, and Shapely 2. The delivered build used GDAL 3.10.3 and Shapely 2.1.2.

```sh
python3 data/galveston_geography.py --cache /tmp/galveston-atlas-source
node --check dist/atlas-galveston.js
```

On first use the build downloads ten Census ZIP archives. Following runs reuse the named cache and the frozen NOAA/USGS feature extract and can run offline. The builder checks input hashes against the manifest before writing the map. To create a new feature snapshot from the live services, add `--refresh-features` and select a fresh cache directory. That operation also writes a new manifest. [Build script](galveston_geography.py) · [Archived feature extract](galveston_geography_features.json.gz)

The builder checks polygon validity and 10 land and water locations at both scales, including Pelican Island, Bolivar Roads and the Houston Turning Basin. At coastal scale it also checks that an interior point of each of 30 NOAA fairway features falls in water on the independently derived Census map. The fairway controls cover Texas City, Houston, Galveston, Bayport, Barbour and Freeport channels. The asset exposes `globalThis.CR_GALVESTON` with `bounds`, source records, land chunks at `overview` and `coastal` scales, labels and line strings. Land polygons retain exterior and interior rings. [Generated map](../dist/atlas-galveston.js) · [Validation counts](galveston_geography_manifest.json)
