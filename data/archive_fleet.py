"""Reproduce the June 2023 NOAA civilian traffic archives (Python 3.11+, stdlib)."""
from __future__ import annotations

import argparse
import base64
import collections
import csv
from dataclasses import dataclass
import gzip
import hashlib
import io
import json
from pathlib import Path
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIGESTS = {
    "2023-06-15": "bb4f228e8935b0d1f6039c0edd01db0c823fb4cc2d7648fa7b4a3be01d85eccb",
    "2023-06-16": "7687650f93718573043419ed330405bddada78dc804618b4425ffdb2997f7ce6",
    "2023-06-17": "0044a8f3925fea2cd11d5e1af2b56dbc34f7ad81a01bc58862bc8c39cb7b864a",
}
DEFAULT_DATE = next(iter(DIGESTS))
REGIONS = {
    "sf": ("noaa-sf-bay", "San Francisco Bay", [-122.86, 37.39, -121.74, 38.17]),
    "galveston": ("noaa-galveston", "Galveston Bay & Houston Ship Channel",
                  [-95.33, 28.96, -94.43, 29.79]),
}
GALVESTON_OPENINGS = {
    "2023-06-15": ("20:24:00", [-94.7572, 29.3388], ["366978210", "355700000"]),
    "2023-06-16": ("18:41:00", [-94.7819, 29.3430], ["366961560", "563070500"]),
    "2023-06-17": ("22:48:00", [-94.7801, 29.3454], ["366978210", "636020426"]),
}
SOURCE = {
    "name": "USCG / NOAA Marine Cadastre",
    "url": "https://www.fisheries.noaa.gov/inport/item/70162",
    "license": "CC0 1.0 (NOAA AccessAIS)",
    "licenseUrl": "https://coast.noaa.gov/accessais/",
    "dictionaryUrl": "https://coast.noaa.gov/data/marinecadastre/ais/data-dictionary.pdf",
}
# Include reported civilian classes and three named public-service 'other' records.
SPECIAL_CIVILIAN = {"369970573", "367733650", "338110345"}  # Reuben Lasker, Fireboat 3, Questuary.
EXCLUDED_AUXILIARIES = {"369463000", "303890000", "371995000"}
CIVILIAN_TYPES = {30, 31, 32, 33, 34, 36, 37, 50, 51, 52, 53, 54} | set(range(40, 50)) | set(range(60, 90))
METADATA_KEYS = ("id", "name", "type", "length", "width", "draft", "callsign")
REQUIRED_HEADER = ("MMSI", "BaseDateTime", "LAT", "LON", "SOG", "COG", "Heading", "VesselName", "IMO", "CallSign", "VesselType", "Status", "Length", "Width", "Draft", "Cargo", "TransceiverClass")


@dataclass(frozen=True)
class Dataset:
    date: str
    member: str
    url: str
    sha256: str
    observations: Path
    output: Path
    region: str


def dataset(date: str, region: str = "sf") -> Dataset:
    stem = "AIS_" + date.replace("-", "_")
    suffix = "" if date == DEFAULT_DATE else "-" + date
    if region == "galveston":
        suffix = "-galveston-" + date[-2:]
    elif region != "sf":
        raise ValueError(f"Unknown region {region}")
    return Dataset(date, stem + ".csv",
                   "https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/" + stem + ".zip",
                   DIGESTS[date], ROOT / "data" / f"archive_fleet_observations{suffix}.csv.gz",
                   ROOT / "dist" / f"archive-fleet{suffix}.js", region)


def sha256_file(file: Path) -> str:
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def is_included(row: list[str]) -> bool:
    mmsi = row[0]
    vessel_type = int(row[10] or 0)
    return (len(mmsi) == 9 and mmsi.isdigit() and mmsi not in EXCLUDED_AUXILIARIES
            and (vessel_type in CIVILIAN_TYPES or mmsi in SPECIAL_CIVILIAN))


def extract_archive(day: Dataset, archive: Path) -> None:
    digest = sha256_file(archive)
    if digest != day.sha256:
        raise ValueError(f"Unexpected NOAA ZIP SHA-256 {digest}")
    west, south, east, north = REGIONS[day.region][2]
    lat_prefixes = tuple(f"{degree}.".encode() for degree in range(int(south), int(north) + 1))
    lon_prefixes = tuple(f"{degree}.".encode() for degree in range(int(west), int(east) + 1))
    selected = []
    with zipfile.ZipFile(archive) as zipped, zipped.open(day.member) as stream:
        header = next(csv.reader([stream.readline().decode("utf-8-sig")]))
        if tuple(header) != REQUIRED_HEADER:
            raise ValueError(f"Unexpected NOAA schema {header}")
        for line in stream:
            # NOAA's first four fields are unquoted identifiers, dates and numbers.
            # Cheap prefix filtering avoids CSV decoding millions of out-of-area rows.
            _, _, lat, lon, _ = line.split(b",", 4)
            if not lat.startswith(lat_prefixes) or not lon.startswith(lon_prefixes):
                continue
            if not (south <= float(lat) <= north and west <= float(lon) <= east):
                continue
            row = next(csv.reader([line.decode("utf-8")]))
            if row[1].startswith(day.date + "T") and is_included(row):
                selected.append(row)
    selected.sort(key=lambda row: (row[0], row[1]))
    temp = day.observations.with_suffix(".tmp")
    with temp.open("wb") as file:
        with gzip.GzipFile(filename="", fileobj=file, mode="wb", compresslevel=6, mtime=0) as compressor:
            with io.TextIOWrapper(compressor, encoding="utf-8", newline="") as out:
                writer = csv.writer(out, lineterminator="\n")
                writer.writerow(header)
                writer.writerows(selected)
    temp.replace(day.observations)


