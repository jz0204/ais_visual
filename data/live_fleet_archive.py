"""Build the Helsinki fleet replay from two verified ranges of the published Finnish AIS ZIP."""

import argparse
import collections
import concurrent.futures
import csv
import hashlib
import io
import json
import math
import re
import urllib.request
import zlib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dist/archive-fleet-helsinki.js"
RECORD = "https://doi.org/10.5281/zenodo.8112336"
ZIP_URL = "https://zenodo.org/api/records/8112336/files/AIS_Dataset.zip/content"
ZIP_SIZE = 43_556_570_046
# Starts of the raw DEFLATE streams for 2021-05/2021-05-04-{location,metadata}.csv,
# read from the ZIP64 central directory and the corresponding local file headers.
RANGES = {
    "location": (26_496_740_368, 5_242_880, "af28c7a93d5b4da022bfbb6ed465c614890fa3517882203b7a3f5753d00a4ee5"),
    "metadata": (25_042_231_774, 1_048_576, "293a901e99a21710d66d8f4922adfd326e4e879a00ea1c9bcb5f5482bd4129a0"),
}
START_SECOND = 1_620_086_400  # 2021-05-04T00:00:00Z
SPAN = 3_600
EXTENT = [23.8, 59.42, 26.0, 60.33]
BUCKET = 20
CIVILIAN = {20, 31, 32, 33, 34, 36, 37, 40, 50, 52, 53, 54, *range(60, 90)}


def read_bytes(kind, local):
    start, size, digest = RANGES[kind]
    if local is None:
        end = start + size - 1
        req = urllib.request.Request(ZIP_URL, headers={"Range": f"bytes={start}-{end}", "Accept-Encoding": "identity"})
        with urllib.request.urlopen(req, timeout=30) as res:
            if res.status != 206 or res.headers.get("Content-Range") != f"bytes {start}-{end}/{ZIP_SIZE}":
                raise ValueError("The archive server did not return the requested range.")
            blob = res.read(size + 1)
    else:
        blob = local.read_bytes()
    if len(blob) != size or hashlib.sha256(blob).hexdigest() != digest:
        raise ValueError(f"The published {kind} prefix does not match the verified SHA-256.")
    decoded = zlib.decompressobj(-15).decompress(blob)
    return decoded[: decoded.rindex(b"\n") + 1].decode("utf-8", errors="replace")


def text_field(field):
    return " ".join(field.replace("@", " ").replace("<", "").replace(">", "").split())


def dimension(a, b, limit):
    try:
        a, b = int(a), int(b)
    except (TypeError, ValueError):
        return None
    return a + b if 0 < a < limit and 0 < b < limit else None


def optional_number(value, stop):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) and 0 <= number < stop else None


def get_metadata(text):
    by_id = {}
    excluded = set()
    drafts = collections.defaultdict(set)
    for row in csv.reader(io.StringIO(text)):
        if len(row) != 14 or not re.fullmatch(r"[2-7]\d{8}", row[2]):
            continue
        try:
            ms, code = int(row[0]), int(row[5])
        except ValueError:
            continue
        if not START_SECOND <= ms / 1000 < START_SECOND + SPAN:
            continue
        vessel = row[2]
        if code not in CIVILIAN:
            excluded.add(vessel)
            continue
        draft = optional_number(row[6], 255)
        draft = draft / 10 if draft and draft > 0 else None
        drafts[vessel].add(draft)
        existing = by_id.get(vessel)
        if existing and existing[0] > ms:
            continue
        by_id[vessel] = (ms, {
            "id": vessel, "name": text_field(row[13]), "type": code, "callsign": text_field(row[3]),
            "length": dimension(row[9], row[10], 511), "width": dimension(row[11], row[12], 63), "draft": draft,
        })
    meta = {v: item for v, (_, item) in by_id.items() if v not in excluded}
    changes = {v for v in meta if len(drafts[v]) > 1}
    for v in changes:
        meta[v]["draft"] = None
    return meta, changes


