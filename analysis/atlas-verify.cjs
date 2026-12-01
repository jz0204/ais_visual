'use strict';
const assert=require('node:assert/strict');
const model=require('../dist/atlas-model.js');
require('../dist/atlas-import.js');
const within=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,a+' differs from '+b);
const options={offset:1000,gap:300,maxSpeed:65,hold:180};
const ship={id:'123456789',type:70,name:'Test',points:[[0,-122,38,6,0,null],[120,-122,38.003,6,0,0],[900,-122,38.08,6,0,0],[960,-122,38.083,6,0,0]]};
assert.equal(model.sample(ship,999,options),null);
assert.equal(model.sample(ship,1000,options).drawCourse,0);
const half=model.sample(ship,1060,options);
assert.equal(half.kind,'Interpolated');within(half.lat,38.0015);
const held=model.sample(ship,1220,options);assert.equal(held.kind,'Last report');assert.equal(held.ts,1120);
assert.equal(model.sample(ship,1400,options),null);
const runs=model.trail(model.sample(ship,1960,options),1960,30,options);
assert.deepEqual(runs.map(run=>run.map(p=>p[2])),[[1000,1120],[1900,1960]]);
assert.equal(model.validLeg([0,0,0],[10,1,0]),false);
assert.equal(model.sample(ship,1060,{...options,interpolate:false}).lat,38);
const turning={id:'turn',type:60,points:[[0,0,0,8,355,350],[60,.001,0,8,5,10]]};
const turnHalf=model.sample(turning,1030,options);
within(turnHalf.drawCourse,0);assert.equal(turnHalf.heading,350);assert.equal(turnHalf.cog,355);
assert.equal(model.sample(turning,1030,{...options,interpolate:false}).drawCourse,350);
assert.equal(model.sample(turning,1030,{...options,gap:10}).drawCourse,350);
turning.points[1]=[60,.001,0,8,5,346];within(model.sample(turning,1030,options).drawCourse,348);
const noHeading={id:'course',points:[[0,0,0,6,10,null],[60,0,.001,6,350,null]]};
within(model.sample(noHeading,1030,options).drawCourse,0);
const dateLine={id:'dateline',points:[[0,179.995,5,20,90,null],[120,-179.995,5,20,90,null]]};
const halfway=model.sample(dateLine,1060,options);
within(Math.abs(halfway.lon),180);const clipped=model.trail(halfway,1060,.5,options);
assert.ok(clipped[0].every(point=>Math.abs(point[0])>179.99));
const a={id:'a',name:'A',lon:0,lat:0,sog:12,cog:90,age:1},b={id:'b',name:'B',lon:2/60,lat:-2/60,sog:12,cog:0,age:1};
const cpa=model.closestPass(a,[a,b]);within(cpa.minutes,10,.001);within(cpa.distance,0,.001);
assert.equal(model.closestPass(a,[{...b,age:250}]),null);
assert.equal(model.closestPass(a,[{...b,cog:90}]),null);
assert.equal(model.closestPass(a,[b],5),null);
const hist=new model.LiveHistory(),t=1700000000,v={id:'230123456',type:60,ts:t,lon:25,lat:60,sog:0,cog:null};
assert.deepEqual(hist.ingest({updated:t,vessels:[v]},t),[v.id]);
assert.deepEqual(hist.ingest({updated:t,vessels:[v]},t+10),[]);
assert.equal(hist.sampleCount,1);assert.equal(hist.vessels.get(v.id).points.length,1);
assert.deepEqual(hist.ingest({updated:t+60,vessels:[{...v,ts:t+57,lon:25.001}]},t+65),[v.id]);
assert.equal(hist.sampleCount,2);assert.equal(hist.start,t);
assert.equal(model.sample(hist.vessels.get(v.id),t+30,{interpolate:false,hold:1800}).lon,25);
assert.deepEqual(hist.ingest({updated:t-5,vessels:[]},t+70),[]);assert.equal(hist.updated,t+60);
assert.deepEqual(hist.ingest({updated:t+240,vessels:[{...v,ts:t+65}]},t+240),[]);
hist.ingest({updated:t+8000,vessels:[]},t+8001);assert.equal(hist.vessels.size,0);
(async()=>{
  const file={size:500,name:'Test.csv',text:async()=>[
    'MMSI,timestamp,LAT,LON,SOG,COG,Heading,VesselName',
    '123456789,2023-06-15T21:04:00Z,37.8,-122.4,0,0,0,"TUG, ONE"',
    '123456789,2023-06-15 21:05:00,37.8,-122.39,102.3,360,511,"TUG, ONE"',
    'invalid,blank,91,0,,,,'].join('\r\n')};
  const raw=await TrafficCSV.read(file),data=model.prepareArchive(raw);
  assert.equal(raw.stats.skipped,1);assert.equal(data.reports,2);assert.equal(raw.vessels[0].name,'TUG, ONE');
  assert.equal(raw.vessels[0].points[1][0],60);assert.deepEqual(raw.vessels[0].points[1].slice(3),[null,null,null]);
  assert.equal(data.bins.reduce((x,y)=>x+y),2);assert.equal(data.density.reduce((n,c)=>n+c.count,0),2);
  await assert.rejects(TrafficCSV.read({size:2,name:'No.csv',text:async()=>'a,b'}),/header/);
  require('../dist/archive-fleet-helsinki.js');const fi=model.prepareArchive(CR_ARCHIVE);
  assert.equal(fi.reports,10932);assert.equal(fi.byId.size,141);assert.equal(fi.options.gap,120);
  console.log('Verified UTC replay, shortest-arc turns, live arrival deduplication, report gaps, speed limits, trails, closest pass, live retention, Helsinki archive, and CSV handling.');
})().catch(e=>{console.error(e);process.exitCode=1;});
