(() => {
  'use strict';
  const W = globalThis.EncounterWatch;
  const $ = id => document.getElementById(id);
  const utc = stamp => new Date(stamp * 1000).toISOString().slice(11, 19);
  function waitTime(seconds) {
    const rounded = Math.round(seconds);
    return Math.floor(rounded / 60) + 'm ' + String(rounded % 60).padStart(2, '0') + 's';
  }
  const midpoint = pair => W.interpolate(pair.pointA, pair.pointB, 0.5);
  const distance = value => value < 0.005 ? '<0.01 nm' : value.toFixed(2) + ' nm';

  class FleetWatchPanel {
    constructor(chart, actions) {
      this.chart = chart; this.actions = actions; this.active = false;
      this.result = null; this.context = null; this.pin = null; this.current = null;
      $('watchBtn').onclick = () => this.open();
      $('watchOff').onclick = () => this.disable();
      for (const id of ['watchModel', 'watchRange', 'watchHorizon', 'watchSlow']) {
        $(id).onchange = () => { this.result = null; actions.update(); };
      }
      $('watchObserved').onchange = () => {
        actions.pause();
        if (this.current) this.pin = this.current.key;
        this.refreshView();
      };
    }
    open(showPanel = true) {
      this.active = true;
      $('watchBtn').dataset.active = 'true';
      $('watchCount').hidden = false;
      if (showPanel) {
        this.actions.pause(); this.actions.clearVessel(); this.actions.openPanel();
      }
      this.actions.update();
    }
    disable() {
      this.active = false; this.result = null; this.context = null; this.pin = null; this.current = null;
      this.chart.watch = null;
      $('watchBtn').dataset.active = 'false'; $('watchCount').hidden = true;
      $('watchObserved').checked = false; this.actions.closePanel(); this.chart.invalidate(false);
    }
    update(context, exact) {
      if (!this.active) return;
      const changed = context.source !== this.context?.source;
      if (changed) {
        this.pin = null; this.result = null; $('watchObserved').checked = false;
      }
      this.context = context;
      const filter = [...context.types].sort().join(',') + '/' + context.movingOnly;
      if (this.result && this.filter === filter && context.time >= this.result.time && context.time - this.result.time < 8 &&
          (!exact || context.time === this.result.time)) return;
      this.filter = filter;
      const vessels = [];
      for (const v of context.byId.values()) if (context.types.has(v.group || TrafficModel.category(v.type))) vessels.push(v);
      this.result = W.scan(vessels, context.time, {offset: context.offset, mode: $('watchModel').value,
        horizon: Number($('watchHorizon').value), threshold: Number($('watchRange').value),
        includeSlow: $('watchSlow').checked, minSpeed: context.movingOnly ? 1 : 0});
      this.refreshView();
    }
    choose(key, center = true) {
      if (!this.active || !this.result) return;
      const pair = this.result.pairs.find(p => p.key === key) || (this.current?.key === key && this.current);
      if (!pair) return;
      this.actions.pause(); this.actions.clearVessel();
      if ($('watchPanel').hidden) this.actions.openPanel();
      this.pin = key;
      this.refreshView();
      if (center) this.fit(pair);
    }
    fit(pair) {
      const latlngs = [...pair.a.points.slice(0, 1), ...pair.b.points.slice(0, 1), pair.pointA, pair.pointB];
      const anchor = latlngs[0][0];
      const points = latlngs.map(([lon,lat]) => [lat, anchor + ((lon - anchor + 540) % 360) - 180]);
      const {x: width, y: height} = this.chart.map.getSize();
      const side = width > 800 ? 335 : 20;
      const below = width <= 600 ? Math.min(height * 0.48, $('watchPanel').offsetHeight + 108) : 74;
      this.chart.map.fitBounds(L.latLngBounds(points), {paddingTopLeft: [35, 65],
        paddingBottomRight: [side, below], maxZoom: 15.5, animate: false});
    }
    pinnedPair() {
      if (!this.pin) return null;
      const listed = this.result.pairs.find(p => p.key === this.pin);
      if (listed) return listed;
      const paths = [];
      for (const id of this.pin.split('/')) {
        const v = this.context.byId.get(id);
        if (!v || !this.context.types.has(v.group || TrafficModel.category(v.type))) return null;
        const m = W.motionAt(v, this.result.time, this.context.offset);
        if (!m || (this.context.movingOnly && m.speed < 1) || (!$('watchSlow').checked && m.speed < W.limits.underway)) return null;
        paths.push(W.trajectory(m, $('watchModel').value, this.result.horizon));
      }
      return {...W.closest(paths[0], paths[1]), key: this.pin, a: paths[0], b: paths[1], outside: true};
    }
    refreshView() {
      if (!this.active || !this.result) return;
      const r = this.result, bounds = this.chart.map.getBounds();
      const visible = r.pairs.filter(p => {
        const [lon, lat] = midpoint(p);
        return bounds.contains([lat, lon]) || bounds.contains([lat, lon - 360]) || bounds.contains([lat, lon + 360]);
      });
      const pinned = this.pinnedPair();
      if (!pinned && this.pin) { this.pin = null; $('watchObserved').checked = false; }
      const current = pinned || visible[0] || null;
      this.current = current;
      $('watchCount').textContent = String(visible.length);
      $('watchScanTime').textContent = r.time ? utc(r.time) + ' UTC' : 'Waiting for AIS';
      const count = visible.length > 12 ? 'Showing 12 of ' + visible.length : String(visible.length);
      $('watchSummary').textContent = visible.length ? count + (visible.length === 1 ? ' approaching pair' : ' approaching pairs') +
        ' · ' + r.eligible + ' eligible vessels across the fleet' :
        'No approaching pairs meet these settings in this view. ' + r.eligible + ' eligible vessels across the fleet.';
      this.rows(visible.slice(0, 12), current?.key);
      const observed = this.detail(current);
      this.chart.watch = {pairs: visible.slice(0, 12), current, observed};
      this.chart.invalidate(false);
    }
    rows(pairs, key) {
      const list = $('watchList'), previous = new Map([...list.children].map(el => [el.dataset.key, el]));
      for (const [i, p] of pairs.entries()) {
        let button = previous.get(p.key); previous.delete(p.key);
        if (!button) {
          button = document.createElement('button'); button.className = 'watch-row'; button.dataset.key = p.key;
          button.append(document.createElement('span'), document.createElement('strong'));
          button.addEventListener('click', () => this.choose(button.dataset.key));
        }
        button.firstElementChild.textContent = p.a.motion.name + ' / ' + p.b.motion.name;
        button.lastElementChild.textContent = distance(p.distance);
        button.setAttribute('aria-pressed', String(p.key === key));
        button.title = 'Closest in ' + waitTime(p.seconds) + ' · select pair on map';
        if (list.children[i] !== button) list.insertBefore(button, list.children[i] || null);
      }
      for (const el of previous.values()) el.remove();
    }
    detail(pair) {
      $('watchSelected').hidden = !pair;
      $('watchObservedResult').hidden = true;
      $('watchObservedField').hidden = !this.context.archive;
      if (!pair) return null;
      const ctx = this.context, r = this.result;
      $('watchPair').textContent = pair.a.motion.name + ' / ' + pair.b.motion.name;
      const other = $('watchModel').value === 'turn' ? 'linear' : 'turn';
      const otherPass = W.closest(W.trajectory(pair.a.motion, other, r.horizon), W.trajectory(pair.b.motion, other, r.horizon));
      const alternate = (other === 'turn' ? 'Continuing turn' : 'Straight course') + ' gives ' + distance(otherPass.distance) + '.';
      $('watchDetail').textContent = distance(pair.distance) + ' in ' + waitTime(pair.seconds) + ' · ' +
        utc(r.time + pair.seconds) + ' UTC. ' + alternate + (pair.outside ? ' Pinned pair is outside the current watch criteria.' : '');
      if (!ctx.archive || !$('watchObserved').checked) return null;
      const tracks = [pair.a, pair.b].map(f => W.observedTrack(ctx.byId.get(f.motion.id).points, r.time - ctx.offset, r.horizon));
      const out = $('watchObservedResult'); out.hidden = false;
      if (tracks.some(t => !t)) {
        out.textContent = 'The archive does not cover both tracks throughout this window.'; return null;
      }
      const measured = W.closest(...tracks);
      out.textContent = 'Recorded AIS · ' + distance(measured.distance) + ' at ' + utc(r.time + measured.seconds) + ' UTC. Teal dotted tracks show the later reports.';
      return {...measured, a: tracks[0], b: tracks[1]};
    }
  }
  globalThis.FleetWatchPanel = FleetWatchPanel;
})();
