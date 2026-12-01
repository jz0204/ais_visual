(() => {
  'use strict';
  const $=id=>document.getElementById(id),M=TrafficModel;
  const icons={
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    moon:'<path d="M20.5 14.5A9 9 0 0 1 9.5 3.4 9 9 0 1 0 20.5 14.5Z"/>',
    history:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',radio:'<circle cx="12" cy="12" r="1.5"/><path d="M8 8a5.6 5.6 0 0 0 0 8m8-8a5.6 5.6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
    search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',chevron:'<path d="m6 9 6 6 6-6"/>',vessel:'<path d="m12 3 7 9-2 8H7l-2-8Z"/><path d="M12 7v6"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',
    x:'<path d="m6 6 12 12M18 6 6 18"/>',fit:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',layers:'<path d="m3 8 9-5 9 5-9 5Zm0 5 9 5 9-5m-18 5 9 5 9-5"/>',ruler:'<path d="m3 15 12-12 6 6L9 21Zm6-6 2 2m2-6 2 2M5 13l2 2"/>',reset:'<path d="M4 10a8 8 0 1 1 1 8m-1-8V4m0 6h6"/>',
    radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="m12 12 7-7"/>',book:'<path d="M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4ZM12 6v15"/>',arrow:'<path d="M6 18 18 6m-10 0h10v10"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.2"/>',upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',focus:'<circle cx="12" cy="12" r="6"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>',
    play:'<path d="m7 4 13 8-13 8Z"/>',pause:'<path d="M7 5h3v14H7Zm7 0h3v14h-3Z"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18"/>',refresh:'<path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/>'
  };
  const icon=key=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">'+(icons[key]||'')+'</svg>';
  document.querySelectorAll('[data-i]').forEach(el=>{el.innerHTML=icon(el.dataset.i);});
  const text=(tag,content,className)=>{const e=document.createElement(tag);e.textContent=content;if(className)e.className=className;return e;};
  const utc=(t,short=false)=>Number.isFinite(t)?new Date(t*1000).toISOString().slice(11,short?16:19):'—';
  const date=t=>new Date(t*1000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const age=s=>s<60?Math.max(0,Math.floor(s))+' s':s<3600?Math.floor(s/60)+' min':Math.floor(s/3600)+' h';
  const form=(s,unit,dec=0)=>Number.isFinite(s)?s.toFixed(dec)+unit:'—';
  const now=()=>Date.now()/1000;
  const enabled=new Set(M.TYPES.map(t=>t.id));
  const places={
    sf:[
      ['San Francisco Bay','California, United States',[-122.546,37.734,-122.259,37.898]],
      ['Golden Gate','San Francisco Bay entrance',[-122.556,37.788,-122.406,37.86]],
      ['Port of Oakland','Inner and outer harbors',[-122.355,37.765,-122.248,37.825]],
      ['San Pablo Bay','Northern San Francisco Bay',[-122.516,37.982,-122.220,38.136]],
      ['Carquinez Strait','Crockett to Benicia',[-122.266,38.016,-122.097,38.106]],
      ['South Bay','Alameda to Redwood City',[-122.409,37.505,-122.115,37.785]]
    ],
    tx:[
      ['Galveston Harbor','Bolivar Roads · Gulf of Mexico',[-94.87,29.25,-94.64,29.42]],
      ['Texas City','Industrial harbor and turning basin',[-94.967,29.349,-94.852,29.422]],
      ['Houston Ship Channel','Upper channel and turning basin',[-95.313,29.692,-95.022,29.781]],
      ['Galveston Bay','Houston Ship Channel to the Gulf',[-95.08,29.287,-94.702,29.735]],
      ['Gulf approaches','Galveston Bay entrance and offshore traffic',[-94.809,28.987,-94.45,29.381]]
    ],
    fi:[
      ['Gulf of Finland','Helsinki–Tallinn approaches',[23.88,59.49,25.81,60.24]],
      ['Port of Helsinki','South and West harbors',[24.84,60.115,25.040,60.185]],
      ['Vuosaari Harbour','Eastern Helsinki',[25.119,60.173,25.259,60.249]],
      ['Turku archipelago','Southwest Finland',[21.33,59.945,22.375,60.488]],
      ['Gulf of Bothnia','Finland and Sweden',[16.66,60.25,25.73,65.91]],
      ['Northern Baltic','Finnish AIS receiving area',[18.1,58.53,29.04,65.90]]
    ]
  };
  const archives={
    sf16:['archive-fleet-2023-06-16.js','noaa-sf-bay-20230616'],
    sf17:['archive-fleet-2023-06-17.js','noaa-sf-bay-20230617'],
    tx15:['archive-fleet-galveston-15.js','noaa-galveston-20230615'],
    tx16:['archive-fleet-galveston-16.js','noaa-galveston-20230616'],
    tx17:['archive-fleet-galveston-17.js','noaa-galveston-20230617'],
    helsinki:['archive-fleet-helsinki.js','digitraffic-helsinki-20210504']
  };
  const store=new Map(),requests=new Map(),live=new M.LiveHistory();
  const state={mode:'archive',key:'sf15',area:'sf',place:0,t:0,playing:false,speed:30,archive:null,frames:[],shown:[],id:null,follow:false,viewOnly:false,session:false,sessionT:0,request:null,lastAttempt:0,liveError:'',warn:'',seq:0,panel:null,gap:false};
  const cameras={archive:null,live:null};
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let chart,watch,animation=0,clockStart=0,clockTime=0,lastReadout=-Infinity;
  let viewQueued=false,histWidth=0,histPosition=-1,histColors={},noticeType='',archivesBusy=false;

  function syncSwatches(){
    for(const type of M.TYPES)document.documentElement.style.setProperty('--vessel-'+type.id,chart.vesselColor(type.id));
  }
  function applyStyle(style,remember=false){
    style=style==='night'?'night':'day';
    document.documentElement.dataset.chartStyle=style;
    chart.setStyle(style);
    const night=style==='night';
    $('styleBtn').setAttribute('aria-pressed',String(night));
    $('styleBtn').title=night?'Switch to daylight chart':'Switch to night chart';
    $('styleLabel').textContent=night?'Night chart':'Day chart';
    $('styleIcon').innerHTML=icon(night?'moon':'sun');
    const css=getComputedStyle(document.documentElement);
    histColors={past:css.getPropertyValue('--hist-past').trim()||(night?'#d4a36c':'#b96d39'),
      future:css.getPropertyValue('--hist-future').trim()||(night?'#597a80':'#8caeaa')};
    syncSwatches();histPosition=-1;drawHist();
    if(remember)try{localStorage.setItem('crossing-room.chart-style',style);}catch{}
  }
  function wantsAutoReplay(){
    if(motion.matches||document.hidden)return false;
    try{return sessionStorage.getItem('crossing-room.auto-replay')!=='off';}catch{return true;}
  }
  function closePanel(){
    if(!state.panel)return;
    document.getElementById(state.panel).hidden=true;
    document.querySelector('[aria-controls="'+state.panel+'"]')?.setAttribute('aria-expanded','false');state.panel=null;
  }
  function openPanel(id){
    const same=state.panel===id;closePanel();if(same)return;
    $(id).hidden=false;state.panel=id;document.querySelector('[aria-controls="'+id+'"]')?.setAttribute('aria-expanded','true');
  }
  function hideNotice(type){if(type&&noticeType!==type)return;$('notice').hidden=true;noticeType='';$('noticeAction').onclick=null;}
  function notice(message,type='',action,handler){
    $('noticeText').textContent=message;$('notice').hidden=false;noticeType=type;
    $('noticeAction').hidden=!action;$('noticeAction').textContent=action||'';$('noticeAction').onclick=handler||null;
  }
  function sourceCredit(){
    const src=state.mode==='live'?'Fintraffic / Digitraffic · CC BY 4.0':state.key==='helsinki'?'Bhattacharya et al. / Fintraffic · CC BY 4.0':state.key==='local'?'Local AIS CSV':'USCG / NOAA';
    $('creditText').textContent=src+'  ·  Map sources';
    let osm=$('osmCredit');
    if(chart.layers.street&&!osm){osm=text('a','© OpenStreetMap contributors');osm.id='osmCredit';osm.href='https://www.openstreetmap.org/copyright';osm.target='_blank';osm.rel='noopener';$('creditBtn').after(osm);}
    if(osm)osm.hidden=!chart.layers.street;
  }
  function areaList(){
    if(state.area==='local')return [[state.archive.data.title,'Local AIS archive',state.archive.data.extent]];
    return places[state.area];
  }
  function showArea(index,fit=true,travel=false){
    const list=areaList(),p=list[index]||list[0];state.place=list.indexOf(p);
    $('regionName').textContent=p[0];$('regionContext').textContent=p[1];
    $('recordingRegionField').hidden=state.mode!=='archive';
    $('recordingRegion').value=state.area;
    $('importedRegion').hidden=state.area!=='local';
    $('regionOptions').replaceChildren(...list.map((a,i)=>{const b=text('button',a[0],'panel-row');b.setAttribute('aria-current',String(i===state.place));b.onclick=()=>{showArea(i,true,true);closePanel();};return b;}));
    if(fit){state.follow=false;chart.fit(p[2],15,travel);}
  }
  function fitData(){
    state.follow=false;
    if(state.mode==='live')chart.fit(M.boundsFor(state.frames)||places.fi[5][2],12);
    else chart.fit(state.archive.data.extent,14);
    closePanel();
  }
  function scheduleView(){
    if(viewQueued)return;viewQueued=true;
    requestAnimationFrame(()=>{viewQueued=false;updateCount();watch?.refreshView();if(state.panel==='searchPanel')search();});
  }
  function updateCount(){
    const bounds=chart.map.getBounds();const visible=state.shown.filter(f=>bounds.contains([f.lat,f.lon]));$('visibleCount').textContent=visible.length.toLocaleString();$('movingCount').textContent=visible.filter(f=>f.sog>=1).length.toLocaleString();
  }
  function sourceStatus(){
    const isLive=state.mode==='live';$('modeTag').textContent=isLive?(state.session?'SESSION REPLAY':state.liveError?'FEED INTERRUPTED':!live.updated?'CONNECTING':now()-live.updated>300?'DELAYED AIS':'LIVE AIS RECEIVER'):'AIS ARCHIVE';
    $('sourceLamp').className='lamp'+(isLive?(!live.updated||state.liveError||state.session||now()-live.updated>300?' wait':' live'):'');
  }
  function drawHist(){
    if(!state.archive||state.mode!=='archive')return;
    const c=$('histogram'),w=c.clientWidth||c.parentElement.clientWidth,h=24;
    if(!w)return;
    const dpr=Math.min(devicePixelRatio||1,2),a=state.archive,bins=a.bins;
    const played=M.clamp((state.t-a.start)/Math.max(1,a.end-a.start),0,1)*w;
    if(histWidth===w&&c.width===Math.round(w*dpr)&&histPosition===Math.floor(played))return;
    if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
    const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const max=Math.max(...bins,1),bw=w/bins.length;
    for(let i=0;i<bins.length;i++){
      const left=i*bw,bar=Math.max(1,bw-1.1),bh=bins[i]/max*(h-2);
      ctx.fillStyle=histColors.future;ctx.fillRect(left,h-bh,bar,bh);
      if(left<played){ctx.fillStyle=histColors.past;ctx.fillRect(left,h-bh,Math.min(bar,played-left),bh);}
    }
    histWidth=w;histPosition=Math.floor(played);
  }
  function histogramTip(event){
    if(event.pointerType==='touch'||state.mode!=='archive')return;
    const a=state.archive,rect=$('timeRange').getBoundingClientRect();if(!rect.width)return;
    const fraction=M.clamp((event.clientX-rect.left)/rect.width,0,1);
    const bin=Math.min(a.bins.length-1,Math.floor(fraction*a.bins.length));
    const tip=$('histTip');tip.hidden=false;
    const width=(a.end-a.start)/a.bins.length,short=width>=300;
    const first=a.start+bin*width,next=a.start+(bin+1)*width;
    const label=time=>utc(short?Math.round(time/60)*60:Math.round(time),short);
    const endLabel=bin===a.bins.length-1&&a.end-a.start===86399?'24:00':label(next);
    tip.textContent=label(first)+'–'+endLabel+' UTC · '+a.bins[bin].toLocaleString()+' AIS fixes';
    const half=Math.min(rect.width/2,tip.offsetWidth/2);
    tip.style.left=M.clamp(fraction*rect.width,half,rect.width-half)+'px';
  }
  function timeControls(){
    const a=state.archive,allDay=a.end-a.start>=86300&&a.end-a.start<86401;
    $('scrub').min=String(a.start);$('scrub').max=String(a.end);$('scrub').disabled=a.end<=a.start;
    const tickLabels=Array.from({length:5},(_,i)=>{if(allDay&&i===4)return '24:00';const v=a.start+(a.end-a.start)*i/4;return a.end-a.start>86400?new Date(v*1000).toISOString().slice(5,10):utc(Math.round(v/60)*60,true);});
    $('ticks').replaceChildren(...tickLabels.map(t=>text('span',t)));histPosition=-1;drawHist();
  }
  function archiveClock(){
    if(!state.archive)return;
    const a=state.archive;
    $('clock').textContent=utc(state.t);$('clock').title=date(state.t)+' UTC';$('scrub').value=String(Math.round(state.t));
    $('scrub').setAttribute('aria-valuetext',date(state.t)+' '+utc(state.t)+' UTC');
    $('timeRange').style.setProperty('--pct',(100*M.clamp((state.t-a.start)/Math.max(1,a.end-a.start),0,1)).toFixed(3)+'%');
    drawHist();
    const t=state.t-a.start,gap=(a.data.coverageGaps||[]).find(([before,after])=>t>before&&t<after);
    if(gap&&!state.gap){notice('Archive coverage gap from '+utc(a.start+gap[0])+' to '+utc(a.start+gap[1])+' UTC.','gap','Next report',()=>{setCursor(a.start+gap[1]);});}
    if(!gap&&state.gap)hideNotice('gap');state.gap=!!gap;
  }
  function liveClock(){
    const fresh=live.updated?now()-live.updated:Infinity;
    $('liveBadge').textContent=state.session?'SESSION REPLAY':state.liveError?'FEED INTERRUPTED':!live.updated?'LIVE AIS':fresh>300?'DELAYED FEED':'LAST FEED UPDATE';
    $('liveTime').textContent=state.session?utc(state.sessionT)+' UTC':live.updated?utc(live.updated)+' UTC':state.liveError?'Feed unavailable':'Connecting…';
    $('liveTime').title=live.updated?date(state.session?state.sessionT:live.updated)+' UTC':'';
    let s=state.liveError?state.liveError:!live.updated?'Requesting AIS positions from Fintraffic.':state.session?'Replaying reports received in this browser session.':fresh>300?'Last published '+date(live.updated)+' at '+utc(live.updated)+' UTC.':'Updated '+age(fresh)+' ago. Refreshes every minute.';
    if(live.updated&&!state.session&&!state.liveError)s+='  '+state.frames.length+' recent reports in coverage.';
    if(state.warn)s+=' '+state.warn;
    $('liveStatus').textContent=s;
    $('refreshLive').disabled=!!state.request||(now()-state.lastAttempt<60&&!!state.lastAttempt);
    const canRewind=live.sampleCount>1&&live.updated>live.start;
    $('sessionScrub').hidden=!canRewind;$('backLive').hidden=!state.session;
    if(canRewind){$('sessionTime').min=String(live.start);$('sessionTime').max=String(live.updated);$('sessionTime').value=String(state.session?state.sessionT:live.updated);$('sessionTime').setAttribute('aria-valuetext',utc(Number($('sessionTime').value))+' UTC');}
    sourceStatus();
  }
  function updateFrames(animationTime){
    if(!chart)return;
    const inPlayback=Number.isFinite(animationTime);
    const syncUI=!inPlayback||animationTime-lastReadout>=135;
    let vessels,options,t;
    if(state.mode==='archive'){
      if(!state.archive)return;
      vessels=state.archive.data.vessels;options=state.archive.options;t=state.t;
    }else{
      vessels=live.vessels.values();t=state.session?state.sessionT:live.updated;
      options={offset:0,gap:300,maxSpeed:65,hold:1800,interpolate:false};
    }
    const frames=[],shown=[],movingOnly=$('onlyMoving').checked;
    let selected=null;
    for(const vessel of vessels){
      const f=M.sample(vessel,t,options);if(!f)continue;
      frames.push(f);
      if(!enabled.has(f.group)||(movingOnly&&!(f.sog>=1)))continue;
      shown.push(f);if(f.id===state.id)selected=f;
    }
    state.frames=frames;state.shown=shown;
    if(syncUI&&watch?.active){
      const archive=state.mode==='archive';
      watch.update({source:archive?state.archive:live,archive,time:archive||state.session?t:now(),offset:options.offset,
        byId:archive?state.archive.byId:live.vessels,types:enabled,movingOnly},!inPlayback);
    }
    if(!selected||!$('passToggle').checked)chart.pass=null;
    else if(syncUI)chart.pass=M.closestPass(selected,frames);
    if(selected&&state.follow)chart.follow(selected);
    chart.setFrames(shown,t,options,state.id,animationTime);
    if(!syncUI)return;
    if(inPlayback)lastReadout=animationTime;
    updateCount();updateDetail(selected);
    if(state.mode==='archive')archiveClock();else liveClock();
    if(state.panel==='searchPanel'&&!inPlayback)search();
  }
  function setCursor(t){
    state.t=M.clamp(t,state.archive.start,state.archive.end);clockTime=state.t;clockStart=performance.now();updateFrames();
  }
  function setPlay(on){
    state.playing=on;clockTime=state.t;clockStart=performance.now();lastReadout=-Infinity;
    $('timeline').dataset.playing=String(on);
    $('replayStatus').textContent=on?'REPLAYING':'REPLAY PAUSED';
    $('playBtn').setAttribute('aria-label',on?'Pause archive':'Play archive');$('playBtn').title=on?'Pause archive':'Play archive';
    $('playBtn').innerHTML=icon(on?'pause':'play');
    if(animation){cancelAnimationFrame(animation);animation=0;}
    if(on)animation=requestAnimationFrame(tick);
  }
  function tick(timestamp){
    if(!state.playing||state.mode!=='archive')return;
    state.t=Math.min(state.archive.end,clockTime+Math.max(0,timestamp-clockStart)*state.speed/1000);
    updateFrames(timestamp);
    if(state.t>=state.archive.end){setPlay(false);archiveClock();return;}
    animation=requestAnimationFrame(tick);
  }
  function clearVessel(){state.id=null;state.follow=false;chart.pass=null;$('details').hidden=true;$('passToggle').checked=false;}
  function showVessel(frame){if(!frame){closePanel();return;}hideNotice('point');closePanel();state.id=frame.id;state.follow=false;$('passToggle').checked=false;updateFrames();}
  function updateDetail(f){
    if(!state.id){$('details').hidden=true;return;}
    const v=f?.v||(state.mode==='archive'?state.archive?.byId.get(state.id):live.vessels.get(state.id));
    if(!v){clearVessel();return;}
    $('details').hidden=false;$('detailName').textContent=v.name||v.id;$('detailId').textContent='MMSI '+v.id;
    const group=M.byId[v.group||M.category(v.type)];$('detailClass').textContent=(v.typeName||group.label).toUpperCase();$('detailDot').style.backgroundColor='var(--vessel-'+group.id+')';
    $('detailSpeed').textContent=(f?.sog===102.2&&v.sogAtLeast?'≥ ':'')+form(f?.sog,' kn',1);$('detailCourse').textContent=form(f?.cog,'°',1);
    const rows=[['Position',f?f.kind:'Outside current view time']];
    if(f){rows.push(['Last AIS report',date(f.ts)+' '+utc(f.ts)+' UTC'],['Report age',age((state.mode==='live'&&!state.session?now():state.mode==='archive'?state.t:state.sessionT)-f.ts)],['Coordinates',f.lat.toFixed(4)+'°, '+f.lon.toFixed(4)+'°'],['True heading',form(f.heading,'°')]);}
    let draft=v.draft;
    if(state.mode==='archive'&&v.draftHistory){const i=M.upper(v.draftHistory,state.t-state.archive.start)-1;if(i>=0)draft=v.draftHistory[i][1];}
    if(v.length||v.width)rows.push(['Length × beam',form(v.length,' m')+' × '+form(v.width,' m')]);
    if(draft!=null)rows.push(['Draught',form(draft,' m',1)]);else if(v.draftAtLeast)rows.push(['Draught','≥ '+form(v.draftAtLeast,' m',1)]);if(v.callsign)rows.push(['Call sign',v.callsign]);if(v.destination)rows.push(['Reported destination',v.destination]);
    $('detailRows').replaceChildren(...rows.flatMap(([k,val])=>[text('dt',k),text('dd',val)]));
    $('followBtn').setAttribute('aria-pressed',String(state.follow));$('followBtn').querySelector('span').textContent=state.follow?'Following vessel':'Follow vessel';$('followBtn').disabled=!f;
    $('passResult').hidden=!$('passToggle').checked;
    if($('passToggle').checked){
      const p=chart.pass;
      $('passResult').textContent=(p?p.target.name+' · '+p.distance.toFixed(2)+' nm in '+p.minutes.toFixed(1)+' min.':'No qualifying approaching contact.')+' Constant speed and course, 30-minute horizon, contacts within 20 nm.';
    }
  }
  function setModeControls(){
    const a=state.mode==='archive';
    $('archiveMode').setAttribute('aria-pressed',String(a));$('liveMode').setAttribute('aria-pressed',String(!a));
    $('historyControls').hidden=!a;$('timeRange').hidden=!a;$('liveControls').hidden=a;$('liveSession').hidden=a;$('densityOption').hidden=!a;
    sourceStatus();sourceCredit();
  }
  function configureArchive(key,a,forceArea=false){
    const area=key==='helsinki'?'fi':key==='local'?'local':key.startsWith('tx')?'tx':'sf';
    const sameArea=state.area===area;state.area=area;state.key=key;state.archive=a;state.t=a.initial;state.gap=false;
    $('archiveDay').value=key;
    clearVessel();hideNotice();setPlay(false);closePanel();setModeControls();
    const place=key==='local'?0:sameArea&&!forceArea?state.place:0;showArea(place,!sameArea||forceArea||key==='local');
    chart.setDensity(a.density);timeControls();updateFrames();
  }
  function getArchive(key){
    if(store.has(key))return Promise.resolve(store.get(key));
    if(requests.has(key))return requests.get(key);
    const spec=archives[key];
    if(!spec)return Promise.reject(Error('Unknown AIS archive.'));
    const request=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src=spec[0];
      script.onload=()=>{try{
        if(globalThis.CR_ARCHIVE?.id!==spec[1])throw Error('Unexpected archive content.');
        const parsed=M.prepareArchive(globalThis.CR_ARCHIVE);
        // Keep the opening archive, local imports and one additional decoded recording.
        for(const cached of store.keys())if(cached!=='sf15'&&cached!=='local')store.delete(cached);
        store.set(key,parsed);resolve(parsed);
      }catch(e){reject(e);}finally{script.remove();requests.delete(key);}};
      script.onerror=()=>{script.remove();requests.delete(key);reject(Error('This archive could not be loaded.'));};
      document.head.append(script);
    });
    requests.set(key,request);return request;
  }
  async function chooseArchive(key){
    if(key==='import'){$('archiveDay').value=state.key;openImport();return;}
    const seq=++state.seq;archivesBusy=true;setPlay(false);$('playBtn').disabled=true;
    try{const a=await getArchive(key);if(state.mode==='archive'&&seq===state.seq)configureArchive(key,a);}
    catch(e){if(seq===state.seq){$('archiveDay').value=state.key;$('recordingRegion').value=state.area;notice(e.message,'archive','Retry',()=>chooseArchive(key));}}
    finally{if(seq===state.seq){archivesBusy=false;$('playBtn').disabled=false;}}
  }
  function switchMode(mode){
    if(mode===state.mode)return;
    const previous=state.mode,center=chart.map.getCenter();
    cameras[previous]={key:state.key,t:state.t,place:state.place,center,zoom:chart.map.getZoom()};
    state.seq++;chart.markReports([]);
    setPlay(false);archivesBusy=false;$('playBtn').disabled=false;clearVessel();hideNotice();closePanel();
    chart.setMeasure(false);$('rulerBtn').setAttribute('aria-pressed','false');state.mode=mode;
    if(mode==='archive'){
      configureArchive(state.key,state.archive,true);const saved=cameras.archive;
      if(saved&&saved.key===state.key){showArea(saved.place,false);chart.map.setView(saved.center,saved.zoom,{animate:false});setCursor(saved.t);}
      return;
    }
    state.area='fi';state.place=0;state.session=false;chart.setDensity([]);const saved=cameras.live;showArea(saved?.place||0,!saved);
    if(saved)chart.map.setView(saved.center,saved.zoom,{animate:false});setModeControls();updateFrames();refreshLive();
  }
  async function refreshLive(){
    if(state.mode!=='live'||state.request||document.hidden)return;
    if(now()-state.lastAttempt<60){liveClock();return;}
    const controller=new AbortController();state.request=controller;state.lastAttempt=now();liveClock();
    try{
      const data=await CR_LIVE.fetchFleet({signal:controller.signal});
      if(controller.signal.aborted)return;
      const arrivals=live.ingest(data,now());
      if(state.mode==='live'&&!state.session)chart.markReports(arrivals);state.liveError='';state.warn=data.warning||'';
      if(!live.updated)throw Error('The feed did not supply a report time.');
      if(state.session)state.sessionT=Math.max(live.start,state.sessionT);
      hideNotice('live');
    }catch(e){
      if(controller.signal.aborted)return;
      state.liveError=(live.updated?'Showing the last received feed. ':'')+(e.message||'Fintraffic is unavailable.')+' Retrying every minute.';
      if(state.mode==='live')notice(live.updated?'Live refresh failed. The map shows the last received positions.':'Fintraffic is unreachable. Historical replays are available.','live');
    }finally{if(state.request===controller){state.request=null;updateFrames();}}
  }
  function search(){
    const term=$('searchInput').value.trim().toLowerCase(),active=new Map(state.frames.map(f=>[f.id,f]));
    const source=state.mode==='archive'?state.archive.data.vessels:[...live.vessels.values()];
    const list=[];
    for(const v of source){const f=active.get(v.id),inMap=f&&chart.inView(f);
      if(state.viewOnly&&!term&&(!inMap||!enabled.has(v.group)||($('onlyMoving').checked&&!(f.sog>=1))))continue;
      if(term&&!((v.name||'').toLowerCase().includes(term)||v.id.includes(term)||(v.callsign||'').toLowerCase().includes(term)))continue;
      list.push({v,f,inMap,rank:(inMap?0:f?2:4)+(f?.sog>=1?0:1)});
    }
    list.sort((a,b)=>a.rank-b.rank||(a.v.name||a.v.id).localeCompare(b.v.name||b.v.id));
    const first=list.slice(0,55);
    $('searchSummary').textContent=list.length?(state.viewOnly&&!term?'IN VIEW · ':'')+list.length.toLocaleString()+' VESSEL'+(list.length===1?'':'S')+(list.length>first.length?' · FIRST '+first.length:''):'No matching vessels';
    $('searchResults').replaceChildren(...first.map(({v,f,inMap})=>{
      const b=document.createElement('button');b.type='button';b.className='result';
      const dot=text('span','','type-dot');dot.style.backgroundColor='var(--vessel-'+(v.group||M.category(v.type))+')';
      const title=document.createElement('span');title.append(text('strong',v.name||v.id),text('small','MMSI '+v.id));
      b.append(dot,title,text('em',f?(inMap?'In view':'On chart')+' · '+form(f.sog,' kn',1):'Go to report'));
      b.onclick=()=>{enabled.add(v.group||M.category(v.type));if(!(f?.sog>=1))$('onlyMoving').checked=false;syncFilters();
        const stillPresent=state.frames.some(frame=>frame.id===v.id);
        if(!stillPresent&&state.mode==='archive'){setPlay(false);setCursor(state.archive.start+v.points[0][0]);}
        if(!stillPresent&&state.mode==='live'){notice('This vessel has no report within the selected 30-minute display window.','search');closePanel();return;}
        const current=state.frames.find(p=>p.id===v.id);if(current){state.id=v.id;state.follow=false;$('passToggle').checked=false;chart.focus(current,Math.max(chart.map.getZoom(),state.area==='sf'?12.5:10.5),true);closePanel();updateFrames();}
      };return b;
    }));
  }
  function openSearch(viewOnly){
    if(state.panel==='searchPanel')closePanel();
    state.viewOnly=viewOnly;$('searchInput').value='';openPanel('searchPanel');search();$('searchInput').focus();
  }
  function syncFilters(){
    document.querySelectorAll('#typeList input').forEach(el=>{el.checked=enabled.has(el.value);});
    $('legendBtn').style.color=enabled.size!==M.TYPES.length||$('onlyMoving').checked?'var(--amber)':'';
  }
  function buildFilters(){
    for(const t of M.TYPES){
      const label=document.createElement('label');label.className='type-filter';
      const dot=text('span','','type-dot');dot.style.backgroundColor='var(--vessel-'+t.id+')';
      const check=document.createElement('input');check.type='checkbox';check.value=t.id;check.checked=true;
      label.append(dot,text('span',t.label),check);$('typeList').append(label);
      check.onchange=()=>{if(check.checked)enabled.add(t.id);else enabled.delete(t.id);syncFilters();updateFrames();};
    }
  }
  function link(label,url){
    if(!url)return text('span',label);const a=text('a',label);a.href=url;a.rel='noopener';a.target='_blank';return a;
  }
  function openSources(){
    const s=state.mode==='live'?CR_LIVE.source:state.archive.data.source,body=$('sourceBody');body.replaceChildren();
    function para(...nodes){const p=document.createElement('p');p.append(...nodes);body.append(p);}
    body.append(text('h3',state.mode==='live'?'Live AIS traffic':'Historical AIS traffic'));
    para(link(s.name,s.url),' · ',link(s.license,s.licenseUrl));
    if(s.attribution)para(s.attribution);if(s.changes)para(s.changes);
    if(state.mode==='live')para('Reports are fetched once a minute while this map is open. The map shows individual reports no more than 30 minutes older than the provider update. The session timeline replays observations received since opening Live AIS, for up to one hour.');
    else{
      const a=state.archive;para(a.reports.toLocaleString()+' fixes from '+a.data.vessels.length.toLocaleString()+' vessels. '+date(a.start)+' '+utc(a.start)+' through '+date(a.end)+' '+utc(a.end)+' UTC.');
      para('Replay positions interpolate only between plausible pairs of fixes up to '+a.options.gap+' seconds apart. At other times the last report stays visible for up to three minutes. Trails stop at gaps.');
      if(s.rawUrl)para(link('Original source archive ↗',s.rawUrl));
    }
    para('Ship symbols use reported true heading when available, followed by course or observed track direction for moving vessels. A diamond indicates unknown orientation.');
    para('Trails fade with time. Historical symbols turn between valid reports. In Live AIS a brief ring marks receipt of a new fix from the preceding two minutes.');
    body.append(text('h3','Shoreline, depths & chart features'));
    const depthId={sf:'san-francisco',tx:'galveston',fi:'baltic'}[state.area];
    const depth=globalThis.CR_DEPTH?.regions.find(region=>region.id===depthId);
    if(depth)para(link(depth.source.name,depth.source.url),' · ',link(depth.source.license,depth.source.licenseUrl),'. ',depth.description);
    if(state.area==='sf'){para(link(CHART_GEOGRAPHY.source.name,CHART_GEOGRAPHY.source.url),' · ',link('USGS place names',CHART_GEOGRAPHY.source.labelUrl));}
    if(state.area==='tx')for(const src of globalThis.CR_GALVESTON?.sources||[])para(link(src.name,src.url),' · ',src.license);
    const visibleBounds=chart.map.getBounds(),terrainSources=new Map();
    for(const terrain of globalThis.CR_TERRAIN?.regions||[]){
      const [w,s,e,n]=terrain.bounds;
      if(visibleBounds.intersects([[s,w],[n,e]]))terrainSources.set(terrain.source.url,terrain.source.name);
    }
    for(const [url,name] of terrainSources)para('Land hillshade derived from ',link(name,url),'.');
    if(globalThis.CR_ROADS)para(link(CR_ROADS.source.name,CR_ROADS.source.url),' · ',CR_ROADS.source.license||'Public domain');
    for(const src of ATLAS_GEOGRAPHY.sources)para(link(src.name,src.url),' · ',link(src.license,src.license==='CC BY 4.0'?'https://creativecommons.org/licenses/by/4.0/':src.id==='gshhg'?'https://www.gnu.org/licenses/lgpl-3.0.html':null));
    para(link('Natural Earth world land','https://www.naturalearthdata.com/about/terms-of-use/'),' · Public domain');
    para(link('Leaflet','https://leafletjs.com/'),' · BSD-2-Clause. Street map © ',link('OpenStreetMap contributors','https://www.openstreetmap.org/copyright'),'.');
    para('The closest-pass estimate projects constant ground velocity. Displayed depths are relative to the source model’s vertical datum. This is a traffic exploration and research map.');
    closePanel();$('sourcesDialog').showModal();
  }
  function openImport(){closePanel();$('importStatus').textContent='';$('csvFile').value='';$('importDialog').showModal();}
  async function importFile(file){
    if(!file)return;$('importStatus').textContent='Reading '+file.name+'…';$('csvFile').disabled=true;
    try{const raw=await TrafficCSV.read(file),a=M.prepareArchive(raw);store.set('local',a);
      let opt=$('archiveDay').querySelector('[value="local"]');if(!opt){opt=document.createElement('option');opt.value='local';$('archiveDay').insertBefore(opt,$('archiveDay').lastElementChild);}opt.textContent=file.name;
      if(state.mode==='live')switchMode('archive');state.seq++;archivesBusy=false;$('playBtn').disabled=false;configureArchive('local',a,true);$('importDialog').close();
      notice(a.reports.toLocaleString()+' fixes imported from '+raw.vessels.length+' vessels.'+(raw.stats.skipped?' '+raw.stats.skipped+' invalid rows skipped.':''),'import');
    }catch(e){$('importStatus').textContent=e.message||'Could not read this CSV.';}finally{$('csvFile').disabled=false;}
  }
  function wire(){
    $('archiveMode').onclick=()=>switchMode('archive');$('liveMode').onclick=()=>switchMode('live');
    $('styleBtn').onclick=()=>applyStyle(chart.style==='day'?'night':'day',true);
    $('archiveDay').onchange=e=>chooseArchive(e.target.value);
    $('recordingRegion').onchange=e=>{
      const region=e.target.value;
      const day=/^(?:sf|tx)(1[567])$/.exec(state.key)?.[1]||'15';
      closePanel();chooseArchive(region==='fi'?'helsinki':region==='local'?'local':region+day);
    };
    $('speed').onchange=e=>{
      const instant=performance.now();
      if(state.playing){state.t=Math.min(state.archive.end,clockTime+(instant-clockStart)*state.speed/1000);clockTime=state.t;clockStart=instant;}
      state.speed=Number(e.target.value);
    };
    $('playBtn').onclick=()=>{
      if(archivesBusy)return;
      if(!state.playing&&state.t>=state.archive.end)setCursor(state.archive.start);
      setPlay(!state.playing);
      try{sessionStorage.setItem('crossing-room.auto-replay',state.playing?'on':'off');}catch{}
    };
    $('timeRange').addEventListener('pointermove',histogramTip);
    $('timeRange').addEventListener('pointerleave',()=>{$('histTip').hidden=true;});
    $('scrub').oninput=e=>{setPlay(false);setCursor(+e.target.value);};
    $('refreshLive').onclick=refreshLive;
    $('sessionTime').oninput=e=>{state.session=+e.target.value<live.updated;chart.markReports([]);state.sessionT=+e.target.value;updateFrames();};
    $('backLive').onclick=()=>{state.session=false;updateFrames();};
    $('regionBtn').onclick=()=>openPanel('regionPanel');$('fitCoverage').onclick=fitData;
    $('legendBtn').onclick=()=>openPanel('legendPanel');$('layerBtn').onclick=()=>openPanel('layerPanel');$('menuBtn').onclick=()=>openPanel('menuPanel');
    $('fleetBtn').onclick=()=>openSearch(true);$('searchBtn').onclick=()=>openSearch(false);$('searchInput').oninput=search;
    $('creditBtn').onclick=openSources;$('sourcesBtn').onclick=openSources;$('importBtn').onclick=openImport;
    $('csvFile').onchange=e=>importFile(e.target.files[0]);
    document.querySelectorAll('[data-dialog-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
    document.querySelectorAll('[data-close]').forEach(b=>b.onclick=closePanel);
    $('noticeDismiss').onclick=()=>hideNotice();
    $('onlyMoving').onchange=()=>{syncFilters();updateFrames();};
    $('clearFilters').onclick=()=>{M.TYPES.forEach(t=>enabled.add(t.id));$('onlyMoving').checked=false;syncFilters();updateFrames();};
    $('zoomIn').onclick=()=>chart.map.zoomIn(.75);$('zoomOut').onclick=()=>chart.map.zoomOut(.75);$('homeView').onclick=()=>showArea(state.place,true,true);
    $('rulerBtn').onclick=()=>{const on=!chart.measure;closePanel();chart.setMeasure(on);$('rulerBtn').setAttribute('aria-pressed',String(on));
      if(on)notice('Select two points on the map to measure distance and bearing.','ruler');else hideNotice('ruler');};
    document.querySelectorAll('[data-layer]').forEach(b=>b.onchange=()=>{chart.setLayer(b.dataset.layer,b.checked);syncSwatches();$('depthKey').hidden=!chart.layers.depth||chart.layers.street;sourceCredit();});
    $('trailLength').onchange=e=>{chart.trailLength=Number(e.target.value);chart.tracesDirty=true;chart.invalidate(false);};
    $('closeDetail').onclick=()=>{clearVessel();updateFrames();};
    $('followBtn').onclick=()=>{
      state.follow=!state.follow;const selected=state.shown.find(f=>f.id===state.id);
      if(state.follow&&selected){chart.lastFollow=performance.now();chart.focus(selected,undefined,true);}
      updateFrames();
    };
    $('passToggle').onchange=updateFrames;
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'){closePanel();if(chart.measure){chart.setMeasure(false);$('rulerBtn').setAttribute('aria-pressed','false');hideNotice('ruler');}else if(!$('details').hidden){clearVessel();updateFrames();}return;}
      if(e.target.matches('input,select,textarea')||document.querySelector('dialog[open]'))return;
      if(e.key==='/'){e.preventDefault();openSearch(false);}
      if(e.key===' '&&state.mode==='archive'&&(e.target===chart.el||e.target===document.body)){e.preventDefault();$('playBtn').click();}
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden){setPlay(false);chart.markReports([]);}else if(state.mode==='live'){refreshLive();}});
    const changeMotion=()=>{
      chart.reduced=motion.matches;
      if(motion.matches){setPlay(false);chart.markReports([]);chart.map.stop();chart.invalidate(false);}
    };
    if(motion.addEventListener)motion.addEventListener('change',changeMotion);
    else motion.addListener?.(changeMotion);
    window.addEventListener('resize',()=>{chart.map.invalidateSize();if(state.mode==='archive')drawHist();});
    setInterval(()=>{
      if(state.mode!=='live'||document.hidden)return;
      liveClock();
      if(watch?.active&&!state.session&&now()-(watch.result?.time||0)>=8)updateFrames();
      if(now()-state.lastAttempt>=60)refreshLive();
    },1000);
  }
  function init(){
    chart=new TrafficChart('fleetMap',{
      watchSelect:key=>watch.choose(key),
      view:scheduleView,drag:()=>{state.follow=false;if(state.id)updateDetail(state.shown.find(f=>f.id===state.id));},select:showVessel,
      hover:(mark,point)=>{const tip=$('mapTip');tip.hidden=!mark;if(!mark)return;tip.textContent=mark.f.name+' · '+form(mark.f.sog,' kn',1);
        tip.style.left=M.clamp(point.x+13,4,chart.el.clientWidth-tip.offsetWidth-5)+'px';tip.style.top=M.clamp(point.y+14,4,chart.el.clientHeight-30)+'px';},
      inspect:(ll,d)=>{if(!state.gap&&!chart.measure&&noticeType!=='live')notice(M.coordinate(ll.lat,true)+'  '+M.coordinate(ll.lng,false)+(d?' · Model depth '+d.metres.toFixed(1)+' m below '+d.datum:''),'point');},
      coord:(ll,d)=>{const coord=ll||chart.map.getCenter();$('coords').textContent=M.coordinate(coord.lat,true)+'   '+M.coordinate(coord.lng,false);$('depthRead').textContent=d?'Depth '+d.metres.toFixed(1)+' m '+d.datum:'';},
      scale:px=>{const opts=[.01,.02,.05,.1,.2,.5,1,2,5,10,20,50,100,200,500];const dist=opts.find(a=>a*px>=35)||500;$('scaleLabel').textContent=dist+' nm';$('scaleLine').style.width=Math.max(7,Math.min(82,dist*px))+'px';
        if(!$('coords').textContent){const pos=chart.map.getCenter();$('coords').textContent=M.coordinate(pos.lat,true)+'   '+M.coordinate(pos.lng,false);}},
      tilesError:()=>{const el=document.querySelector('[data-layer="street"]');el.checked=false;chart.setLayer('street',false);syncSwatches();sourceCredit();notice('Street tiles are unavailable. Showing the offline marine chart.','tiles');},
      measured:(distance,bearing)=>notice(distance==null?'Select the second point.':distance.toFixed(2)+' nautical miles · bearing '+Math.round(bearing)+'° true. Select another point to start again.','ruler')
    });
    watch=new FleetWatchPanel(chart,{update:updateFrames,pause:()=>setPlay(false),clearVessel,
      openPanel:()=>openPanel('watchPanel'),closePanel});
    applyStyle(document.documentElement.dataset.chartStyle);
    buildFilters();wire();const initial=M.prepareArchive(globalThis.CR_ARCHIVE);store.set('sf15',initial);configureArchive('sf15',initial,true);
    if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if($('histogram').clientWidth!==histWidth)drawHist();}).observe($('timeRange'));
    const params=new URLSearchParams(location.search);
    const requestedWatch=params.get('watch')==='1';
    const startView=()=>{
      if(requestedWatch){
        watch.open(chart.el.clientWidth>600);
        const pair=params.get('pair');
        if(state.mode==='archive'&&/^\d{9}-\d{9}$/.test(pair||'')){
          const key=pair.split('-').sort().join('/');
          if(watch.result?.pairs.some(p=>p.key===key)){
            watch.choose(key);
            if(params.get('observed')==='1')$('watchObserved').click();
          }
        }
      }else if(state.mode==='archive'&&wantsAutoReplay())setPlay(true);
    };
    if(params.get('mode')==='live'){switchMode('live');if(requestedWatch)startView();}
    else if(params.has('archive')){
      const key=params.get('archive')==='galveston'?'tx15':params.get('archive');
      if(archives[key])chooseArchive(key).then(()=>{if(state.key===key&&state.mode==='archive')startView();});
      else startView();
    }else startView();
  }
  try{init();$('mapLoading').hidden=true;}catch(e){$('mapLoading').hidden=true;console.error(e);notice('The traffic atlas could not start. Reload to restore the chart.','startup','Reload',()=>location.reload());}
})();
