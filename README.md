# Crossing Room

Crossing Room is an offline-capable research workbench for paired vessel encounter replay. Open [the lab](dist/index.html) in a modern browser and [the research brief](dist/research.html) for the proposed study, literature and pilot results. The app runs entirely in the browser. Personal runs are saved in browser storage. A JSON export contains the case, model and full numerical results. The encounter library can reopen it.

The three examples are archived civilian encounters from San Francisco Bay on June 15, 2023. The model compares a constant-course, constant-speed reference with a delayed change in course or speed. The traffic assumption can be a decision-time forecast or the recorded future AIS of the selected contacts. These fixed traffic models support conditional analysis. The study protocol in the brief addresses generalization, interactive response and validation with mariners.

## Reproduce

Node 20 or newer is required for the model checks. Python 3.11 or newer can reproduce the encounter data offline. Run the following from the extracted project root.

```sh
python data/prepare_encounters.py --check
node analysis/verify.cjs
node analysis/reproduce.cjs
```

The last command emits the six paired pilot results as CSV. With Matplotlib installed, run `python analysis/plot_pilot.py` to regenerate the Golden Gate figure. See [the data record](data/README.md) for the original archive link and SHA-256 digests, and [cartography](data/coastline.md) for shoreline sources and reconstruction. Browser scripts and the dataset have no network dependencies.

## Import a case

Choose **Import encounter or run** in the encounter library. Download the current case as a template. Each vessel has an ID, label, role and an ordered series of `[minutes_from_start, longitude, latitude]` reports. Exactly one vessel has role `own`. Include the UTC start, decision minute, duration, source and license. Every vessel must span the window and have at least two decision-prefix reports. For a case outside the charted San Francisco region, the lab draws tracks on the coordinate grid. Imports support up to 16,000 reports across a case. Local projection applies to short encounters away from the poles and dateline.

## Read the results

The model estimates initial course and speed with a three-minute one-sided velocity fit anchored at the last available report. It extrapolates that position to the decision time. With fewer than two recent points it uses the last two available prefix reports. The fixed six-second ownship integration grid is independent of subsequent AIS reports. The model uses a local equirectangular projection with 60 nautical miles per degree of latitude.

The common comparison horizon is at most 15 minutes. Distances use closest approach along piecewise-linear relative motion, including contact report times. Positive along-track change indicates more displacement along the original course. Full-vessel dynamics, chart depths, encounter-rule decisions and reactions by other crews are outside this experiment. The shoreline annotation flags intersections with generalized mapped land, and does not establish a navigable route. The full 30-minute original tracks are available in **AIS replay**.
