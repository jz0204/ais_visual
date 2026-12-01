# San Francisco Bay cartography

The offline basemap covers 122.85° W to 121.90° W and 37.35° N to 38.20° N. Its 17 land polygons include the San Francisco peninsula, the Marin Headlands and offshore islands. The display contains 33 selected geographic labels. The coordinates use WGS 84 longitude and latitude.

California's Department of Technology prepared its bay and ocean polygons from NOAA's Continually Updated Shoreline Product and reviewed them against imagery. The publisher identifies the data as a public domain government work. The extract retains the original bay and ocean features intersecting the study region, with a generalization tolerance of 0.00007° (approximately six to eight metres at this latitude). [California cartographic coastal polygons](https://www.arcgis.com/home/item.html?id=f7c7ac7e62c645779c98f46a117cf062)

The California polygon closes the mouth of Oakland Inner Harbor. For the estuary, the generator subtracts areal hydrography from the U.S. Census Bureau's TIGERweb service within a bounded Oakland and Alameda area. The coordinate tolerance for that extract is 0.000035° (approximately three to four metres). The map represents the shoreline in the published datasets. Tides, water depth, bridge clearances, temporary works and navigation restrictions require other sources. [Census areal hydrography](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/1)

City and landmark labels use the first coordinate for the selected feature in the USGS National Map Gazetteer, with its GNIS identifier retained in the application asset. Five wide waterway names from NOAA's Coast Pilot use manually chosen label positions. They are text anchors, with no use as measured feature positions. [USGS Gazetteer](https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer) · [NOAA Coast Pilot 7, chapter 7](https://nauticalcharts.noaa.gov/publications/coast-pilot/files/cp7/CPB7_WEB.pdf)

## Reproduction

From the project root, run `/usr/bin/python3 data/coastline_build.py`. This uses the included compressed extract and needs the GDAL Python bindings with GEOS. The shipped output was generated with GDAL 3.10.3. To re-query the original services, pass `--refresh`. Each stored response has its source URL, original response SHA-256 and decoded JSON body. The original responses are archived in `data/coastline_sources.json.gz` so changes to public services do not prevent reproducing the displayed geometry.

The generator repairs generalized water polygons, clips them to the study area and subtracts the water areas from a regional bounding rectangle. Sub-metre intersection slivers are dropped. It retains polygon holes and serializes the final rings in longitude–latitude order. Within this snapshot the 279 displayed one-minute AIS sample positions across the three cases are outside the land polygons. This consistency check concerns those points and the displayed geometry only.
