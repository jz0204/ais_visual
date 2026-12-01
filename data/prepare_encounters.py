"""Rebuild the San Francisco Bay encounter sampler with the Python standard library."""
from __future__ import annotations

import argparse
import bisect
import csv
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OBSERVATIONS = ROOT / "data" / "observations.csv"
OUTPUT = ROOT / "dist" / "encounters.js"
DATE = "2023-06-15"
CSV_NAME = "AIS_2023_06_15.csv"
ARCHIVE_URL = "https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_15.zip"
ARCHIVE_SHA = "bb4f228e8935b0d1f6039c0edd01db0c823fb4cc2d7648fa7b4a3be01d85eccb"
DURATION = 30
DECISION = 10
PREHISTORY = 6
POSTHISTORY = 2
MAX_INTERPOLATION_GAP_SECONDS = 150

# The first vessel is the one for which the app models alternative maneuvers.
CASES = (
    ("alcatraz-crossing", "Alcatraz crossing", "Crossing", "20:55",
     ("368277000", "538006808", "366864850")),
    ("golden-gate-approaches", "Golden Gate approaches", "Opposing courses", "21:58",
     ("366975760", "366864850", "367448870")),
    ("alameda-passage", "Alameda passage", "Passing", "14:12",
     ("367436230", "311000368", "367391830")),
)
LABELS = {
    "368277000": ("pelagic", "Pelagic", "Passenger"),
    "538006808": ("linus-p", "Linus P", "Tanker"),
    "366864850": ("adventure-cat-2", "Adventure Cat 2", "Passenger"),
    "366975760": ("royal-prince", "Royal Prince", "Passenger"),
    "367448870": ("tamalpais", "Tamalpais", "Passenger"),
    "367436230": ("taurus", "Taurus", "Passenger"),
    "311000368": ("csl-spirit", "CSL Spirit", "Cargo"),
    "367391830": ("pisces", "Pisces", "Passenger"),
}
SOURCE = {
    "name": "USCG / NOAA Marine Cadastre",
    "url": "https://www.fisheries.noaa.gov/inport/item/70162",
    "license": "CC0 1.0 (NOAA AccessAIS)",
    "licenseUrl": "https://coast.noaa.gov/accessais/",
    "rawUrl": ARCHIVE_URL,
    "rawSha256": ARCHIVE_SHA,
}


def clock_seconds(clock: str) -> int:
    hour, minute, *second = map(int, clock.split(":"))
    return (hour * 60 + minute) * 60 + (second[0] if second else 0)


def keep_report(second: int, start: int) -> bool:
    return start - PREHISTORY * 60 <= second <= start + (DURATION + POSTHISTORY) * 60


def extract_archive(path: Path) -> None:
    with path.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    if digest != ARCHIVE_SHA:
        raise ValueError(f"Unexpected NOAA ZIP SHA-256: {digest}")
    starts: dict[str, list[int]] = {}
    for _, _, _, start, ships in CASES:
        for ship in ships:
            starts.setdefault(ship, []).append(clock_seconds(start))
    prefixes = tuple(mmsi.encode("ascii") + b"," for mmsi in starts)
    with zipfile.ZipFile(path) as archive, archive.open(CSV_NAME) as stream:
        header = next(csv.reader([stream.readline().decode("utf-8-sig")]))
        rows = []
        for raw in stream:
            if not raw.startswith(prefixes):
                continue
            row = next(csv.reader([raw.decode("utf-8")]))
            day, clock = row[1].split("T")
            if day == DATE and any(keep_report(clock_seconds(clock), s) for s in starts[row[0]]):
                rows.append(row)
    rows.sort(key=lambda row: (row[1], row[0]))
    with OBSERVATIONS.open("w", encoding="utf-8", newline="") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)


def display_positions(series: list[list[float]], ship: str) -> list[list[float]]:
    # Incoming times are integer UTC seconds relative to the display window's start.
    times = [p[0] for p in series]
    output = []
    for minute in range(DURATION + 1):
        second = minute * 60
        right = bisect.bisect_left(times, second)
        if right < len(times) and times[right] == second:
            output.append([minute, *series[right][1:]])
            continue
        if right == 0 or right == len(times):
            raise ValueError(f"Missing time bracket for {ship} at {minute} min")
        left_t, left_lon, left_lat = series[right - 1]
        right_t, right_lon, right_lat = series[right]
        if right_t - left_t > MAX_INTERPOLATION_GAP_SECONDS:
            raise ValueError(f"Source gap for {ship} at {minute} min")
        weight = (second - left_t) / (right_t - left_t)
        output.append([minute, round(left_lon + weight * (right_lon - left_lon), 7),
                       round(left_lat + weight * (right_lat - left_lat), 7)])
    return output


def build() -> str:
    with OBSERVATIONS.open(encoding="utf-8", newline="") as stream:
        source_rows = list(csv.DictReader(stream))
    cases = []
    for case_id, title, kind, start, ships in CASES:
        start_sec = clock_seconds(start)
        vessels = []
        for index, ship in enumerate(ships):
            samples: dict[int, list[float]] = {}
            lengths = set()
            for row in source_rows:
                if row["MMSI"] != ship:
                    continue
                day, clock = row["BaseDateTime"].split("T")
                second = clock_seconds(clock)
                if day != DATE or not keep_report(second, start_sec):
                    continue
                relative_second = second - start_sec
                coords = [float(row["LON"]), float(row["LAT"])]
                if relative_second in samples and samples[relative_second] != coords:
                    raise ValueError(f"Conflicting positions for {ship} at {clock}")
                samples[relative_second] = coords
                if row["Length"]:
                    lengths.add(int(float(row["Length"])))
            ordered = [[s, *samples[s]] for s in sorted(samples)]
            key, label, category = LABELS[ship]
            reports = [[round(s / 60, 8), lon, lat] for s, lon, lat in ordered]
            positions = display_positions(ordered, label)
            vessels.append({
                "id": key, "label": label, "role": "own" if index == 0 else "contact",
                "type": category, "lengthM": lengths.pop() if len(lengths) == 1 else None,
                "points": positions, "reports": reports,
            })
        cases.append({
            "id": case_id, "title": title, "region": "San Francisco Bay",
            "kind": kind, "start": f"{DATE}T{start}:00Z", "duration": DURATION,
            "decision": DECISION, "source": SOURCE, "vessels": vessels,
        })
    return ("// Generated from archived USCG AIS records. See data/prepare_encounters.py.\n"
            + "globalThis.AIS_CASES = " + json.dumps(cases, separators=(",", ":")) + ";\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--archive", type=Path, help="Verify and extract the original NOAA daily ZIP.")
    group.add_argument("--download", action="store_true", help="Download and verify the 329 MB archive.")
    parser.add_argument("--check", action="store_true", help="Compare the regenerated JS to the packaged JS.")
    args = parser.parse_args()
    if args.archive:
        extract_archive(args.archive)
    if args.download:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "source.zip"
            urllib.request.urlretrieve(ARCHIVE_URL, path)
            extract_archive(path)
    result = build()
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != result:
            sys.exit("Packaged data differs from regenerated data")
    else:
        OUTPUT.parent.mkdir(exist_ok=True)
        OUTPUT.write_text(result, encoding="utf-8")
    print(f"{len(CASES)} replay windows, {len(LABELS)} unique vessels")


if __name__ == "__main__":
    main()