def optional_dimension(cell: str) -> int | float | None:
    value = float(cell) if cell else 0
    if value <= 0:
        return None
    return int(value) if value.is_integer() else value


def optional_motion(cell: str, multiplier: int, upper: float) -> int | None:
    value = float(cell) if cell else -1
    if 0 <= value < upper:
        return round(value * multiplier)
    return None


def time_of_day(date_time: str) -> int:
    hh, mm, ss = map(int, date_time.split("T")[1].split(":"))
    return hh * 3600 + mm * 60 + ss


def write_unsigned(buffer: bytearray, value: int) -> None:
    while value >= 128:
        buffer.append((value & 127) | 128)
        value >>= 7
    buffer.append(value)


def signed_delta(value: int) -> int:
    return 2 * value if value >= 0 else -2 * value - 1


def pack_track(track: list[tuple]) -> str:
    data = bytearray()
    last_second, last_lon, last_lat = 0, 0, 0
    for time, lon, lat, sog, cog, heading in track:
        write_unsigned(data, time - last_second)
        write_unsigned(data, signed_delta(lon - last_lon))
        write_unsigned(data, signed_delta(lat - last_lat))
        for value in (sog, cog, heading):
            write_unsigned(data, 0 if value is None else 1 + value)
        last_second, last_lon, last_lat = time, lon, lat
    return base64.b64encode(data).decode("ascii")


RUNTIME = """// Generated from NOAA's archived AIS observations by data/archive_fleet.py.
(function () {
  'use strict';
  const metadata = __METADATA__;
  const vessels = __VESSELS__;
  function unpack(encoded) {
    const bytes = atob(encoded);
    const points = [];
    let index = 0;
    let seconds = 0;
    let longitude = 0;
    let latitude = 0;
    function unsigned() {
      let value = 0;
      let place = 1;
      while (index < bytes.length) {
        const byte = bytes.charCodeAt(index++);
        value += (byte & 127) * place;
        if (byte < 128) return value;
        place *= 128;
      }
      throw new Error('Incomplete AIS record');
    }
    function signed() {
      const number = unsigned();
      return number % 2 ? -(number + 1) / 2 : number / 2;
    }
    function motion(scale) {
      const number = unsigned();
      return number === 0 ? null : (number - 1) / scale;
    }
    while (index < bytes.length) {
      seconds += unsigned();
      longitude += signed();
      latitude += signed();
      points.push([seconds, longitude / 100000, latitude / 100000, motion(10), motion(10), motion(1)]);
    }
    return points;
  }
  for (const vessel of vessels) {
    vessel.points = unpack(vessel.encoded);
    delete vessel.encoded;
  }
  metadata.vessels = vessels;
  globalThis.CR_ARCHIVE = metadata;
}());
"""


def reference_line(values) -> bytes:
    return ("|".join("-" if v is None else str(v) for v in values) + "\n").encode("utf-8")


