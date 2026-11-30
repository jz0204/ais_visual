# San Francisco Bay encounter data

The three 30-minute replays in Crossing Room come from U.S. Coast Guard Nationwide Automatic Identification System broadcasts archived by NOAA’s Office for Coastal Management on 15 June 2023. Coordinates are WGS84 longitude and latitude in decimal degrees. All times are UTC. NOAA exports an approximately one-minute sample of the reports it received. Its AccessAIS service dedicates its content to the public domain under CC0 1.0, and the 2023 metadata gives coastal and ocean planning as the intended use. [2023 data and processing metadata](https://www.fisheries.noaa.gov/inport/item/70162) · [NOAA AccessAIS and license](https://coast.noaa.gov/accessais/) · [Original daily ZIP, 329 MB](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_15.zip)

| Window | Replay time | Selected ship | Two other vessels | Reports within 30 min | Longest interval spanning a displayed sample |
| --- | --- | --- | --- | ---: | ---: |
| Alcatraz crossing | 20:55–21:25 | Pelagic | Linus P, Adventure Cat 2 | 75 | 92 s |
| Golden Gate approaches | 21:58–22:28 | Royal Prince | Adventure Cat 2, Tamalpais | 75 | 93 s |
| Alameda passage | 14:12–14:42 | Taurus | CSL Spirit, Pisces | 82 | 101 s |

The names and vessel categories come from the archived reports. “Crossing”, “opposing courses” and “passing” describe the selected track geometries. The samples contain no incident label or determination of who had a duty to maneuver. The records cannot establish intent, a causal safety benefit or what other ships would have done in response to another course. NOAA’s attached length field is missing for Linus P. The corresponding value in the browser data is null.

## Selection

We screened the public daily archive for overlapping, moving passenger, cargo, tanker or towing tracks in and around San Francisco Bay. We looked for close approaches with continuous reports, then selected three examples with different relative courses and a third moving vessel near the encounter. The examples were deliberately selected to illustrate comparisons. This single-day collection is unsuitable for estimating the frequency of conflicts. The display includes the three selected ships in each case. Other local traffic and non-broadcasting craft may also have been present.

The default decision time is ten minutes after the start of each replay. The input retains up to six additional minutes of preceding reports for one-sided velocity estimates and up to two minutes of following reports to interpolate the final display sample. Original identifier mappings, window limits and the exact source URL are fixed in the preparation script.

## Source and interpolation

`observations.csv` preserves 291 source rows, including the retained surrounding minutes, in timestamp and transmitter order. Original header fields and field values are preserved. The reduced CSV uses UTF-8 with LF line endings. Each vessel’s `reports` in the browser file contains the actual source positions and times. Its `points` array contains 31 regularly spaced display positions estimated by linear interpolation between the neighboring reports. The extraction rejects interpolation across intervals over 150 seconds. The maximum interval in these nine tracks was 101 seconds.

Forward-looking estimates should use only reports received through their decision time. Interpolated replay positions can depend on the following report and are suitable for retrospective scoring. Report coordinates represent the AIS antenna position, so differences between them are reference-point separation and cannot establish hull clearance.

## Reproduction

Run the commands from the project root with Python 3.11 or later. The default command regenerates the browser data offline from the included observations.

```sh
python data/prepare_encounters.py
python data/prepare_encounters.py --check
```

The archive-backed check independently recreates the reduced observations from the downloaded daily original, then checks that the JavaScript matches byte for byte.

```sh
python data/prepare_encounters.py --download --check
```

If the original ZIP is already on disk, use `python data/prepare_encounters.py --archive /path/to/AIS_2023_06_15.zip --check`. The script validates the archive digest before extraction.

| File | SHA-256 |
| --- | --- |
| NOAA AIS_2023_06_15.zip | `bb4f228e8935b0d1f6039c0edd01db0c823fb4cc2d7648fa7b4a3be01d85eccb` |
| observations.csv | `64ae8d51badb60adfb185fb4b26cd0dbc087ca85085a8adba2625b58a6d96e22` |
