/* Run with Node 20+ from any directory; redirect stdout to a CSV file. */
'use strict';
require('../dist/encounters.js');
require('../dist/coasts.js');
require('../dist/shoreline.js');
const engine = require('../dist/engine.js');
const spec = {turn:20, speed:100, delay:2};
const header = ['case_id','traffic_model','course_change_deg','speed_pct','delay_min','horizon_min','hold_min_nm','test_min_nm','difference_nm','time_to_test_min','hold_limiting_contact','test_limiting_contact','along_track_change_nm','hold_shoreline','test_shoreline','engine'];
console.log(header.join(','));
for (const encounter of AIS_CASES) {
  const c = engine.prepare(encounter);
  for (const mode of engine.MODES) {
    const p = engine.paired(c,spec,mode);
    const row = [encounter.id,mode,spec.turn,spec.speed,spec.delay,c.horizon,p.baseline.worst.distance.toFixed(6),p.branch.worst.distance.toFixed(6),p.delta.toFixed(6),p.branch.worst.time.toFixed(6),p.baseline.worst.id,p.branch.worst.id,p.progress.toFixed(6),screenShoreline(c,p.baseline.own).status,screenShoreline(c,p.branch.own).status,engine.VERSION];
    console.log(row.join(','));
  }
}
