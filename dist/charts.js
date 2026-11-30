(() => {
  'use strict';
  const E=globalThis.CrossingEngine, geo=globalThis.CHART_GEOGRAPHY || {polygons:[],labels:[]};
  const colors={water:'#122f3a',land:'#2b4950',shore:'#65888a',own:'#83ecc0',hold:'#c6d2e2',cpa:'#ffe099',contacts:['#f3b27a','#a4c8ff','#d4acdf','#f0cd77','#8ce2e4']};
  const sans='"DM Sans", Arial, sans-serif', mono='"IBM Plex Mono", monospace';
  const contactColor=i=>colors.contacts[i%colors.contacts.length];
  function setup(canvas) {
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return null;
    const dpr=Math.min(devicePixelRatio||1,2);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
    const g=canvas.getContext('2d');
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
    return {g,w,h};
  }
  function line(g,points,ink,width=1,dash=[]) {
    if(points.length<2) return;
    g.save();g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.strokeStyle=ink;g.lineWidth=width;g.lineJoin='round';g.lineCap='round';g.setLineDash(dash);g.stroke();g.restore();
  }
  function coord(v,lat,compact=false) {
    const dir=lat?(v>=0?'N':'S'):(v>=0?'E':'W');
    const digits=compact?0:2, minutes=Number((Math.abs(v)*60).toFixed(digits));
    return Math.floor(minutes/60)+'°'+(minutes%60).toFixed(digits).padStart(compact?2:5,'0')+'′'+dir;
  }
  function timeShort(t){const s=Math.round(t*60);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
  function extent(points) {
    const box=[Infinity,Infinity,-Infinity,-Infinity];
    for(const [x,y] of points){box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);}
    return box;
  }
  function inBox(x,y,b,padding=0){return x>=b[0]-padding&&x<=b[2]+padding&&y>=b[1]-padding&&y<=b[3]+padding;}
  function boxesOverlap(a,b){return a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];}
  function createMap(canvas,onCoords) {
    let scene=null, center=[0,0],zoom=1,baseScale=1,projection=null,drag=null,lastCase='',x0=null;
    let land=[],places=[];
    const view={history:true,baseline:true,closest:true,grid:true};
    const pixel=p=>[canvas.clientWidth/2+(p[0]-center[0])*baseScale*zoom,canvas.clientHeight/2-(p[1]-center[1])*baseScale*zoom];
    const world=(x,y)=>[center[0]+(x-canvas.clientWidth/2)/(baseScale*zoom),center[1]-(y-canvas.clientHeight/2)/(baseScale*zoom)];
    function cache(ctx) {
      if(ctx===projection)return;
      projection=ctx;
      land=geo.polygons.map(poly=>{const rings=poly.map(r=>r.map(ctx.project));return {rings,bounds:extent(rings[0])};});
      places=geo.labels.map(p=>({...p,point:ctx.project([p.lon,p.lat])})).sort((a,b)=>a.priority-b.priority);
    }
    function fit(redraw=true) {
      if(!scene)return;
      const {context:c,pair}=scene,cloud=[];
      for(const v of c.vessels) {
        cloud.push(E.sample(v.times,v.path,0),v.state.p);
        for(let i=0;i<v.times.length;i++) if(v.times[i]>=0&&v.times[i]<=c.decision)cloud.push(v.path[i]);
      }
      if(scene.display==='archive') {
        for(const v of c.vessels){cloud.push(E.sample(v.times,v.path,c.encounter.duration));for(let i=0;i<v.times.length;i++) if(v.times[i]>=0 && v.times[i]<=c.encounter.duration)cloud.push(v.path[i]);}
      } else {
        for(const path of [pair.branch.own,pair.baseline.own,...pair.branch.contacts.map(v=>v.points)])for(const pos of path)cloud.push(pos);
      }
      const b=extent(cloud);center=[(b[0]+b[2])/2,(b[1]+b[3])/2];
      const mobile=canvas.clientWidth<460;
      const sx=(canvas.clientWidth-(mobile?54:113))/Math.max(b[2]-b[0],1.8),sy=(canvas.clientHeight-68)/Math.max(b[3]-b[1],1.7);
      baseScale=Math.max(0.05,Math.min(sx,sy));zoom=1;x0=[canvas.clientWidth,canvas.clientHeight];
      if(redraw)draw();
    }
    function changeZoom(factor,anchor) {
      if(!scene)return;
      const pos=anchor?world(anchor[0],anchor[1]):center;
      const next=E.clamp(zoom*factor,.28,12);
      if(anchor){const ratio=zoom/next;center=[pos[0]+(center[0]-pos[0])*ratio,pos[1]+(center[1]-pos[1])*ratio];}
      zoom=next;draw();
    }
    function renderGrid(g,w,h,c) {
      const a=c.unproject(world(0,h)),b=c.unproject(world(w,0));
      const options=[.001,.002,.005,.01,.02,.05,.1,.25,.5,1,2,5,10,30];
      const step=options.find(s=>s>=Math.max((b[0]-a[0])/7,(b[1]-a[1])/5))||30;
      g.font='8px '+mono;g.fillStyle='#91adb1';g.textAlign='left';
      for(let lon=Math.ceil(a[0]/step)*step;lon<b[0];lon+=step){
        const [x]=pixel(c.project([lon,a[1]]));line(g,[[x,0],[x,h]],'#9db6b728',.7,[2,5]);
        if(x>8&&x<w-65)g.fillText(coord(lon,false,true),x+3,12);
      }
      for(let lat=Math.ceil(a[1]/step)*step;lat<b[1];lat+=step){
        const [,y]=pixel(c.project([a[0],lat]));line(g,[[0,y],[w,y]],'#9db6b728',.7,[2,5]);
        if(y>26&&y<h-28)g.fillText(coord(lat,true,true),5,y-3);
      }
    }
    function drawLand(g,w,h) {
      const a=world(0,h),b=world(w,0),bounds=[...a,...b];
      for(const poly of land) {
        if(!boxesOverlap(poly.bounds,bounds))continue;
        g.beginPath();
        for(const ring of poly.rings){ring.forEach((p,i)=>{const [x,y]=pixel(p);i?g.lineTo(x,y):g.moveTo(x,y);});g.closePath();}
        g.lineJoin='round';g.strokeStyle='#254754';g.lineWidth=6;g.stroke();g.fillStyle=colors.land;g.fill('evenodd');g.lineWidth=1.2;g.strokeStyle=colors.shore;g.stroke();
      }
    }
    function labelVessel(g,text,x,y,ink,occupied,w,h) {
      g.font='600 10.5px '+sans;
      const width=g.measureText(text).width+12,height=18;
      if(!inBox(x,y,[0,0,w,h],12))return;
      let box=null;
      for(const [dx,dy] of [[10,-23],[10,7],[-width-10,-24],[-width-10,7],[12,-38],[-width-12,20]]){
        const left=E.clamp(x+dx,2,Math.max(2,w-width-2)),top=E.clamp(y+dy,16,h-height-3);
        const test=[left,top,left+width,top+height];
        if(!occupied.some(b=>boxesOverlap(test,b))){box=test;break;}
      }
      if(!box)return;
      occupied.push(box);g.fillStyle='#102a33ed';g.strokeStyle=ink;g.lineWidth=.75;g.beginPath();g.roundRect(box[0],box[1],width,height,4);g.fill();g.stroke();
      g.fillStyle=ink;g.textAlign='left';g.fillText(text,box[0]+6,box[1]+12.3);
    }
    function marker(g,p,angle,ink) {
      const [x,y]=pixel(p);g.save();g.translate(x,y);g.rotate(angle);
      g.beginPath();g.moveTo(0,-8);g.lineTo(4.9,4.5);g.lineTo(3.2,7);g.lineTo(-3.2,7);g.lineTo(-4.9,4.5);g.closePath();
      g.fillStyle=ink;g.strokeStyle='#112d34';g.lineWidth=1.9;g.fill();g.stroke();g.restore();
    }
    function draw() {
      if(!scene)return;
      const box=setup(canvas);if(!box)return;
      const {g,w,h}=box,{context:c,pair:s,clock}=scene;
      if(!x0||x0[0]!==w||x0[1]!==h)fit(false);
      g.fillStyle=colors.water;g.fillRect(0,0,w,h);drawLand(g,w,h);
      if(view.grid)renderGrid(g,w,h,c);
      const occupied=[[w-46,h-114,w-7,h-6],[w-46,5,w-4,59],[0,h-22,165,h],[0,0,w,15]];
      // Full branches remain visible so the playhead can be compared with the future passing point.
      const t=E.clamp(clock-c.decision,0,c.horizon),archive=scene.display==='archive';
      if(archive){
        for(const v of c.vessels) {
          const ink=v.role==='own'?colors.own:contactColor(c.contacts.findIndex(other=>other.id===v.id));
          const fixes=v.path.filter((p,i)=>v.times[i]>=0&&v.times[i]<=c.encounter.duration);
          const points=[E.sample(v.times,v.path,0),...fixes,E.sample(v.times,v.path,c.encounter.duration)];
          line(g,points.map(pixel),ink+'d9',1.8,v.role==='own'?[]:[5,3]);
          for(const p of fixes){const [x,y]=pixel(p);g.beginPath();g.arc(x,y,2,0,2*Math.PI);g.fillStyle=ink;g.fill();}
        }
      }else{
      for(const v of c.vessels){
        if(!view.history)continue;
        const color=v.role==='own'?colors.own:contactColor(c.contacts.findIndex(other=>other.id===v.id));
        const past=[E.sample(v.times,v.path,0),...v.path.filter((p,i)=>v.times[i]>0&&v.times[i]<c.decision),v.state.p];
        line(g,past.map(pixel),color+'8c',1.6,[2,3]);
      }
      if(view.baseline)line(g,s.baseline.own.map(pixel),colors.hold,1.9,[7,6]);
      for(const [i,v] of s.branch.contacts.entries())line(g,v.points.map(pixel),contactColor(i)+'e5',2,[5,4]);
      line(g,s.branch.own.map(pixel),'#081e26',4.6);line(g,s.branch.own.map(pixel),colors.own,2.6);
      const decisionPixel=pixel(c.own.state.p);g.beginPath();g.arc(...decisionPixel,4.2,0,Math.PI*2);g.fillStyle=colors.water;g.strokeStyle=colors.own;g.lineWidth=1.7;g.fill();g.stroke();
      if(view.closest){
        const cps=s.branch.worst,a=pixel(cps.a),b=pixel(cps.b);
        line(g,[a,b],colors.cpa,1.9,[3,3]);
        for(const p of [a,b]){g.beginPath();g.arc(...p,4.4,0,Math.PI*2);g.fillStyle=colors.water;g.fill();g.strokeStyle=colors.cpa;g.lineWidth=1.8;g.stroke();}
      }
      }
      const icons=[];
      for(const v of c.vessels){
        const own=v.role==='own',idx=c.contacts.findIndex(n=>n.id===v.id),path=own?s.branch.own:s.branch.contacts[idx].points;
        const hist=archive||clock<c.decision;
        const p=hist?E.sample(v.times,v.path,clock):E.sample(c.times,path,t);
        const previous=hist?E.sample(v.times,v.path,clock-.15):E.sample(c.times,path,Math.max(0,t-.15));
        const next=hist?E.sample(v.times,v.path,clock+.15):E.sample(c.times,path,Math.min(c.horizon,t+.15));
        const angle=Math.atan2(next[0]-previous[0],next[1]-previous[1]);
        const ink=own?colors.own:contactColor(idx);
        marker(g,p,angle,ink);
        const [x,y]=pixel(p);icons.push([own?v.label+' · own':v.label,x,y,ink]);
      }
      for(const args of icons)labelVessel(g,...args,occupied,w,h);
      if(view.closest&&!archive){
        const [x,y]=pixel(s.branch.worst.a);
        labelVessel(g,'CPA · '+s.branch.worst.distance.toFixed(2)+' NM',x,y,colors.cpa,occupied,w,h);
      }
      for(const place of places){
        const [x,y]=pixel(place.point);
        if(!inBox(x,y,[14,23,w-14,h-17])||(place.priority>2&&zoom<1))continue;
        const water=place.kind==='water',name=place.kind==='city'?place.name.toUpperCase():place.name;
        g.font=(water?'italic 11px ':place.kind==='city'?'600 10px ':'10px ')+sans;
        const width=g.measureText(name).width;
        const rect=[x-width/2-4,y-12,x+width/2+4,y+2];
        if(occupied.some(b=>boxesOverlap(rect,b))||rect[0]<1||rect[2]>w-2)continue;occupied.push(rect);
        g.textAlign='center';g.strokeStyle=colors.water;g.lineWidth=2.5;g.strokeText(name,x,y);
        g.fillStyle=water?'#94bdc3':'#b1c2bb';g.fillText(name,x,y);
      }
      const nx=w-22,ny=28;
      g.textAlign='center';g.font='10px '+mono;g.fillStyle='#d7e8e3';g.fillText('N',nx,ny-8);
      g.beginPath();g.moveTo(nx,ny-4);g.lineTo(nx+4.2,ny+8);g.lineTo(nx,ny+5);g.lineTo(nx-4.2,ny+8);g.closePath();g.fillStyle='#b7d4cd';g.fill();
      const pxPer=baseScale*zoom,scale=[.02,.05,.1,.2,.5,1,2,5,10,25,50,100].filter(n=>n*pxPer<=Math.min(100,w/4)).at(-1)||.01;
      const y=h-24,x=15,len=scale*pxPer;line(g,[[x,y-3],[x,y],[x+len,y],[x+len,y-3]],'#bfd5d1',1.2);
      g.font='8.5px '+mono;g.textAlign='left';g.fillStyle='#c1d5d0';g.fillText(scale+' NM',x+2,y-4);
      onCoords(center,c);
    }
    function update(newScene,reset=false) {
      scene=newScene;cache(scene.context);
      if(reset||lastCase!==scene.context.encounter.id){lastCase=scene.context.encounter.id;fit(false);}
      draw();
    }
    canvas.addEventListener('wheel',e=>{e.preventDefault();const r=canvas.getBoundingClientRect();changeZoom(e.deltaY<0?1.14:1/1.14,[e.clientX-r.left,e.clientY-r.top]);},{passive:false});
    canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,center:[...center]};canvas.setPointerCapture(e.pointerId);});
    canvas.addEventListener('pointermove',e=>{if(!drag)return;center=[drag.center[0]-(e.clientX-drag.x)/(baseScale*zoom),drag.center[1]+(e.clientY-drag.y)/(baseScale*zoom)];draw();});
    canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('pointercancel',()=>drag=null);
    canvas.addEventListener('keydown',e=>{
      if(!['+','=','-','Home','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
      e.preventDefault();const step=35/(baseScale*zoom);
      if(e.key==='Home')fit();
      else if(e.key==='+'||e.key==='=')changeZoom(1.3);
      else if(e.key==='-')changeZoom(1/1.3);
      else{center=[center[0]+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),center[1]+(e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0)];draw();}
    });
    new ResizeObserver(()=>draw()).observe(canvas);
    return {update,fit,zoom:changeZoom,layer:(k,b)=>{view[k]=b;draw();},draw};
  }
  function profile(canvas,context,pair,inspect) {
    const box=setup(canvas);if(!box)return;
    const {g,w,h}=box,ox=35,oy=8,ww=w-45,hh=h-29;
    const all=[...pair.branch.profile,...pair.baseline.profile],rawMax=Math.max(.05,...all);
    const mag=10**Math.floor(Math.log10(rawMax)),cap=Math.ceil((rawMax/mag)*2)/2*mag;
    const x=t=>ox+t/context.horizon*ww,y=d=>oy+hh-(d/cap)*hh;
    g.font='9px '+mono;g.fillStyle='#63756f';
    for(let i=0;i<=3;i++){const d=i*cap/3;line(g,[[ox,y(d)],[w-8,y(d)]],'#dee5df',.8);g.textAlign='right';g.fillText(d.toFixed(cap>=4?1:2),ox-6,y(d)+3);}
    for(let i=0;i<=3;i++){const t=i*context.horizon/3;g.textAlign=i===3?'right':'center';g.fillText('+'+Number(t.toFixed(1))+'m',x(t),h-3);}
    for(const [p,ink,dash] of [[pair.baseline,'#758397',[5,4]],[pair.branch,'#19785c',[]]]){
      const points=context.times.map((t,i)=>[x(t),y(p.profile[i])]);
      // The exact within-step CPA is included, even when it falls between plotted reports.
      const k=context.times.findIndex(t=>t>p.worst.time);
      points.splice(k<0?points.length:k,0,[x(p.worst.time),y(p.worst.distance)]);
      line(g,points,ink,2,dash);
    }
    const mark=pair.branch.worst;g.beginPath();g.arc(x(mark.time),y(mark.distance),3.3,0,2*Math.PI);g.fillStyle='#fff';g.strokeStyle='#166d54';g.lineWidth=1.6;g.fill();g.stroke();
    line(g,[[x(inspect),oy],[x(inspect),oy+hh]],'#798c7e',1,[2,3]);
  }
  globalThis.CrossingCharts={createMap,profile,contactColor,coord,timeShort};
})();
