// Verify the browser's decoded values against the digest computed from the source rows.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
function verify(archive) {
  const [west, south, east, north] = archive.extent;
  const digest = crypto.createHash('sha256');
  const ids = new Set();
  const reportingSeconds = new Set();
  const counts = Array(24).fill(0);
  let reports = 0;
  let singletons = 0;
  let gaps = 0;
  const fields = ['id', 'name', 'type', 'length', 'width', 'draft', 'callsign'];
  function add(values) {
    digest.update(values.map(n => n === null ? '-' : String(n)).join('|') + '\n');
  }
  function motion(value, factor) {
    return value === null ? null : Math.round(value * factor);
  }
  for (const vessel of archive.vessels) {
    assert(/^\d{9}$/.test(vessel.id) && !ids.has(vessel.id));
    ids.add(vessel.id);
    assert(vessel.points.length > 0);
    if (vessel.points.length === 1) singletons += 1;
    add(fields.map(key => vessel[key]));
    let previousDraftTime = -1;
    for (const [t, draft] of vessel.draftHistory ?? []) {
      assert(Number.isInteger(t) && t >= 0 && t < 86400 && t > previousDraftTime);
      previousDraftTime = t;
      add(['draft', t, draft]);
    }
    let previous = -1;
    for (const [t, lon, lat, sog, cog, heading] of vessel.points) {
      assert(Number.isInteger(t) && t >= 0 && t < 86400 && t > previous);
      assert(lon >= west && lon <= east && lat >= south && lat <= north);
      assert(sog === null || (sog >= 0 && sog < 102.3));
      assert(cog === null || (cog >= 0 && cog < 360));
      assert(heading === null || (Number.isInteger(heading) && heading >= 0 && heading < 360));
      if (previous >= 0 && t - previous > 300) gaps += 1;
      previous = t;
      counts[Math.floor(t / 3600)] += 1;
      add([t, Math.round(lon * 1e5), Math.round(lat * 1e5), motion(sog, 10), motion(cog, 10), heading]);
      reports += 1;
      reportingSeconds.add(t);
    }
  }
  const stats = archive.stats;
  if (archive.opening) {
    const second = (Date.parse(archive.initial) - Date.parse(archive.start)) / 1000;
    for (const id of archive.opening.pair) {
      const vessel = archive.vessels.find(item => item.id === id);
      assert(vessel);
      const i = vessel.points.findIndex(pt => pt[0] > second);
      assert(i > 0);
      const [t, lon, lat, sog, cog] = vessel.points[i - 1];
      assert(second - t < 180 && vessel.points[i][0] - t <= archive.maxInterpolationGapSeconds);
      assert(sog >= 3 && cog !== null);
      assert(Math.abs(archive.opening.center[0] - lon) < 0.15 && Math.abs(archive.opening.center[1] - lat) < 0.1);
    }
  }
  assert.equal(ids.size, stats.vesselCount);
  assert.equal(reports, stats.reportCount);
  assert.equal(stats.sourceRows, reports + stats.duplicateRows + stats.conflictingRows);
  assert.deepEqual(counts, stats.hourlyCounts);
  assert.equal(singletons, stats.singleReportVessels);
  assert.equal(gaps, stats.gapCountOver300);
  const times = [...reportingSeconds].sort((a, b) => a - b);
  const coverageGaps = times.slice(1).flatMap((second, i) =>
    second - times[i] > 300 ? [[times[i], second]] : []);
  assert.deepEqual(coverageGaps, archive.coverageGaps);
  assert.equal(digest.digest('hex'), stats.contentSha256);
  console.log(`${archive.start.slice(0, 10)}: verified every field in ${reports} reports on ${ids.size} vessels.`);
}

const files = ['archive-fleet.js', 'archive-fleet-2023-06-16.js', 'archive-fleet-2023-06-17.js',
  'archive-fleet-galveston-15.js', 'archive-fleet-galveston-16.js', 'archive-fleet-galveston-17.js'];
for (const file of files) {
  require('../dist/' + file);
  verify(globalThis.CR_ARCHIVE);
}
