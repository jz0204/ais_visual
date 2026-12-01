/* Latest civilian AIS reports published by Fintraffic. No authentication or map tiles required. */
(() => {
  'use strict';

  const base = 'https://meri.digitraffic.fi/api/ais/v1/';
  const MIN_REFRESH_MS = 60_000;
  const META_REFRESH_MS = 10 * MIN_REFRESH_MS;
  const MAX_META_AGE_MS = 6 * 60 * MIN_REFRESH_MS;
  const source = Object.freeze({
    name: 'Fintraffic / Digitraffic',
    url: 'https://www.digitraffic.fi/en/marine-traffic/',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    termsUrl: 'https://www.fintraffic.fi/en/digitalservices/data-services/terms-of-use',
    attribution: 'Source of traffic data: Fintraffic / Digitraffic, CC BY 4.0.',
    changes: 'Selected civilian vessel classes. AIS reports joined with metadata and units normalized.',
    locationUrl: base + 'locations',
    metadataUrl: base + 'vessels',
    schemaUrl: 'https://meri.digitraffic.fi/swagger/openapi.json',
    archiveUrl: 'https://doi.org/10.5281/zenodo.8112336'
  });

  const civilianClasses = new Map([
    [20, 'Wing in ground'], [31, 'Towing'], [32, 'Towing'],
    [33, 'Dredging or underwater operations'], [34, 'Diving operations'],
    [36, 'Sailing'], [37, 'Pleasure craft'], [40, 'High-speed craft'],
    [50, 'Pilot vessel'], [52, 'Tug'], [53, 'Port tender'],
    [54, 'Pollution control']
  ]);
  let cachedMetadata = null;

  function typeName(type) {
    if (!Number.isInteger(type)) return '';
    if (type >= 60 && type <= 69) return 'Passenger';
    if (type >= 70 && type <= 79) return 'Cargo';
    if (type >= 80 && type <= 89) return 'Tanker';
    return civilianClasses.get(type) || '';
  }

  function shipId(raw) {
    const id = String(raw ?? '');
    // Standard ship-station MMSIs. Coast stations, aids, aircraft and distress devices use other patterns.
    return /^[2-7]\d{8}$/.test(id) ? id : '';
  }

  function textField(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/[@\x00-\x1f\x7f]+/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  }

  function validNumber(value, min, exclusiveMax) {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value < exclusiveMax
      ? value : null;
  }

  function seconds(ms) {
    return Number.isFinite(ms) && ms >= 100_000_000_000 ? Math.floor(ms / 1000) : null;
  }

  function dimension(a, b, limit) {
    // The maximum encoded value means “at least”; zero means an unavailable dimension.
    if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0 || a >= limit || b >= limit) return null;
    return a + b;
  }

  async function readJson(url, signal) {
    const response = await fetch(url, {
      signal, mode: 'cors', credentials: 'omit',
      headers: {'Accept': 'application/json', 'Digitraffic-User': 'CrossingRoom/1.0'}
    });
    if (!response.ok) {
      const error = new Error('Fintraffic returned HTTP ' + response.status + '.');
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function readMetadata(signal) {
    const now = Date.now();
    if (cachedMetadata && now - cachedMetadata.received < META_REFRESH_MS) {
      return {rows: cachedMetadata.rows, status: 'cached', warning: null};
    }
    try {
      const body = await readJson(source.metadataUrl, signal);
      if (!Array.isArray(body) || !body.length) throw new Error('Fintraffic returned no vessel metadata.');
      const rows = new Map();
      for (const item of body) {
        const id = shipId(item?.mmsi);
        if (!id) continue;
        const previous = rows.get(id);
        if (!previous || (item.timestamp ?? 0) >= (previous.timestamp ?? 0)) rows.set(id, item);
      }
      if (!rows.size) throw new Error('Fintraffic returned no ship-station metadata.');
      cachedMetadata = {rows, received: Date.now()};
      return {rows, status: 'fresh', warning: null};
    } catch (cause) {
      if (signal.aborted && signal.reason?.name !== 'TimeoutError') throw cause;
      if (cachedMetadata && now - cachedMetadata.received < MAX_META_AGE_MS) {
        return {rows: cachedMetadata.rows, status: 'stale', warning: 'Showing known civilian vessels with previously received metadata. The metadata refresh failed.'};
      }
      const error = new Error('Vessel metadata is unavailable, so the civilian fleet cannot be identified.', {cause});
      error.code = 'METADATA_UNAVAILABLE';
      error.status = cause?.status;
      throw error;
    }
  }

  function parseVessel(feature, id, props, meta) {
    const coordinates = feature.geometry?.coordinates;
    if (feature.geometry?.type !== 'Point' || !Array.isArray(coordinates)) return null;
    const [lon,lat] = coordinates;
    if (!Number.isFinite(lon) || Math.abs(lon) > 180 || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
    const ts = seconds(props.timestampExternal);
    if (ts === null) return null;
    const draft = validNumber(meta.draught, 1, 255);
    const heading = validNumber(props.heading, 0, 360);
    return {
      id, name: textField(meta.name), type: meta.shipType, typeName: typeName(meta.shipType),
      lon, lat, ts, sog: validNumber(props.sog, 0, 102.3), sogAtLeast: props.sog === 102.2,
      cog: validNumber(props.cog, 0, 360),
      heading: Number.isInteger(heading) ? heading : null,
      length: dimension(meta.referencePointA, meta.referencePointB, 511),
      width: dimension(meta.referencePointC, meta.referencePointD, 63),
      draft: draft === null ? null : draft / 10,
      draftAtLeast: meta.draught === 255 ? 25.5 : null,
      callsign: textField(meta.callSign), destination: textField(meta.destination),
      navStatus: validNumber(props.navStat, 0, 15), metadataTs: seconds(meta.timestamp)
    };
  }

  async function fetchFleet({signal} = {}) {
    const control = new AbortController();
    const interrupted = () => control.abort(signal?.reason);
    if (signal?.aborted) interrupted();
    else signal?.addEventListener('abort', interrupted, {once: true});
    const timer = setTimeout(() => control.abort(new DOMException('Fintraffic did not respond in time.', 'TimeoutError')), 18_000);
    try {
      const [locations, meta] = await Promise.all([
        readJson(source.locationUrl, control.signal), readMetadata(control.signal)
      ]);
      if (locations?.type !== 'FeatureCollection' || !Array.isArray(locations.features)) {
        throw new Error('The Fintraffic response has an unrecognized location format.');
      }
      const updatedMs = typeof locations.dataUpdatedTime === 'string' ? Date.parse(locations.dataUpdatedTime) : NaN;
      const latest = new Map();
      let missingMetadata = 0;
      let excludedClass = 0;
      let invalid = 0;
      let newestReport = null;
      for (const feature of locations.features) {
        const props = feature?.properties;
        const id = shipId(feature?.mmsi ?? props?.mmsi);
        if (!id || !props || (props.mmsi != null && String(props.mmsi) !== id) || props.navStat === 14) {
          invalid++;
          continue;
        }
        const arrival = seconds(props.timestampExternal);
        if (arrival !== null) newestReport = Math.max(newestReport ?? 0, arrival);
        const record = meta.rows.get(id);
        if (!record) { missingMetadata++; continue; }
        if (!typeName(record.shipType)) { excludedClass++; continue; }
        const vessel = parseVessel(feature, id, props, record);
        if (!vessel) { invalid++; continue; }
        if (!latest.has(id) || latest.get(id).ts < vessel.ts) latest.set(id, vessel);
      }
      const updated = seconds(updatedMs) ?? newestReport;
      if (updated === null) throw new Error('Fintraffic returned no usable provider timestamp.');
      return {
        vessels: [...latest.values()], updated, source,
        metadataStatus: meta.status, warning: meta.warning,
        counts: {reports: locations.features.length, missingMetadata, excludedClass, invalid}
      };
    } finally {
      clearTimeout(timer);
      control.abort();
      signal?.removeEventListener('abort', interrupted);
    }
  }

  globalThis.CR_LIVE = Object.freeze({fetchFleet, typeName, source, minRefreshMs: MIN_REFRESH_MS});
})();
