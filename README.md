# Crossing Room

Open [Traffic atlas](dist/index.html) for a full-screen map of maritime traffic. The chart supports pan, zoom, ship search, vessel information, trailed tracks, local CSV replay and model depths. The [collision encounter lab](dist/encounter.html) and [research brief](dist/research.html) are available from the workspace menu.

## Traffic coverage

| View | Coverage | Time |
| --- | --- | --- |
| San Francisco Bay archive | 611 distinct vessels and 517,385 usable positions across three days | June 15–17, 2023 UTC |
| [Galveston Harbor archive](dist/index.html?archive=galveston) | 889 distinct vessels and 1,199,344 positions from the Houston Ship Channel to the Gulf of Mexico | June 15–17, 2023 UTC |
| Helsinki approaches archive | 141 vessels and 10,932 retained positions, first observation per 20-second bin | May 4, 2021, 00:00–00:59 UTC |
| Live AIS | Selected civilian classes received by Fintraffic / Digitraffic around the northern Baltic | Latest feed update, refreshed once a minute while the live view is open |

Choose a recording region under the map title or a regional date in the timeline. Galveston opens at Bolivar Roads. The chart also covers Texas City, upper Houston Ship Channel and the offshore approaches.

The opening archive plays at 30× unless reduced motion is enabled or playback was paused in this browser session. Pause or change speed in the timeline, or drag to inspect a UTC time. The sun and moon control switches between daylight and night charts and remembers the choice in this browser. The two charts share the same measured depth masks and translucent land relief. Recent portions of a track carry more color as older observations fade. The histogram is report volume over the full selected period. Changing the date updates both its vessels and density overlay. Switching between Live AIS and Historical restores the previous view. Open a regional NOAA-format AIS CSV of up to 32 MB from the menu to replay local data. The file stays on the device. Time fields accept ISO dates, Unix seconds or Unix milliseconds. ISO timestamps without an offset are read as UTC.

Select a vessel to inspect its last observed speed and course, the time of its last AIS report, coordinates, true heading, dimensions and reported draught where available. Historical interpolation uses a maximum report gap of five minutes in San Francisco Bay and Galveston Bay and two minutes in the Helsinki sample. Implausible legs are omitted. A last-known marker remains for up to three minutes when interpolation is unavailable. The live view uses the most recent reported positions within 30 minutes of the published update, indicates a delayed or interrupted feed, and retains a rolling hour of observations received during the browser session. A short ring marks a newly received fix from the past two minutes. Repeated timestamps and session replay do not trigger the effect. Historical icons turn between valid pairs of headings or courses across the shortest angular distance. The vessel inspector preserves the reported values.

Open [Galveston Encounter watch](dist/index.html?archive=galveston&watch=1) or select **Encounter watch** beneath the map title. Diamonds mark the closest projected passes in view. Select a pair to pause the replay and see its two forecast tracks, predicted separation and UTC of closest approach. Choose the straight or continuing-turn model and adjust the distance and time window. **Compare later AIS tracks** draws the reconstructed result in teal when both vessels have continuous archive coverage. The same watch scans the live Finnish receiver using fresh reports.

The [encounter methods and results](dist/encounter-methods.html#validation) compare both models on 6,965 pair-windows from Galveston and San Francisco on June 17, 2023. The forward-only predictors use reports up to 120 seconds old. Scoring uses later AIS positions with a maximum bracketing gap of 120 seconds. The sampled outcome is minimum distance between reported AIS positions. Hull clearance, collision probability and decisions about right of way require other evidence.

Turn on **Estimate closest pass** in a vessel's information panel to draw projected tracks and the estimated passing distance. This uses local relative ground velocity, a 30-minute horizon, reports up to three minutes old and contacts within 20 nautical miles. The full encounter lab compares changes in maneuver timing against recorded and projected traffic.

The included shorelines, streets, seafloor relief, place names, and historic traffic load from local assets. The optional street basemap and live AIS use the network. In the downloaded project, open `dist/index.html` or serve `dist` with a local static server for browser features that require a web origin, including depth-raster sampling. Source credits and vertical datums are available from the map footer.

## Data and verification

See [Galveston AIS](data/archive_fleet_galveston.md), [Galveston bathymetry](data/atlas_depth_galveston.md), [Galveston channels and shorelines](data/galveston_geography.md), [San Francisco AIS](data/archive_fleet.md), [Fintraffic live and archived AIS](data/live_fleet.md), [shorelines and streets](data/atlas_geography.md) and [bathymetry](data/atlas_depth_sources.md) for sources, transformations and reproduction instructions. The original data publishers retain their respective attributions.

```sh
node analysis/atlas-verify.cjs
node analysis/watch-verify.cjs
node analysis/watch-backtest.cjs
node data/archive_fleet_validate.cjs
node data/live_fleet_check.cjs
```

## Reproduce an encounter experiment

Node 20 or newer is required for the model checks. Python 3.11 or newer can reproduce the encounter data offline. Run the following from the extracted project root.

```sh
python data/prepare_encounters.py --check
node analysis/verify.cjs
node analysis/reproduce.cjs
```

The last command emits the six paired pilot results as CSV. With Matplotlib installed, run `python analysis/plot_pilot.py` to regenerate the Golden Gate figure. See [the data record](data/README.md) for the original archive link and SHA-256 digests, and [cartography](data/coastline.md) for shoreline sources and reconstruction. The encounter lab and its bundled cases also work offline.

## Import a case

Choose **Import encounter or run** in the encounter library. Download the current case as a template. Each vessel has an ID, label, role and an ordered series of `[minutes_from_start, longitude, latitude]` reports. Exactly one vessel has role `own`. Include the UTC start, decision minute, duration, source and license. Every vessel must span the window and have at least two decision-prefix reports. For a case outside the charted San Francisco region, the lab draws tracks on the coordinate grid. Imports support up to 16,000 reports across a case. Local projection applies to short encounters away from the poles and dateline.

## Read the results

The model estimates initial course and speed with a three-minute one-sided velocity fit anchored at the last available report. It extrapolates that position to the decision time. With fewer than two recent points it uses the last two available prefix reports. The fixed six-second ownship integration grid is independent of subsequent AIS reports. The model uses a local equirectangular projection with 60 nautical miles per degree of latitude.

The common comparison horizon is at most 15 minutes. Distances use closest approach along piecewise-linear relative motion, including contact report times. Positive along-track change indicates more displacement along the original course. Full-vessel dynamics, chart depths, encounter-rule decisions and reactions by other crews are outside this experiment. The shoreline annotation flags intersections with generalized mapped land, and does not establish a navigable route. The full 30-minute original tracks are available in **AIS replay**.