def build(day: Dataset) -> tuple[str, dict]:
    tracks = {}
    statics = {}
    draft_histories = collections.defaultdict(list)
    source_rows = 0
    duplicates = 0
    conflict_rows = 0
    conflicts = 0
    last_conflict = {}
    with gzip.open(day.observations, "rt", encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        if tuple(reader.fieldnames) != REQUIRED_HEADER:
            raise ValueError("Unexpected subset header")
        for row in reader:
            source_rows += 1
            mmsi = row["MMSI"]
            meta = {
                "id": mmsi, "name": row["VesselName"].strip(), "type": int(row["VesselType"]),
                "length": optional_dimension(row["Length"]), "width": optional_dimension(row["Width"]),
                "draft": optional_dimension(row["Draft"]), "callsign": row["CallSign"].strip() or None,
            }
            second = time_of_day(row["BaseDateTime"])
            initial = statics.setdefault(mmsi, meta)
            if any(initial[key] != meta[key] for key in METADATA_KEYS if key != "draft"):
                raise ValueError(f"Nonconstant vessel identity in fixed source for {mmsi}")
            changes = draft_histories[mmsi]
            previous_draft = changes[-1][1] if changes else initial["draft"]
            if meta["draft"] != previous_draft:
                changes.append([second, meta["draft"]])
            track = tracks.setdefault(mmsi, [])
            point = (
                second, round(float(row["LON"]) * 100000),
                round(float(row["LAT"]) * 100000), optional_motion(row["SOG"], 10, 102.3),
                optional_motion(row["COG"], 10, 360), optional_motion(row["Heading"], 1, 360),
            )
            if last_conflict.get(mmsi) == point[0]:
                conflict_rows += 1
                continue
            if track and track[-1][0] == point[0]:
                if point == track[-1]:
                    duplicates += 1
                else:
                    track.pop()
                    conflicts += 1
                    conflict_rows += 2
                    last_conflict[mmsi] = point[0]
                continue
            if track and point[0] < track[-1][0]:
                raise ValueError("Out-of-order input")
            track.append(point)
    reference = hashlib.sha256()
    packed_vessels = []
    gaps, hours = [], collections.Counter()
    for mmsi in sorted(tracks):
        vessel = statics[mmsi]
        track = tracks[mmsi]
        reference.update(reference_line(vessel[k] for k in METADATA_KEYS))
        if draft_histories[mmsi]:
            vessel["draftHistory"] = draft_histories[mmsi]
            for second, draft in draft_histories[mmsi]:
                reference.update(reference_line(("draft", second, draft)))
        for p in track:
            reference.update(reference_line(p))
            hours[p[0] // 3600] += 1
        gaps.extend(b[0] - a[0] for a, b in zip(track, track[1:]))
        packed_vessels.append({**vessel, "encoded": pack_track(track)})
    gaps.sort()
    counts = collections.Counter(v["type"] for v in statics.values())
    used_points = sum(map(len, tracks.values()))
    reporting_seconds = sorted({point[0] for track in tracks.values() for point in track})
    coverage_gaps = [[left, right] for left, right in zip(reporting_seconds, reporting_seconds[1:])
                     if right - left > 300]
    stats = {
        "vesselCount": len(tracks), "reportCount": used_points, "sourceRows": source_rows,
        "duplicateRows": duplicates, "conflictingTimestamps": conflicts, "conflictingRows": conflict_rows,
        "hourlyCounts": [hours[i] for i in range(24)],
        "typeCounts": dict(sorted(counts.items())), "singleReportVessels": sum(len(t) == 1 for t in tracks.values()),
        "firstSecond": min(t[0][0] for t in tracks.values()), "lastSecond": max(t[-1][0] for t in tracks.values()),
        "medianIntervalSeconds": gaps[len(gaps) // 2], "p90IntervalSeconds": gaps[9 * len(gaps) // 10],
        "gapCountOver300": sum(gap > 300 for gap in gaps),
        "changingDraftVessels": sum(bool(h) for h in draft_histories.values()), "contentSha256": reference.hexdigest(),
    }
    prefix, title, extent = REGIONS[day.region]
    opening = GALVESTON_OPENINGS[day.date] if day.region == "galveston" else None
    initial_time = opening[0] if opening else "21:05:00"
    metadata = {
        "id": prefix + "-" + day.date.replace("-", ""), "title": title,
        "source": {**SOURCE, "rawUrl": day.url, "rawSha256": day.sha256},
        "extent": extent, "start": day.date + "T00:00:00Z", "end": day.date + "T23:59:59Z",
        "initial": day.date + "T" + initial_time + "Z", "maxInterpolationGapSeconds": 300,
        "maxInterpolationSpeedKnots": 65, "coverageGaps": coverage_gaps, "stats": stats,
    }
    if opening:
        metadata["opening"] = {"label": "Bolivar Roads", "center": opening[1], "pair": opening[2]}
    compact = lambda v: json.dumps(v, ensure_ascii=True, separators=(",", ":"))
    js = RUNTIME.replace("__METADATA__", compact(metadata)).replace("__VESSELS__", "[\n    " + ",\n    ".join(map(compact, packed_vessels)) + "\n  ]")
    return js, stats


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", choices=list(DIGESTS), default=DEFAULT_DATE, help="UTC archive date to process.")
    parser.add_argument("--region", choices=list(REGIONS), default="sf", help="Study region to extract.")
    inputs = parser.add_mutually_exclusive_group()
    inputs.add_argument("--archive", type=Path, help="Verify/extract the original NOAA daily ZIP.")
    inputs.add_argument("--download", action="store_true", help="Fetch and validate the nationwide daily ZIP.")
    parser.add_argument("--check", action="store_true", help="Compare regenerated JS against the shipped file.")
    args = parser.parse_args()
    day = dataset(args.date, args.region)
    if args.download:
        with tempfile.TemporaryDirectory() as folder:
            zip_path = Path(folder) / Path(day.member).with_suffix(".zip")
            urllib.request.urlretrieve(day.url, zip_path)
            extract_archive(day, zip_path)
    elif args.archive:
        extract_archive(day, args.archive)
    js, stats = build(day)
    if args.check:
        if day.output.read_text(encoding="utf-8") != js:
            raise SystemExit("Packaged and regenerated AIS assets differ")
    else:
        temp = day.output.with_suffix(".tmp")
        temp.write_text(js, encoding="utf-8")
        temp.replace(day.output)
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
