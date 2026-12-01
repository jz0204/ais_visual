# San Francisco Bay traffic archive

The archive contains 517,385 timestamped vessel positions from 611 distinct MMSIs in San Francisco Bay and its approaches over 15–17 June 2023 UTC. U.S. Coast Guard shore stations received the AIS messages. NOAA’s Office for Coastal Management released the filtered observations through Marine Cadastre. The recorded positions span longitude −122.86 to −121.74 and latitude 37.39 to 38.17, covering the Golden Gate approaches, South Bay, San Pablo Bay, Carquinez Strait and much of Suisun Bay. [NOAA 2023 processing metadata](https://www.fisheries.noaa.gov/inport/item/70162) · [Annual download index](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/index.html) · [AccessAIS and CC0 1.0 terms](https://coast.noaa.gov/accessais/)

| UTC day | Vessels | Unique positions | Source rows | Duplicate rows removed | Rows omitted at conflicting times | Browser asset |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Thursday, June 15 | 431 | 174,422 | 174,447 | 23 | 2 | `dist/archive-fleet.js` |
| Friday, June 16 | 446 | 167,038 | 167,045 | 7 | 0 | `dist/archive-fleet-2023-06-16.js` |
| Saturday, June 17 | 496 | 175,925 | 175,934 | 9 | 0 | `dist/archive-fleet-2023-06-17.js` |

Each daily archive includes fixes at 00:00:00 and 23:59:59 UTC. That describes coverage across the region. Each vessel has its own arrival time, departure time and gaps. The median interval between successive fixes on the same track is 178 seconds on each day. A bay-wide gap on June 16 extends from the observation at 06:00:04 through the next at 06:36:33 UTC. No eligible vessel reported between those two timestamps. Other periods can contain local gaps and unobserved vessels.

## Which observations are included

The extract retains all reported positions within the bounding box for selected AIS vessel classes. These encompass fishing, towing, dredging, diving, sailing, pleasure craft, high-speed craft, pilot, search and rescue, tug, port work, antipollution, passenger service, cargo and tanker. Some codes have no observations in these three days. Three named research or municipal vessels supplement these classes under AIS type 90. These are Reuben Lasker, Fireboat 3 and Questuary. The extraction script lists the complete codes, three additional MMSIs and three excluded auxiliary/reserve identifiers whose AIS categories are ambiguous. Sources for the research vessels describe their operations. [NOAA fleet](https://www.omao.noaa.gov/marine-operations/ships/reuben-lasker) · [Estuary & Ocean Science Center vessels](https://eoscenter.sfsu.edu/marineops/vessels)

Military and law-enforcement classes, unclassified transmitters and other unspecific type codes fall outside this extract. Coverage reflects voluntary and required AIS participation, terrestrial reception, NOAA’s processing, the study boundary and class choices. The population does not provide a denominator for local fleet or incident rates. The three days were selected for map exploration. Generalization to other seasons or waterways needs independent evaluation.

## Fields and time handling

Loading one of the date-specific JavaScript assets assigns the requested day to `globalThis.CR_ARCHIVE`. Each point has the following shape.

```
[second since UTC midnight, longitude, latitude, SOG in knots, COG in degrees true, true heading in degrees]
```

Coordinates retain the original five decimal places. SOG and COG retain their original tenths, and heading uses integer degrees. The original MMSI, vessel name, AIS type code, call sign, length, width and draft are carried into each record when available. Dimensions use metres. Missing call signs are null and missing vessel names are empty strings. Zero or missing dimensions become null. Source codes 102.3 for SOG, 360 for COG and 511 for heading become null. A vessel may legitimately report zero knots, zero degrees course or zero degrees heading. [NOAA data dictionary](https://coast.noaa.gov/data/marinecadastre/ais/data-dictionary.pdf) · [USCG AIS reporting conventions](https://www.navcen.uscg.gov/ais-class-a-reports)

The vessel’s `draft` is its first reported draft in the daily extract. On June 16, 12 vessels reported changed drafts during the day. Where applicable, `draftHistory` contains `[effectiveSecond, newDraftMetres]` entries. Use the latest entry at or before the selected second. All other static profile fields remained constant within each selected day. Each day contains its own profile.

The supplied point arrays are the actual AIS observations. The payload stores scaled integer coordinates and reversible coordinate/time differences and expands them synchronously into numeric arrays. Ship position at an intermediate display time is a retrospective estimate. Display settings cap an interpolated interval at 300 seconds and 65 knots of implied motion. These analyst-chosen bounds prevent drawing a line across many gaps or abrupt jumps. Display a single report or last-known position with its actual timestamp. Future-looking estimates for research should use only reports available up to the prediction time. The underlying signal comes from the AIS antenna and cannot establish hull clearance, intent or an encounter outcome.

Each record’s `stats` includes per-hour report counts, type totals, gap and duplicate counts and a digest of decoded values. `coverageGaps` lists pairs of consecutive regional observation times more than 300 seconds apart. The two fixes at the edges of a gap remain observed.

## Reproduction

The three `archive_fleet_observations*.csv.gz` files contain all original CSV columns for the selected regional observations before timestamp deduplication. Columns and cell values are preserved. Rows are sorted by MMSI and timestamp and written in UTF-8 with LF line endings. These subsets support offline verification without the full nationwide files.

From the project root with Python 3.11 or later, regenerate and compare each day’s asset, then verify the browser-decoded positions and profile fields against the digest independently calculated from that day’s source rows. The final command uses Node.js 18 or later.

```sh
python data/archive_fleet.py --date 2023-06-15 --check
python data/archive_fleet.py --date 2023-06-16 --check
python data/archive_fleet.py --date 2023-06-17 --check
node data/archive_fleet_validate.cjs
```

Omitting `--check` rebuilds the corresponding asset. Add `--download` to retrieve and hash-check NOAA’s original daily ZIP before reproducing the extract. If a ZIP is already on disk, pass `--archive /path/to/AIS_2023_06_16.zip` with the matching `--date`.

| Original NOAA file | SHA-256 of original download |
| --- | --- |
| [2023-06-15](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_15.zip) | `bb4f228e8935b0d1f6039c0edd01db0c823fb4cc2d7648fa7b4a3be01d85eccb` |
| [2023-06-16](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_16.zip) | `7687650f93718573043419ed330405bddada78dc804618b4425ffdb2997f7ce6` |
| [2023-06-17](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_17.zip) | `0044a8f3925fea2cd11d5e1af2b56dbc34f7ad81a01bc58862bc8c39cb7b864a` |