def extract(meta, data):
    reports = collections.defaultdict(dict)
    conflicts = collections.Counter()
    raw_count = duplicates = 0
    latest = 0
    for row in csv.reader(io.StringIO(data)):
        if len(row) != 12:
            continue
        try:
            ms, lon, lat = int(row[1]), float(row[3]), float(row[4])
        except ValueError:
            continue
        latest = max(latest, ms)
        second = ms // 1000 - START_SECOND
        if not 0 <= second < SPAN or row[2] not in meta or row[7] == "14":
            continue
        if not (EXTENT[0] <= lon <= EXTENT[2] and EXTENT[1] <= lat <= EXTENT[3]):
            continue
        raw_count += 1
        heading = optional_number(row[11], 360)
        point = (second, lon, lat, optional_number(row[5], 102.3), optional_number(row[6], 360),
                 int(heading) if heading is not None and heading.is_integer() else None)
        track = reports[row[2]]
        if ms not in track:
            track[ms] = point
        elif track[ms] == point:
            duplicates += 1
        else:
            track[ms] = None
            conflicts[row[2], ms] += 1
    if latest < (START_SECOND + SPAN) * 1000:
        raise ValueError("The verified location prefix no longer covers the whole hour.")

    vessels = []
    for vessel, track in sorted(reports.items()):
        one_per_bin = {}
        for _, point in sorted(track.items()):
            if point:
                one_per_bin.setdefault(point[0] // BUCKET, point)
        if one_per_bin:
            vessels.append(dict(meta[vessel], points=list(one_per_bin.values())))
    return vessels, raw_count, duplicates, len(conflicts), sum(n + 1 for n in conflicts.values())


def encode(location, metadata):
    meta, changing_drafts = get_metadata(metadata)
    vessels, rows, duplicates, conflicts, conflict_rows = extract(meta, location)
    times = sorted({p[0] for v in vessels for p in v["points"]})
    gaps = sorted(b[0] - a[0] for v in vessels for a, b in zip(v["points"], v["points"][1:]))
    run_count = sum(len(v["points"]) for v in vessels)
    vessel_content = json.dumps(vessels, separators=(",", ":"), ensure_ascii=True).encode()
    stats = {
        "vesselCount": len(vessels), "reportCount": run_count, "sourceRows": rows,
        "duplicateRows": duplicates, "conflictingTimestamps": conflicts, "conflictingRows": conflict_rows,
        "hourlyCounts": [run_count] + [0] * 23, "typeCounts": dict(collections.Counter(v["type"] for v in vessels)),
        "singleReportVessels": sum(len(v["points"]) == 1 for v in vessels),
        "firstSecond": times[0], "lastSecond": times[-1], "medianIntervalSeconds": gaps[len(gaps) // 2],
        "p90IntervalSeconds": gaps[len(gaps) * 9 // 10], "gapCountOver300": sum(gap > 300 for gap in gaps),
        "changingDraftVessels": sum(v["id"] in changing_drafts for v in vessels),
        "contentSha256": hashlib.sha256(vessel_content).hexdigest(),
    }
    payload = {
        "id": "digitraffic-helsinki-20210504", "title": "Helsinki & Gulf of Finland",
        "source": {
            "name": "Bhattacharya et al. / Fintraffic Digitraffic", "url": RECORD, "license": "CC BY 4.0",
            "licenseUrl": "https://creativecommons.org/licenses/by/4.0/", "dictionaryUrl": "https://zenodo.org/records/8112336",
            "rawUrl": ZIP_URL, "publicationUrl": "https://arxiv.org/abs/2609.12938",
            "attribution": "Debayan Bhattacharya, Ikram Ul Haq, Carlos Pichardo Vicencio and Sebastien Lafond. Source of traffic data: Fintraffic / Digitraffic. CC BY 4.0.",
            "changes": "One-hour geographic and civilian-class subset. First valid observation per 20-second UTC bin. Times rounded down to whole seconds.",
        },
        "extent": EXTENT, "start": "2021-05-04T00:00:00Z", "end": "2021-05-04T00:59:59Z",
        "initial": "2021-05-04T00:30:00Z", "maxInterpolationGapSeconds": 120, "maxInterpolationSpeedKnots": 65,
        "coverageGaps": [[a, b] for a, b in zip(times, times[1:]) if b - a > 300], "stats": stats, "vessels": vessels,
    }
    return "// Derived from the Finnish AIS archive. See data/live_fleet.md.\nglobalThis.CR_ARCHIVE = " + json.dumps(payload, ensure_ascii=True, separators=(",", ":"), allow_nan=False) + ";\n", stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--location-prefix", type=Path)
    parser.add_argument("--metadata-prefix", type=Path)
    args = parser.parse_args()
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        pos = pool.submit(read_bytes, "location", args.location_prefix)
        static = pool.submit(read_bytes, "metadata", args.metadata_prefix)
        content, counts = encode(pos.result(), static.result())
    if args.check:
        if OUTPUT.read_bytes() != content.encode():
            raise SystemExit("The Helsinki replay differs from the verified source ranges.")
    else:
        OUTPUT.write_bytes(content.encode())
    print(json.dumps(counts, separators=(",", ":")))


if __name__ == "__main__":
    main()
