'use strict';
const assert = require('node:assert/strict');
const e = require('../dist/engine.js');
require('../dist/encounters.js');
require('../dist/coasts.js');
require('../dist/shoreline.js');
function near(a,b,tol=1e-9){ assert.ok(Math.abs(a-b)<=tol,`${a} differs from ${b} by more than ${tol}`); }
const hit = e.closest([0,1],[[-1,0],[1,0]],[[0,1],[0,-1]]);
near(hit.distance,0);near(hit.time,0.5);
const parallel=e.closest([0,2],[[0,0],[0,2]],[[2,0],[2,2]]);
near(parallel.distance,2);near(parallel.time,0);
const spec={turn:20,speed:100,delay:2}, results=[];
for(const s of AIS_CASES){
  const c=e.prepare(s);
  assert.equal(c.horizon,15);
  for(const mode of e.MODES){
    const identical=e.paired(c,{turn:0,speed:100,delay:6},mode);
    near(identical.delta,0); near(identical.progress,0);
    const r=e.paired(c,spec,mode), k=r.branch.worst;
    assert.ok(k.time>=0&&k.time<=c.horizon); near(k.distance,e.norm(k.a,k.b));
    const si=e.sweep(c,spec).find(n=>n.delay===2&&n.mode===mode);
    near(si.delta,r.delta); assert.equal(si.contact,k.id);
    assert.ok(r.changes.every(n=>n.candidate>=0&&n.baseline>=0));
    const endDelayed=e.evaluate(c,{turn:40,speed:65,delay:15},mode);
    near(endDelayed.worst.distance,identical.baseline.worst.distance);
    results.push(Number(r.delta.toFixed(3)));
  }
  const modified=structuredClone(s);
  for(const v of modified.vessels){
    for(const p of v.reports)if(p[0]>s.decision){ p[1]+=.018;p[2]-=.011;p[0]+=.003; }
  }
  const changed=e.prepare(modified),a=e.paired(c,spec,'forecast'),b=e.paired(changed,spec,'forecast');
  near(a.delta,b.delta);near(a.branch.worst.time,b.branch.worst.time);
  assert.ok(Math.abs(e.paired(c,spec,'recorded').delta-e.paired(changed,spec,'recorded').delta)>1e-5);
}
assert.deepEqual(results,[-.001,-.036,-.309,.013,.562,.594]);
const gate=e.prepare(AIS_CASES[1]), branch=e.paired(gate,spec,'recorded');
assert.equal(branch.baseline.worst.label,'Tamalpais');assert.equal(branch.branch.worst.label,'Adventure Cat 2');
assert.equal(screenShoreline(gate,branch.baseline.own).status,'intersects mapped land');
assert.equal(screenShoreline(gate,branch.branch.own).status,'no mapped shoreline crossing');
console.log('Verified analytic CPA, equal branches, delayed onset, all six pilot differences, sweep consistency, forecast isolation, limiting-contact switch and shoreline intersection.');
