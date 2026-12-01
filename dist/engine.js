/* Short-horizon paired encounter replay. Distances in nautical miles, time in minutes. */
(() => {
  'use strict';
  const VERSION = '1.0.0';
  const SETTINGS = Object.freeze({horizon:15, prefix:3, step:0.1, turnRate:15, speedRate:1});
  const MODES = ['forecast', 'recorded'];
  const DELAYS = [0, 2, 4, 6];
  const rad = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const mix = (p, q, u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  const norm = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function sample(times, path, t) {
    if (t <= times[0]) return path[0];
    if (t >= times.at(-1)) return path.at(-1);
    let lo = 0, hi = times.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    return mix(path[lo], path[hi], (t - times[lo]) / (times[hi] - times[lo]));
  }
  function prefixState(times, path, decision) {
    const past = times.map((t,i) => ({t,p:path[i]})).filter(row => row.t <= decision);
    const last = past.at(-1);
    if (past.length < 2) throw new Error('Two observations are required before the decision.');
    let recent = past.filter(row => row.t >= decision - SETTINGS.prefix);
    if (recent.length < 2) recent = past.slice(-2);
    const mean = recent.reduce((s,row) => s + row.t, 0) / recent.length;
    let denominator = 0, dx = 0, dy = 0;
    for (const row of recent) {
      const t = row.t - mean;
      denominator += t*t; dx += t*row.p[0]; dy += t*row.p[1];
    }
    if (!denominator) throw new Error('The observation times must be distinct.');
    const velocity = [dx/denominator,dy/denominator];
    const gap = decision - last.t;
    return {
      p:[last.p[0]+gap*velocity[0],last.p[1]+gap*velocity[1]], velocity,
      speed:Math.hypot(...velocity)*60, heading:Math.atan2(velocity[0],velocity[1])/rad,
      lastTime:last.t, samples:recent.length
    };
  }
  function prepare(encounter) {
    const decision = encounter.decision;
    const origin = encounter.vessels.find(v => v.role === 'own').points[0].slice(1,3);
    const scale = 60*Math.cos(origin[1]*rad);
    const project = ([lon,lat]) => [(lon-origin[0])*scale,(lat-origin[1])*60];
    const unproject = ([x,y]) => [origin[0]+x/scale,origin[1]+y/60];
    const vessels = encounter.vessels.map(v => {
      const reports = v.reports || v.points;
      const times = reports.map(row => row[0]);
      const path = reports.map(row => project(row.slice(1,3)));
      const state = prefixState(times,path,decision);
      return {...v,times,path,state};
    });
    const own = vessels.find(v => v.role === 'own'), contacts = vessels.filter(v => v !== own);
    const horizon = Math.min(SETTINGS.horizon,encounter.duration-decision,...vessels.map(v => v.times.at(-1)-decision));
    if (horizon <= 0 || !contacts.length) throw new Error('The case needs overlapping future observations.');
    const actionTimes = [0];
    for (let i=1; i*SETTINGS.step<horizon; i++) actionTimes.push(Number((i*SETTINGS.step).toFixed(7)));
    actionTimes.push(horizon);
    const knots = [...actionTimes];
    for (const v of vessels) for (const t of v.times) if(t>decision && t<decision+horizon) knots.push(t-decision);
    const times = [...new Set(knots.map(t=>Number(t.toFixed(7))))].sort((a,b)=>a-b);
    const traffic = {};
    for (const mode of MODES) {
      traffic[mode] = contacts.map(v => {
        const {state} = v;
        const futureTimes = [0], futurePath = [state.p];
        v.times.forEach((t,i) => {
          if (t > decision) {futureTimes.push(t-decision); futurePath.push(v.path[i]);}
        });
        const points = times.map(t => mode === 'forecast'
          ? [state.p[0]+state.velocity[0]*t,state.p[1]+state.velocity[1]*t]
          : sample(futureTimes,futurePath,t));
        return {id:v.id,label:v.label,points};
      });
    }
    return {encounter,decision,origin,project,unproject,vessels,own,contacts,horizon,times,actionTimes,traffic};
  }
  function pathFor(context,spec) {
    const {own,actionTimes:times} = context;
    let position = own.state.p;
    const path = [position];
    for (let i=1;i<times.length;i++) {
      const dt = times[i]-times[i-1], elapsed = Math.max(0,(times[i]+times[i-1])/2-spec.delay);
      const deltaHeading = Math.sign(spec.turn)*Math.min(Math.abs(spec.turn),SETTINGS.turnRate*elapsed);
      const targetDelta = own.state.speed*(spec.speed/100-1);
      const speed = own.state.speed + Math.sign(targetDelta)*Math.min(Math.abs(targetDelta),SETTINGS.speedRate*elapsed);
      const angle = (own.state.heading+deltaHeading)*rad, distance = speed*dt/60;
      position = [position[0]+distance*Math.sin(angle),position[1]+distance*Math.cos(angle)];
      path.push(position);
    }
    return context.times.map(t=>sample(times,path,t));
  }
  function closest(times,a,b) {
    let best = {distance:Infinity};
    for(let i=1;i<times.length;i++) {
      const rx=a[i-1][0]-b[i-1][0], ry=a[i-1][1]-b[i-1][1];
      const dx=a[i][0]-b[i][0]-rx, dy=a[i][1]-b[i][1]-ry;
      const motion=dx*dx+dy*dy;
      const u=motion ? clamp(-(rx*dx+ry*dy)/motion,0,1) : 0;
      const distance=Math.hypot(rx+u*dx,ry+u*dy);
      if(distance<best.distance) best={distance,time:times[i-1]+u*(times[i]-times[i-1]),a:mix(a[i-1],a[i],u),b:mix(b[i-1],b[i],u)};
    }
    return best;
  }
  function evaluate(context,spec,mode) {
    const own = pathFor(context,spec), contacts = context.traffic[mode], times = context.times;
    const perContact = contacts.map(v => ({id:v.id,label:v.label,...closest(times,own,v.points)}));
    const worst = perContact.reduce((a,b)=>a.distance<=b.distance?a:b);
    const profile = own.map((p,i)=>Math.min(...contacts.map(v=>norm(p,v.points[i]))));
    return {mode,spec:{...spec},own,contacts,perContact,worst,profile};
  }
  const hold = {turn:0,speed:100,delay:0};
  function paired(context,spec,mode) {
    const baseline = evaluate(context,hold,mode), branch = evaluate(context,spec,mode);
    const angle=context.own.state.heading*rad, end=branch.own.at(-1), ref=baseline.own.at(-1);
    const progress=(end[0]-ref[0])*Math.sin(angle)+(end[1]-ref[1])*Math.cos(angle);
    const changes=branch.perContact.map((v,i)=>({id:v.id,label:v.label,candidate:v.distance,baseline:baseline.perContact[i].distance,delta:v.distance-baseline.perContact[i].distance,time:v.time}));
    return {baseline,branch,changes,progress,delta:branch.worst.distance-baseline.worst.distance};
  }
  function sweep(context,spec) {
    return MODES.flatMap(mode=>{
      const reference = evaluate(context,hold,mode).worst;
      return DELAYS.filter(delay=>delay<context.horizon).map(delay=>{
        const worst = evaluate(context,{...spec,delay},mode).worst;
        return {mode,delay,delta:worst.distance-reference.distance,distance:worst.distance,contact:worst.id,time:worst.time};
      });
    });
  }
  function observed(context) {
    const {times,own,contacts,decision}=context;
    const at = v=>times.map(t=>sample(v.times,v.path,decision+t));
    const path=at(own);
    return contacts.map(v=>({id:v.id,label:v.label,...closest(times,path,at(v))})).reduce((a,b)=>a.distance<=b.distance?a:b);
  }
  const api={VERSION,SETTINGS,MODES,DELAYS,clamp,mix,norm,sample,prepare,closest,paired,evaluate,sweep,observed};
  globalThis.CrossingEngine=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})();
