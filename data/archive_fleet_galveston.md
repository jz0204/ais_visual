# Galveston Bay and Houston Ship Channel AIS archive

The three UTC days contain **1,199,344 observed positions from 889 distinct vessel identifiers**. The study box runs from 95.33°W to 94.43°W and from 28.96°N to 29.79°N. It covers the Gulf approach to Bolivar Roads, the Galveston–Port Bolivar ferry crossing, Texas City, Galveston Bay and the Houston Ship Channel through its upper reaches. The outer limits of the points actually observed were 95.32460°W, 28.96002°N, 94.43000°W and 29.79000°N. The Texas Department of Transportation describes the ferry and its connection between Galveston Island and the Bolivar Peninsula. [TxDOT ferry information](https://www.txdot.gov/discover/ferry-boat-schedules/galveston-port-bolivar-ferry.html)

U.S. Coast Guard shore stations received the AIS messages. NOAA’s Office for Coastal Management processed and distributed the observations through Marine Cadastre. AccessAIS publishes its content under CC0 1.0. The 2023 metadata describes its terrestrial coverage and its approximately one-minute sampling procedure. The median interval actually observed between successive reports from the same vessel was 70 seconds on each day. [NOAA processing and datum](https://www.fisheries.noaa.gov/inport/item/70162) · [AccessAIS and license](https://coast.noaa.gov/accessais/) · [AIS data dictionary](https://coast.noaa.gov/data/marinecadastre/ais/data-dictionary.pdf)

| June 2023, UTC | Distinct vessels | Source rows | Unique fixes | Gaps over 5 min across the whole study area | Ships reporting a change of draft |
| --- | ---: | ---: | ---: | ---: | ---: |
| Thursday 15 | 701 | 388,235 | 388,222 | 5 | 8 |
| Friday 16 | 725 | 386,853 | 386,839 | 8 | 44 |
| Saturday 17 | 741 | 424,289 | 424,283 | 0 | 6 |

The first and last fixes each day occur at 00:00:00 and 23:59:59 UTC. Vessels have their own arrival, departure and reception gaps within that period. The longest full-area gap on June 15 lies between observations at 09:57:34 and 10:55:40 UTC. On June 16 the longest lies between 04:38:49 and 05:32:44 UTC. The exact bounding observations of every full-area interval longer than five minutes are available in `coverageGaps`. An empty stretch of the archive cannot establish an empty waterway.

## Included tracks and reported values

The extraction reads the nationwide files, applies the study box and selects reported civilian AIS types including fishing, towing, dredging, diving, sailing, pleasure craft, high-speed craft, pilot, rescue, tug, port, antipollution, passenger, cargo and tanker. Some types have no qualifying reports on these dates. Unknown, unspecified and military or law-enforcement categories fall outside the extract. Repeated identifiers on different days count once in the 889-vessel total. Coverage depends on carriage, transmission, receivers and geographic selection.

The extract preserves source coordinates to five decimal places and timestamps to the second. Missing SOG, COG and heading use null after decoding NOAA’s unavailability values. Actual zero motion and zero-degree direction remain valid observations. Length, width and draft are expressed in metres. The initial draft and optional `draftHistory` entries preserve mid-day changes at the original report timestamps. The three files remove 31 repeated same-time rows and withhold both records at one conflicting same-time fix. The raw regional CSVs preserve these rows for inspection.

The browser opens a day from its own `dist/archive-fleet-galveston-DD.js` asset. The file synchronously populates `globalThis.CR_ARCHIVE`. Each vessel’s `points` records contain seconds since UTC midnight, longitude, latitude, speed over ground in knots, course over ground in degrees true, and true heading in degrees. The JS encoding is lossless at the precision of these source fields. The browser computes intermediate display positions separately using the declared gap and speed limits. As on the San Francisco data, the map has limits of 300 seconds per interpolated leg and 65 knots of implied movement. Measurement points refer to the AIS antenna.

## Starting views

The starting views were chosen to show passenger and commercial traffic near the ferry route. The two listed ships were underway with recent speed/course reports and bracketing positions at the opening times. These trajectories are recorded observations. Selecting a pair here makes no claim about incident history, right of way or the need for an avoidance maneuver.

| Date | Opening UTC | Passenger vessel | Commercial vessel | Opening center, longitude and latitude |
| --- | --- | --- | --- | --- |
| June 15 | 20:24 | DEWITT C GREER · 366978210 | GINGA CHEETAH · 355700000 | −94.7572, 29.3388 |
| June 16 | 18:41 | CAVALIER · 366961560 | BOW PERFORMER · 563070500 | −94.7819, 29.3430 |
| June 17 | 22:48 | DEWITT C GREER · 366978210 | STOLT MERCURY · 636020426 | −94.7801, 29.3454 |

Each file includes its exact ISO instant in `initial`. Its `opening` object contains the locality label, the map center and the two nominated MMSIs. Additional ships in the study box remain available for independent exploration.

## Reproduction

The three `data/archive_fleet_observations-galveston-DD.csv.gz` files retain every original column in every selected source row. Rows are sorted by MMSI and time. To rebuild a date offline with Python 3.11+, run the generator without `--check`. To verify all three against the checked-in outputs and test the actual browser decoder with Node.js 18+, run the following commands from the project root.

```sh
python data/archive_fleet.py --region galveston --date 2023-06-15 --check
python data/archive_fleet.py --region galveston --date 2023-06-16 --check
python data/archive_fleet.py --region galveston --date 2023-06-17 --check
node data/archive_fleet_validate.cjs
```

Adding `--download` retrieves the nationwide source, checks its SHA-256, and regenerates the regional CSV. With a local copy, add `--archive /path/to/AIS_2023_06_15.zip` with the matching date. The dates and files are fixed to reproducible snapshots.

| NOAA source | Original nationwide ZIP SHA-256 |
| --- | --- |
| [June 15](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_15.zip) | `bb4f228e8935b0d1f6039c0edd01db0c823fb4cc2d7648fa7b4a3be01d85eccb` |
| [June 16](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_16.zip) | `7687650f93718573043419ed330405bddada78dc804618b4425ffdb2997f7ce6` |
| [June 17](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_17.zip) | `0044a8f3925fea2cd11d5e1af2b56dbc34f7ad81a01bc58862bc8c39cb7b864a` |
