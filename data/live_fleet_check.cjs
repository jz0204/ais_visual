/* Offline adapter contract checks. Pass --live for an additional aggregate-only provider probe. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../dist/live-fleet.js'), 'utf8');
const published = Date.parse('2025-01-02T03:04:05Z');
const id = '230999991';

function feature(mmsi, props = {}) {
  return {type:'Feature', mmsi, geometry:{type:'Point',coordinates:[24.5,59.8]}, properties:{
    mmsi, timestamp:5, timestampExternal:published, sog:0, cog:0, heading:0, navStat:5, ...props
  }};
}

function unitHarness() {
  const state = {now:published, failMeta:false, calls:[]};
  const features = [
    feature(id, {timestampExternal:published-2000}), feature(id, {sog:102.3,cog:360,heading:511}),
    feature('230999992'), feature('992309993'), feature('230999994'), feature('230999995', {navStat:14}),
    feature('230999996', {timestampExternal:null})
  ];
  const metadata = [id,'230999992','230999995','230999996'].map(mmsi=>({
    mmsi, shipType:mmsi==='230999992'?35:70, timestamp:published, draught:76, referencePointA:10,
    referencePointB:23, referencePointC:4, referencePointD:6, name:'TEST VESSEL@@@@', callSign:'TEST@@'
  }));
  const reservoir = {
    fetch:async(url, opt)=>{
      assert.equal(opt.credentials,'omit');
      assert.equal(opt.mode,'cors');
      assert.ok(opt.headers['Digitraffic-User']);
      opt.signal.throwIfAborted();
      state.calls.push(url);
      if (url.endsWith('/vessels') && state.failMeta) return {ok:false,status:503};
      return {ok:true,json:async()=>url.endsWith('/locations') ? {
        type:'FeatureCollection',dataUpdatedTime:new Date(published).toISOString(),features
      } : metadata};
    },
    Date:class extends Date {static now(){return state.now;}},
    AbortController, DOMException, setTimeout, clearTimeout
  };
  vm.runInNewContext(script,reservoir);
  return {api:reservoir.CR_LIVE,state};
}

async function test() {
  const {api,state}=unitHarness();
  const result=await api.fetchFleet();
  assert.equal(result.updated,published/1000);
  assert.deepEqual(Array.from(result.vessels,v=>v.id),[id]);
  const v=result.vessels[0];
  assert.deepEqual([v.name,v.callsign,v.ts,v.sog,v.cog,v.heading,v.length,v.width,v.draft],
    ['TEST VESSEL','TEST',published/1000,null,null,null,33,10,7.6]);
  assert.equal(result.metadataStatus,'fresh');
  const second=await api.fetchFleet();
  assert.equal(second.metadataStatus,'cached');
  assert.equal(state.calls.filter(url=>url.endsWith('/vessels')).length,1);
  state.now+=11*60_000;
  state.failMeta=true;
  const stale=await api.fetchFleet();
  assert.equal(stale.metadataStatus,'stale');
  assert.ok(stale.warning);
  assert.equal(stale.vessels.length,1);
  state.now+=7*3_600_000;
  await assert.rejects(api.fetchFleet(),{code:'METADATA_UNAVAILABLE'});
  const cold=unitHarness();
  cold.state.failMeta=true;
  await assert.rejects(cold.api.fetchFleet(),{code:'METADATA_UNAVAILABLE'});
  const cancelled=new AbortController();
  cancelled.abort();
  await assert.rejects(api.fetchFleet({signal:cancelled.signal}),{name:'AbortError'});
  console.log('Verified AIS timestamp units, duplicate fixes, classification, sentinels, caching, failures and cancellation.');
}

async function live() {
  require('../dist/live-fleet.js');
  const feed=await globalThis.CR_LIVE.fetchFleet();
  assert.ok(feed.vessels.length);
  assert.equal(new Set(feed.vessels.map(v=>v.id)).size,feed.vessels.length);
  for (const v of feed.vessels) {
    assert.ok(/^[2-7]\d{8}$/.test(v.id) && v.typeName && v.ts>0);
    assert.ok(Math.abs(v.lon)<=180 && Math.abs(v.lat)<=90);
  }
  console.log(JSON.stringify({selected:feed.vessels.length,sourceUpdated:new Date(feed.updated*1000).toISOString(),
    received:new Date().toISOString(),metadataStatus:feed.metadataStatus,
    withinFiveMinutesOfSource:feed.vessels.filter(v=>feed.updated-v.ts<=300).length}));
}

test().then(()=>process.argv.includes('--live')?live():undefined).catch(e=>{console.error(e);process.exitCode=1;});
