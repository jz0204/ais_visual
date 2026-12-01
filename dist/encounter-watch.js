(() => {
  'use strict';
  const M = globalThis.TrafficModel;
  const radians = Math.PI / 180;
  const limits = Object.freeze({
    fresh: 120, history: 210, courseGap: 120, turnDuration: 90, turnStep: 15,
    maxTurnPerMinute: 12, underway: 2, maxSpeed: 65
  });
  const lonDelta = (a, b) => ((b - a + 540) % 360) - 180;
  const wrap = value => ((value + 540) % 360) - 180;
  const goodCourse = course => Number.isFinite(course) && course >= 0 && course < 360;

  function recentTurn(points, index) {
    const last = points[index];
    let seconds = 0, signed = 0, absolute = 0, legs = 0;
    for (let i = index; i > 0; i--) {
      const current = points[i], previous = points[i - 1];
      const dt = current[0] - previous[0];
      if (last[0] - previous[0] > limits.history || dt <= 0 || dt > limits.courseGap) break;
      if (!(previous[3] >= limits.underway && previous[3] <= limits.maxSpeed) || !goodCourse(previous[4])) break;
      if (!M.validLeg(previous, current, limits.courseGap, limits.maxSpeed)) break;
      const change = lonDelta(previous[4], current[4]);
      if (Math.abs(change) * 60 / dt > 30) break;
      seconds += dt;
      signed += change;
      absolute += Math.abs(change);
      legs++;
    }
    if (legs < 2 || seconds < 60 || absolute === 0 || Math.abs(signed) < 0.8 * absolute) return 0;
    const degreesPerMinute = signed * 60 / seconds;
    if (Math.abs(degreesPerMinute) < 1) return 0;
    return M.clamp(degreesPerMinute, -limits.maxTurnPerMinute, limits.maxTurnPerMinute) * radians / 60;
  }

  // Predictors only read reports whose timestamps are at or before the decision.
  function motionAt(vessel, time, offset = 0) {
    const points = vessel.points, localTime = time - offset;
    const index = M.upper(points, localTime) - 1;
    if (index < 0) return null;
    const fix = points[index], age = localTime - fix[0], speed = fix[3];
    if (age > limits.fresh || !Number.isFinite(speed) || speed < 0 || speed > limits.maxSpeed) return null;
    if (!Number.isFinite(fix[1]) || !Number.isFinite(fix[2]) || Math.abs(fix[2]) >= 80) return null;
    if (speed >= 0.5 && !goodCourse(fix[4])) return null;
    if (index > 0 && fix[0] - points[index - 1][0] <= limits.courseGap &&
        !M.validLeg(points[index - 1], fix, limits.courseGap, limits.maxSpeed)) return null;
    return {id: String(vessel.id), name: vessel.name || String(vessel.id), lon: fix[1], lat: fix[2],
      speed: speed < 0.5 ? 0 : speed, course: (fix[4] || 0) * radians, age,
      turn: speed >= limits.underway ? recentTurn(points, index) : 0};
  }

  function position(motion, seconds, rate) {
    const elapsed = motion.age + seconds, velocity = motion.speed / 3600;
    const bend = rate ? Math.min(elapsed, limits.turnDuration) : 0;
    const theta = motion.course + rate * bend;
    let east = velocity * (elapsed - bend) * Math.sin(theta);
    let north = velocity * (elapsed - bend) * Math.cos(theta);
    if (bend > 0) {
      east += velocity * (Math.cos(motion.course) - Math.cos(theta)) / rate;
      north += velocity * (Math.sin(theta) - Math.sin(motion.course)) / rate;
    }
    return [wrap(motion.lon + east / (60 * Math.cos(motion.lat * radians))), motion.lat + north / 60];
  }

  function trajectory(motion, mode, horizon) {
    const rate = mode === 'turn' ? motion.turn : 0;
    const remaining = Math.min(horizon, limits.turnDuration - motion.age);
    const times = [0];
    if (rate && remaining > 0) {
      for (let t = limits.turnStep; t < remaining; t += limits.turnStep) times.push(t);
      if (remaining < horizon) times.push(remaining);
    }
    times.push(horizon);
    const points = times.map(t => position(motion, t, rate));
    let west = 0, east = 0, south = points[0][1], north = south;
    for (const p of points) {
      const dLon = lonDelta(points[0][0], p[0]);
      west = Math.min(west, dLon); east = Math.max(east, dLon);
      south = Math.min(south, p[1]); north = Math.max(north, p[1]);
    }
    return {motion, points, times, turn: rate, south, north,
      centerLon: wrap(points[0][0] + (west + east) / 2), halfWidth: (east - west) / 2};
  }

  function interpolate(a, b, fraction) {
    return [wrap(a[0] + lonDelta(a[0], b[0]) * fraction), a[1] + (b[1] - a[1]) * fraction];
  }

  // Exact closest approach along each synchronous pair of linear segments.
  // Inputs may have different breakpoints, including actual report times for verification.
  function closest(a, b) {
    const latScale = 60 * Math.cos((a.points[0][1] + b.points[0][1]) * radians / 2);
    let i = 0, j = 0, t = 0, pa = a.points[0], pb = b.points[0];
    let rx = lonDelta(pa[0], pb[0]) * latScale, ry = (pb[1] - pa[1]) * 60;
    const initial = Math.hypot(rx, ry);
    let minimum = initial, seconds = 0, pointA = pa, pointB = pb;
    while (i + 1 < a.times.length && j + 1 < b.times.length) {
      const next = Math.min(a.times[i + 1], b.times[j + 1]);
      const endOfA = next === a.times[i + 1], endOfB = next === b.times[j + 1];
      const qa = endOfA ? a.points[i + 1] : interpolate(pa, a.points[i + 1], (next - t) / (a.times[i + 1] - t));
      const qb = endOfB ? b.points[j + 1] : interpolate(pb, b.points[j + 1], (next - t) / (b.times[j + 1] - t));
      const nx = lonDelta(qa[0], qb[0]) * latScale, ny = (qb[1] - qa[1]) * 60;
      const dx = nx - rx, dy = ny - ry, change = dx * dx + dy * dy;
      const u = change ? M.clamp(-(rx * dx + ry * dy) / change, 0, 1) : 0;
      const distance = Math.hypot(rx + dx * u, ry + dy * u);
      if (distance < minimum) {
        minimum = distance; seconds = t + u * (next - t);
        pointA = interpolate(pa, qa, u); pointB = interpolate(pb, qb, u);
      }
      if (endOfA) i++;
      if (endOfB) j++;
      t = next; rx = nx; ry = ny; pa = qa; pb = qb;
    }
    return {distance: minimum, seconds, initial, pointA, pointB};
  }

  function scan(vessels, time, {offset = 0, mode = 'linear', horizon = 600, threshold = 0.25, includeSlow = false, minSpeed = 0} = {}) {
    const paths = [];
    for (const v of vessels) {
      const motion = motionAt(v, time, offset);
      if (motion && motion.speed >= Math.max(minSpeed, includeSlow ? 0 : limits.underway)) paths.push(trajectory(motion, mode, horizon));
    }
    paths.sort((a, b) => a.south - b.south);
    const pairs = [], latMargin = threshold / 60;
    for (let i = 0; i < paths.length; i++) {
      const a = paths[i];
      for (let j = i + 1; j < paths.length; j++) {
        const b = paths[j];
        if (b.south > a.north + latMargin) break;
        if (Math.max(a.motion.speed, b.motion.speed) < limits.underway) continue;
        const maxLat = Math.max(Math.abs(a.south), Math.abs(a.north), Math.abs(b.south), Math.abs(b.north));
        const lonGap = Math.abs(lonDelta(a.centerLon, b.centerLon)) - a.halfWidth - b.halfWidth;
        if (lonGap * 60 * Math.cos(maxLat * radians) > threshold) continue;
        const pass = closest(a, b);
        // Suppress co-moving moorings, passes already occurring and horizon-limited minima.
        if (pass.distance > threshold || pass.seconds < 30 || pass.seconds >= horizon || pass.initial - pass.distance < 0.05) continue;
        const key = [a.motion.id, b.motion.id].sort().join('/');
        pairs.push({...pass, key, a, b});
      }
    }
    pairs.sort((a, b) => a.distance - b.distance || a.seconds - b.seconds || a.key.localeCompare(b.key));
    return {pairs, eligible: paths.length, time, horizon};
  }
  // Retrospective comparison only: require observations bracketing the entire window.
  function observedTrack(points, time, horizon, maxGap = 120) {
    let i = M.upper(points, time) - 1;
    if (i < 0 || i + 1 >= points.length) return null;
    const end = time + horizon, times = [], coordinates = [];
    function at(a, b, t) {
      return interpolate([a[1], a[2]], [b[1], b[2]], (t - a[0]) / (b[0] - a[0]));
    }
    while (i + 1 < points.length) {
      const a = points[i], b = points[++i];
      if (!M.validLeg(a, b, maxGap, limits.maxSpeed)) return null;
      if (!times.length) { times.push(0); coordinates.push(at(a, b, time)); }
      if (b[0] >= end) {
        times.push(horizon); coordinates.push(at(a, b, end));
        return {times, points: coordinates};
      }
      times.push(b[0] - time); coordinates.push([b[1], b[2]]);
    }
    return null;
  }

  const api = {limits, motionAt, trajectory, closest, scan, interpolate, observedTrack};
  globalThis.EncounterWatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
