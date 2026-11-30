(() => {
  'use strict';
  const $=id=>document.getElementById(id), E=globalThis.CrossingEngine, Charts=globalThis.CrossingCharts;
  const icons={
    radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="m12 12 7-7"/>',book:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18m3-12h4m-4 4h3"/>',paper:'<path d="M6 3h9l4 4v14H6zM14 3v5h5m-10 4h7m-7 4h6"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',layers:'<path d="m2.5 8.5 9.5-5 9.5 5-9.5 5zM3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5"/>',chevron:'<path d="m6 9 6 6 6-6"/>',plus:'<path d="M5 12h14m-7-7v14"/>',minus:'<path d="M5 12h14"/>',fit:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="2"/>',play:'<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',pause:'<path d="M8 5v14m8-14v14" stroke-width="3.5"/>',sliders:'<path d="M4 7h7m4 0h5M4 17h3m4 0h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',reset:'<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',straight:'<path d="M5 17 18 4m-7 0h7v7"/>',turn:'<path d="M4 18h3c6 0 3-11 9-11h4m-4-4 4 4-4 4"/>',slow:'<path d="m11 6-6 6 6 6m7-12-6 6 6 6"/>',bookmark:'<path d="M6 3h12v18l-6-4-6 4z"/>',ruler:'<path d="m3 15 12-12 6 6L9 21zM11 7l3 3m-7 1 3 3"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',progress:'<path d="M3 18h17M4 13l5-5 4 3 7-8m-6 0h6v6"/>',wave:'<path d="M2 13h4l3-7 5 13 3-9 2 3h3"/>',ships:'<path d="m3 14 6-3 6 3-2 4H6zM6 12V7h6v5m3-8h4v4m-3 1 4-1 2 3M3 21q3-2 6 0 3-2 6 0"/>',grid:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18m6-18v18"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.3"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',trash:'<path d="M4 6h16M8 6l1-3h6l1 3m-10 0 1 15h10l1-15"/>'
  };
  const icon=k=>'<svg class="ico" aria-hidden="true" viewBox="0 0 24 24">'+(icons[k]||'')+'</svg>';
  document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
  const newEl=(tag,txt,cl)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cl)n.className=cl;return n;};
  const txt=(id,v)=>{$(id).textContent=v;};
  const signed=(v,d=2)=>{const n=Math.abs(v);return (n<.5*10**(-d)?'':v<0?'−':'+')+n.toFixed(d);};
  const safeURL=s=>{try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch{return null;}};
  const formatUTC=(start,mins,seconds=false)=>new Date(Date.parse(start)+mins*60000).toISOString().slice(11,seconds?19:16);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const logKey='crossing-room:runs:v1', schema='crossing-room/run/1';
  const list=[...(globalThis.AIS_CASES||[])], originals=new Set(list.map(c=>c.id));
  let c,pair,grid,clock=0,inspect=0,playing=false,rate=reduced?10:30,frame=0,last=0,notice=0;
  let display='experiment',mode='forecast',spec={turn:20,speed:100,delay:0},stored=[];
  const map=Charts.createMap($('mapCanvas'),(p,ctx)=>{const [lon,lat]=ctx.unproject(p);txt('mapCoords',Charts.coord(lat,true)+'   '+Charts.coord(lon,false));});
  function message(s){clearTimeout(notice);txt('toast',s);$('toast').classList.add('visible');notice=setTimeout(()=>$('toast').classList.remove('visible'),2600);}
  function makeLink(name,url,download=false){const link=newEl('a',name);link.href=url;if(download)link.download='';else{link.target='_blank';link.rel='noopener';}return link;}
  function validate(entry){
    if(!entry||typeof entry!=='object')throw Error('A case must be a JSON object.');
    for(const key of ['id','title','region','start'])if(typeof entry[key]!=='string'||!entry[key].length||entry[key].length>180)throw Error('Check the case '+key+' field.');
    if(!/^[a-z0-9][a-z0-9_.-]*$/i.test(entry.id))throw Error('Use letters, numbers, dots, hyphens or underscores for the case id.');
    if(!Number.isFinite(Date.parse(entry.start))||!/(Z|[+-]\d\d:\d\d)$/.test(entry.start))throw Error('start must be an ISO timestamp with a time zone.');
    if(!Number.isFinite(entry.duration)||entry.duration<=0||entry.duration>1440||!Number.isFinite(entry.decision)||entry.decision<=0||entry.decision>=entry.duration)throw Error('Check the start, decision minute and duration (up to one day).');
    if(!Array.isArray(entry.vessels)||entry.vessels.length<2||entry.vessels.length>20||entry.vessels.filter(v=>v?.role==='own').length!==1)throw Error('Use one own vessel and between one and nineteen contacts.');
    const ids=new Set();let total=0;
    for(const v of entry.vessels){
      if(!v||!['own','contact'].includes(v.role)||typeof v.id!=='string'||!v.id||ids.has(v.id)||typeof v.label!=='string'||!v.label||v.label.length>80)throw Error('Each vessel needs a unique id, role and label.');
      ids.add(v.id);
      const rows=v.reports||v.points;
      if(!Array.isArray(rows)||rows.length<3||rows.length>12000)throw Error('A vessel needs 3–12,000 ordered reports.');
      total+=rows.length;if(total>16000)throw Error('Use up to 16,000 reports across the encounter.');
      rows.forEach((row,i)=>{if(!Array.isArray(row)||row.length<3||!row.slice(0,3).every(Number.isFinite)||Math.abs(row[1])>180||Math.abs(row[2])>=85||(i&&row[0]<=rows[i-1][0]))throw Error('Reports must be increasing [minute, longitude, latitude] positions below 85° latitude.');});
      if(rows[0][0]>0||rows.filter(row=>row[0]<=entry.decision).length<2||rows.at(-1)[0]<entry.duration)throw Error('Each track must cover the replay and have two reports available by decision time.');
      if(!v.points)v.points=rows;
      if(!Array.isArray(v.points)||!Array.isArray(v.points[0])||!v.points[0].slice(0,3).every(Number.isFinite))throw Error('Check the vessel display coordinates.');
    }
    if(Math.max(...entry.vessels.map(v=>Math.max(...(v.reports||v.points).map(p=>p[1]))))-Math.min(...entry.vessels.map(v=>Math.min(...(v.reports||v.points).map(p=>p[1]))))>3)throw Error('Use a local encounter within 3° of longitude; dateline crossings are unsupported.');
    if(!entry.source||typeof entry.source.name!=='string'||!entry.source.name||typeof entry.source.license!=='string')throw Error('Include source.name and source.license.');
    return entry;
  }
  function updateLibrary(){
    const sel=$('caseSelect');sel.replaceChildren();
    for(const item of list){const o=newEl('option',item.title);o.value=item.id;sel.append(o);}
    const imp=newEl('option','Import encounter or run…');imp.value=':import';sel.append(imp);if(c)sel.value=c.encounter.id;
  }
  function pct(id){const el=$(id);const frac=(Number(el.value)-Number(el.min))/(Number(el.max)-Number(el.min)||1);el.style.setProperty('--pct',(frac*100)+'%');}
  function stop(){playing=false;cancelAnimationFrame(frame);last=0;$('playBtn').innerHTML=icon('play');$('playBtn').setAttribute('aria-label','Play encounter');}
  function play(){
    if(playing){stop();return;}if(clock>=playEnd()-.001)clock=0;
    playing=true;$('playBtn').innerHTML=icon('pause');$('playBtn').setAttribute('aria-label','Pause encounter');
    const tick=t=>{if(!playing)return;if(last)clock=Math.min(playEnd(),clock+Math.min(t-last,200)*rate/60000);last=t;paintClock();if(clock>=playEnd()){stop();return;}frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);
  }
  function playEnd(){return display==='archive'?c.encounter.duration:c.decision+c.horizon;}
  function displayState(){
    const archive=display==='archive';
    document.querySelectorAll('[data-display]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.display===display)));
    for(const k of ['history','baseline','closest'])document.querySelector('[data-layer='+k+']').disabled=archive;
    $('branchLegend').hidden=archive;$('archiveLegend').hidden=!archive;
    $('playRange').max=playEnd();txt('endTime',formatUTC(c.encounter.start,playEnd()));
    $('decisionTick').style.left=(100*c.decision/playEnd())+'%';
  }
  document.querySelectorAll('[data-display]').forEach(b=>b.onclick=()=>{stop();display=b.dataset.display;clock=Math.min(playEnd(),clock);displayState();paintClock(true);});
  function paintClock(reset=false){
    $('playRange').value=clock;pct('playRange');
    txt('timeRead',(display==='archive'||clock<c.decision?'Observed':'Modeled')+' · '+formatUTC(c.encounter.start,clock,true)+' UTC');
    map.update({context:c,pair,clock,display},reset);
  }
  function readProfile(){
    const read=(branch)=>{const pos=E.sample(c.times,branch.own,inspect);return Math.min(...branch.contacts.map(v=>E.norm(pos,E.sample(c.times,v.points,inspect))));};
    txt('profileRead','+'+Charts.timeShort(inspect)+' · test '+read(pair.branch).toFixed(2)+' / hold '+read(pair.baseline).toFixed(2)+' NM');
    $('profileRange').value=inspect;pct('profileRange');Charts.profile($('profileCanvas'),c,pair,inspect);
  }
  function sourceInfo(){
    const cs=c.encounter,s=cs.source;
    const day=new Date(cs.start).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    txt('region',cs.region);txt('caseTitle',cs.title);txt('sourceTag',originals.has(cs.id)?'Archived AIS':'Imported case');
    txt('provenance',s.name+' · '+day+' UTC. '+s.license+'.');
    txt('caseDescription',(cs.kind?cs.kind+' geometry. ':'')+c.vessels.length+' selected vessels. The decision is at '+formatUTC(cs.start,c.decision,true)+' UTC. Model horizon '+c.horizon.toFixed(0)+' minutes.');
    const links=$('sourceLinks');links.replaceChildren();
    const entries=[];if(safeURL(s.url))entries.push(makeLink('Data record',safeURL(s.url)));
    if(originals.has(cs.id))entries.push(makeLink('Source data & reproduction kit','evidence.zip',true));
    if(geoName())entries.push(makeLink('Shoreline source',safeURL(CHART_GEOGRAPHY.source.url)));
    entries.forEach((a,i)=>{if(i)links.append(' · ');links.append(a);});
    txt('startTime',formatUTC(cs.start,0));txt('endTime',formatUTC(cs.start,c.decision+c.horizon));
    txt('decisionStamp','Decision '+formatUTC(cs.start,c.decision));
    $('decisionTick').style.left=(100*c.decision/(c.decision+c.horizon))+'%';
  }
  function geoName(){return globalThis.CHART_GEOGRAPHY?.source?.name;}
  function applyCase(item,options={}){
    stop();display='experiment';c=E.prepare(item);
    mode=E.MODES.includes(options.mode)?options.mode:'forecast';
    const input=options.spec||{turn:20,speed:100,delay:0};const maxDelay=Math.max(0,Math.min(8,Math.floor(c.horizon-.001)));
    spec={turn:E.clamp(Math.round(Number(input.turn)||0),-45,45),speed:E.clamp(Number(input.speed)||100,40,120),delay:E.clamp(Math.round(Number(input.delay)||0),0,maxDelay)};
    clock=c.decision;inspect=0;$('caseSelect').value=item.id;$('playRange').min=0;$('playRange').max=c.decision+c.horizon;$('profileRange').max=c.horizon;
    $('delay').max=maxDelay;txt('maxDelayLabel','+'+maxDelay+' min');txt('rateBtn',rate+'×');
    sourceInfo();displayState();recompute(true);
  }
  function contactEffects(){
    const rows=$('contactRows');rows.replaceChildren();
    for(const [i,change] of pair.changes.entries()){
      const tr=document.createElement('tr'),name=document.createElement('td'),dot=newEl('span',null,'shipdot');
      dot.style.setProperty('--vcolor',Charts.contactColor(i));
      name.append(dot,change.label);tr.append(name,newEl('td',change.baseline.toFixed(2)),newEl('td',change.candidate.toFixed(2)),newEl('td',signed(change.delta),change.delta>=0?'positive':'negative'));rows.append(tr);
    }
    const high=pair.changes.reduce((a,b)=>a.delta>b.delta?a:b),low=pair.changes.reduce((a,b)=>a.delta<b.delta?a:b);
    let note='The same contact limits both branches.';
    if(pair.branch.worst.id!==pair.baseline.worst.id)note='The limiting contact changes from '+pair.baseline.worst.label+' to '+pair.branch.worst.label+'.';
    if(high.delta>.005&&low.delta<-.005)note=high.label+' gains passing room while '+low.label+' loses it. '+(pair.branch.worst.id!==pair.baseline.worst.id?note:'');
    if(!spec.turn&&spec.speed===100)note='The test and hold paths coincide. Every paired difference is zero.';
    txt('transfer',note);
  }
  function timing(){
    const box=$('sweep');box.replaceChildren();
    const delays=E.DELAYS.filter(d=>d<c.horizon);
    const header=newEl('div',null,'gridrow');header.append(newEl('span','Start delay','rowlabel'));
    for(const d of delays)header.append(newEl('span',d===0?'At decision':'+'+d+' min','colhead'));box.append(header);
    for(const m of E.MODES){
      const row=newEl('div',null,'gridrow');row.append(newEl('span',m==='forecast'?'Forecast':'Recorded','rowlabel'));
      for(const cell of grid.filter(x=>x.mode===m)){
        const btn=newEl('button',signed(cell.delta),'gridcell '+(cell.delta>.005?'gain':cell.delta<-.005?'loss':'flat'));
        btn.type='button';btn.setAttribute('aria-pressed',String(mode===m&&spec.delay===cell.delay));btn.setAttribute('aria-label',m+', delay '+cell.delay+' minutes, change '+signed(cell.delta)+' nautical miles');btn.title='Closest pass '+cell.distance.toFixed(3)+' NM';
        btn.addEventListener('click',()=>{mode=m;spec.delay=cell.delay;recompute();});row.append(btn);
      }
      box.append(row);
    }
  }
  function recompute(reset=false){
    if(display!=='experiment'){display='experiment';clock=Math.min(playEnd(),clock);displayState();reset=true;}
    pair=E.paired(c,spec,mode);grid=E.sweep(c,spec);
    for(const id of ['turn','speed','delay']){$(id).value=spec[id];pct(id);}
    txt('turnValue',spec.turn===0?'0°':Math.abs(spec.turn)+'° '+(spec.turn>0?'starboard':'port'));txt('speedValue',spec.speed+'% · '+(c.own.state.speed*spec.speed/100).toFixed(1)+' kn');txt('delayValue',spec.delay+' min');
    document.querySelectorAll('[data-preset]').forEach(b=>{const p=b.dataset.preset;const active=p==='hold'?(!spec.turn&&spec.speed===100):p==='turn'?(spec.turn!==0&&spec.speed===100):(!spec.turn&&spec.speed<100);b.setAttribute('aria-pressed',String(active));});
    document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(mode===b.dataset.mode)));
    txt('modeNote',mode==='forecast'?'Continue motion estimated before the decision.':'Follow the later recorded AIS positions.');
    const w=pair.branch.worst;txt('cpa',w.distance.toFixed(2));txt('tcpa',Charts.timeShort(w.time));txt('progress',signed(pair.progress));
    const delta=$('cpaDelta');delta.className=Math.abs(pair.delta)<.005?'':pair.delta>0?'positive':'negative';delta.textContent=signed(pair.delta)+' NM vs hold ('+pair.baseline.worst.distance.toFixed(2)+' NM)';
    txt('closestWho',w.label+' · from the decision');txt('progressNote','At +'+Number(c.horizon.toFixed(1))+' min, relative to hold');
    pair.shoreline={hold:screenShoreline(c,pair.baseline.own),test:screenShoreline(c,pair.branch.own)};
    const land=[];
    for(const [key,result] of Object.entries(pair.shoreline))if(result.status==='intersects mapped land')land.push((key==='hold'?'Hold':'Test')+' crosses mapped shoreline at +'+Charts.timeShort(result.time)+'.');
    if(pair.shoreline.test.status==='outside coverage')land.push('The local shoreline layer does not cover this full test path.');
    $('landNote').hidden=!land.length;txt('landNote',land.join(' '));
    contactEffects();timing();readProfile();paintClock(reset);
  }
  function runObj(){
    const summary={closest_nm:pair.branch.worst.distance,hold_closest_nm:pair.baseline.worst.distance,delta_nm:pair.delta,time_min:pair.branch.worst.time,limiting_contact:pair.branch.worst.id,hold_limiting_contact:pair.baseline.worst.id,progress_delta_nm:pair.progress,recorded_ownship_closest_nm:E.observed(c).distance};
    return {schema,engine:E.VERSION,created:new Date().toISOString(),case_id:c.encounter.id,decision_min:c.decision,horizon_min:c.horizon,mode,spec:{...spec},model_settings:{...E.SETTINGS},summary,shoreline:pair.shoreline,per_contact:pair.changes,timing_sweep:grid,encounter:c.encounter};
  }
  function download(filename,content,type){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.download=filename;a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
  function readStore(){try{const arr=JSON.parse(localStorage.getItem(logKey)||'[]');stored=Array.isArray(arr)?arr.filter(v=>v.schema===schema&&v.case_id&&v.summary&&v.spec):[];}catch{stored=[];}countLog();}
  function countLog(){txt('runCount',stored.length);$('runCount').hidden=!stored.length;$('csvBtn').disabled=!stored.length;}
  function persist(next){try{localStorage.setItem(logKey,JSON.stringify(next));stored=next;countLog();return true;}catch{message('The run could not be saved. Export it as JSON instead.');return false;}}
  function useCase(entry){const found=list.find(i=>i.id===entry.id);if(found){if(JSON.stringify(found)!==JSON.stringify(entry))throw Error('This case id already exists with different data. Choose a unique id.');return found;}list.push(entry);updateLibrary();return entry;}
  function showLog(){
    const box=$('logRows');box.replaceChildren();countLog();
    if(!stored.length){const empty=newEl('div',null,'emptylog');empty.append(newEl('b','No saved runs yet'),newEl('p','Adjust a maneuver and use “Save to run log” to keep the settings and the paired results.'));box.append(empty);}
    for(const [i,r] of stored.entries()){
      const row=newEl('div',null,'logitem'),info=newEl('div'),actions=newEl('div',null,'logactions');
      const item=list.find(v=>v.id===r.case_id)||r.encounter;
      info.append(newEl('h3',item?.title||r.case_id),newEl('p',r.mode+' · '+signed(r.spec.turn,0)+'° · '+r.spec.speed+'% speed · +'+r.spec.delay+' min'),newEl('p',new Date(r.created).toLocaleString()+' · closest '+r.summary.closest_nm.toFixed(3)+' NM'));
      const reopen=newEl('button','Open','btn');reopen.onclick=()=>{try{if(r.engine!==E.VERSION)throw Error('This run uses model '+r.engine+'. Its saved results remain in the CSV.');const target=r.encounter?useCase(validate(r.encounter)):item;if(!target)throw Error('Import the original case to reopen this run.');applyCase(target,r);$('logDialog').close();}catch(err){message(err.message);}};
      const del=newEl('button',null,'quieticon');del.innerHTML=icon('trash');del.setAttribute('aria-label','Remove saved run '+(i+1));del.onclick=()=>{const next=stored.filter((_,n)=>n!==i);if(persist(next))showLog();};
      actions.append(reopen,del);row.append(info,actions);box.append(row);
    }
  }
  function save(){const r=runObj();if(originals.has(r.case_id))delete r.encounter;if(persist([r,...stored]))message('Run saved to this browser.');}
  function csv(){
    const keys=['case_id','created','mode','turn_deg','speed_percent','delay_min','closest_nm','hold_closest_nm','delta_nm','time_min','limiting_contact','hold_limiting_contact','progress_delta_nm','engine'];
    const safeCell=v=>{let str=String(v??'');if(typeof v==='string'&&/^[=+@\-\t\r]/.test(str))str="'"+str;return '"'+str.replaceAll('"','""')+'"';};
    const rows=stored.map(r=>[r.case_id,r.created,r.mode,r.spec.turn,r.spec.speed,r.spec.delay,...keys.slice(6,-1).map(k=>r.summary[k]),r.engine]);
    download('crossing-room-run-log.csv',[keys,...rows].map(row=>row.map(safeCell).join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8');
  }
  $('caseSelect').onchange=e=>{if(e.target.value===':import'){e.target.value=c.encounter.id;stop();$('importError').textContent='';$('fileInput').value='';$('importDialog').showModal();}else applyCase(list.find(v=>v.id===e.target.value));};
  document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{const p=b.dataset.preset;spec={turn:p==='turn'?20:0,speed:p==='slow'?70:100,delay:spec.delay};recompute();});
  for(const k of ['turn','speed','delay'])$(k).oninput=()=>{spec[k]=Number($(k).value);recompute();};
  $('resetBtn').onclick=()=>{spec={turn:20,speed:100,delay:0};mode='forecast';recompute();};
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;recompute();});
  $('playBtn').onclick=play;$('playRange').oninput=()=>{stop();clock=Number($('playRange').value);paintClock();};
  $('rateBtn').onclick=()=>{const rates=[10,30,60,120];rate=rates[(rates.indexOf(rate)+1)%rates.length];txt('rateBtn',rate+'×');};
  $('profileRange').oninput=()=>{inspect=Number($('profileRange').value);readProfile();};
  $('zoomIn').onclick=()=>map.zoom(1.4);$('zoomOut').onclick=()=>map.zoom(1/1.4);$('fitBtn').onclick=()=>map.fit();
  function setLayers(open){$('layerPanel').hidden=!open;$('layersBtn').setAttribute('aria-expanded',String(open));}
  $('layersBtn').onclick=()=>setLayers($('layerPanel').hidden);document.addEventListener('click',e=>{if(!e.target.closest('.layerwrap'))setLayers(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('layerPanel').hidden){setLayers(false);$('layersBtn').focus();}});
  document.querySelectorAll('[data-layer]').forEach(inp=>inp.onchange=()=>map.layer(inp.dataset.layer,inp.checked));
  $('exportBtn').onclick=()=>{const r=runObj();download(r.case_id+'-run.json',JSON.stringify(r,null,2),'application/json');message('Run exported with inputs, model settings and results.');};
  $('saveBtn').onclick=save;$('logBtn').onclick=()=>{stop();showLog();$('logDialog').showModal();};$('csvBtn').onclick=csv;
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
  $('templateBtn').onclick=()=>download(c.encounter.id+'-case.json',JSON.stringify(c.encounter,null,2),'application/json');
  $('fileInput').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>4e6)throw Error('Choose a JSON file under 4 MB.');const value=JSON.parse(await file.text()),run=value.schema===schema?value:null;
    if(run&&(run.engine!==E.VERSION||!E.MODES.includes(run.mode)||!run.spec||!['turn','speed','delay'].every(k=>Number.isFinite(run.spec[k]))))throw Error('Check the run model version and maneuver settings.');
    const entry=validate(run?run.encounter:value);E.prepare(entry);const item=useCase(entry);applyCase(item,run||{});$('importDialog').close();message(run?'Exported run reopened.':'Encounter loaded in this browser.');
  }catch(err){txt('importError',err.message);}};
  new ResizeObserver(()=>{if(c&&pair)readProfile();}).observe($('profileCanvas'));
  window.addEventListener('pagehide',stop);
  try{
    if(!list.length)throw Error('The encounter data could not be loaded. Reload the page to try again.');
    txt('modelVersion',E.VERSION);updateLibrary();readStore();
    const params=new URLSearchParams(location.search);
    const item=list.find(x=>x.id===params.get('case'))||list[0];
    applyCase(item,{mode:params.get('mode'),spec:{turn:params.has('turn')&&Number.isFinite(Number(params.get('turn')))?Number(params.get('turn')):20,speed:Number(params.get('speed'))||100,delay:Number(params.get('delay'))||0}});
    document.fonts?.ready.then(()=>{map.draw();readProfile();});
  }catch(err){$('error').hidden=false;txt('error',err.message);$('workspace').hidden=true;console.error(err);}
})();
