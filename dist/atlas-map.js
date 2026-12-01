(() => {
  'use strict';
  const M=TrafficModel,baseSize=65536,rad=Math.PI/180;
  const palettes={
    day:{
      water:'#a8d2d7',land:'#eae9d9',shore:'#69928f',roads:['#c4bb9e','#cccaaf','#d5d3bf'],
      bridge:'#697977',channel:'#528a8e',traffic:'#946f8a',grid:'#345c6b3b',gridText:'#4b6a76',
      city:'#334f4c',place:'#475e57',waterName:'#376b79',aid:'#826a35',halo:'#e9eee3',waterHalo:'#bfdcda',
      hull:'#193e48',paper:'#fffff3',label:'#183e47',labelHalo:'#e8f0e6',reticle:'#124d54',
      pin:'#173f47',pinText:'#ffffef',prediction:'#a84d17',ruler:'#7e3a15',rulerHalo:'#f8e9bf'
    },
    night:{
      water:'#183b49',land:'#293f42',shore:'#749390',roads:['#607168','#4d605a','#405450'],
      bridge:'#a7bab3',channel:'#73a29e',traffic:'#bc95ac',grid:'#b0c7c333',gridText:'#8cafb5',
      city:'#d3e2d7',place:'#b4c9bd',waterName:'#a1c8d5',aid:'#d3bf8d',halo:'#253d40',waterHalo:'#1b3948',
      hull:'#102d36',paper:'#f2f5dd',label:'#d6e7e2',labelHalo:'#19343e',reticle:'#a2f2d1',
      pin:'#deeecc',pinText:'#183b3b',prediction:'#f3c070',ruler:'#ffd38d',rulerHalo:'#2d403e'
    }
  };
  const pulseDuration=1350;
  const overlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
  const inside=(b,x,y)=>x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3];
  function unit(lon,lat){
    const a=M.clamp(lat,-85.05112878,85.05112878)*rad;
    return [(lon+180)/360,(1-Math.log(Math.tan(Math.PI/4+a/2))/Math.PI)/2];
  }
  function freshCanvas(parent,z){
    const c=document.createElement('canvas');c.className='map-canvas';c.style.zIndex=z;c.setAttribute('aria-hidden','true');parent.append(c);
    return {canvas:c,ctx:c.getContext('2d')};
  }
  function polygonPath(polygons){
    const path=new Path2D();
    for(const polygon of polygons)for(const ring of polygon){
      if(!ring.length)continue;
      for(let i=0;i<ring.length;i++){const [x,y]=unit(ring[i][0],ring[i][1]);if(i)path.lineTo(x*baseSize,y*baseSize);else path.moveTo(x*baseSize,y*baseSize);}
      path.closePath();
    }
    return path;
  }
  function drawName(ctx,name,x,y,style){
    ctx.font=style.font;ctx.fillStyle=style.color;ctx.strokeStyle=style.halo||'#152d36';ctx.lineWidth=style.width||3;ctx.lineJoin='round';ctx.textAlign='center';
    ctx.strokeText(name,x,y);ctx.fillText(name,x,y);
  }
  class Chart{
    constructor(id,callbacks){
      this.el=document.getElementById(id);this.callbacks=callbacks;
      this.map=L.map(id,{zoomControl:false,attributionControl:false,minZoom:3,maxZoom:18,zoomSnap:.25,zoomDelta:.75,zoomAnimation:false,fadeAnimation:false,worldCopyJump:false,maxBounds:[[-84,-188],[84,188]],maxBoundsViscosity:.7});
      this.map.setView([37.815,-122.40],12);
      this.base=freshCanvas(this.el,220);
      this.traces=freshCanvas(this.el,445);
      this.fleet=freshCanvas(this.el,460);
      this.style='day';this.colors=palettes.day;
      this.arrivals=new Map();this.lastTraceDraw=-Infinity;this.traceTime=0;
      this.tracesDirty=true;this.placeBoxes=[];this.labelWidths=new Map();this.pickAt=-Infinity;
      this.reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.terrains=(globalThis.CR_TERRAIN?.regions||[]).map(r=>({...r}));
      this.layers={depth:true,labels:true,infrastructure:true,trails:true,names:true,vectors:false,density:false,grid:true,street:false};
      this.trailLength=30;this.paths=new WeakMap();this.street=null;this.marks=[];this.ruler=[];this.measure=false;this.hover=null;this.frames=[];this.selected=null;this.density=[];this.inspect=null;
      this.baseDirty=true;this.fleetDirty=true;this.depths=[];this.dataOptions={};
      for(const reg of (globalThis.CR_DEPTH?.regions||[]))this.depths.push({...reg});
      this.map.on('move zoom resize',()=>{this.invalidate(true);this.callbacks.view?.();});
      this.map.on('dragstart',()=>this.callbacks.drag?.());
      this.map.on('click',e=>this.click(e));
      this.map.on('mousemove',e=>this.pointer(e));
      this.el.addEventListener('mouseleave',()=>{this.hover=null;this.callbacks.hover?.(null);this.callbacks.coord?.(null);this.invalidate(false);});
      if(typeof ResizeObserver==='function')new ResizeObserver(()=>{this.map.invalidateSize();this.invalidate(true);}).observe(this.el);
      if(document.fonts){
        Promise.all([document.fonts.ready,document.fonts.load?.('italic 25px "Instrument Serif"')]).then(()=>{
          this.labelWidths.clear();this.invalidate(true);
        }).catch(()=>this.invalidate(true));
      }
    }
    fit(bounds,maxZoom=15,travel=false){
      if(!bounds||!bounds.every(Number.isFinite))return;
      const pad=this.el.clientWidth<650?20:38;
      const ll=L.latLngBounds([bounds[1],bounds[0]],[bounds[3],bounds[2]]);
      const options={padding:[pad,pad],maxZoom,animate:false};
      if(travel&&this.canTravel(ll.getCenter()))this.map.flyToBounds(ll,{...options,animate:true,duration:.55});
      else this.map.fitBounds(ll,options);
      this.invalidate(true);
    }
    canTravel(point){
      return !this.reduced&&this.map.getBounds().pad(1).contains(point);
    }
    focus(f,z,travel=false){
      const point=[f.lat,f.lon],zoom=z??this.map.getZoom();
      if(travel&&this.canTravel(point)&&Math.abs(zoom-this.map.getZoom())<=3){
        this.map.flyTo(point,zoom,{animate:true,duration:.46});
      }else this.map.setView(point,zoom,{animate:false});
    }
    follow(f){
      const pt=this.map.latLngToContainerPoint([f.lat,f.lon]),size=this.map.getSize();
      if(Math.hypot(pt.x-size.x/2,pt.y-size.y/2)>Math.max(34,Math.min(size.x,size.y)*.12)){
        if(this.lastFollow&&performance.now()-this.lastFollow<650)return;
        this.lastFollow=performance.now();
        this.map.panTo([f.lat,f.lon],{animate:!this.reduced,duration:.35});
      }
    }
    setStyle(style){
      if(!palettes[style])return;
      this.style=style;this.colors=palettes[style];this.invalidate(true);
    }
    vesselColor(group){const type=M.byId[group];return this.style==='day'||this.layers.street?type.dayColor:type.color;}
    setFrames(frames,time,options,selected,animationTime){
      if(this.selected!==selected)this.pickAt=performance.now();
      this.frames=frames;this.time=time;this.dataOptions=options;this.selected=selected;
      if(!Number.isFinite(animationTime)){this.tracesDirty=true;this.invalidate(false);return;}
      if(animationTime-this.lastTraceDraw>=145||time<this.traceTime)this.tracesDirty=true;
      this.fleetDirty=true;
      if(this.raf){cancelAnimationFrame(this.raf);this.raf=null;}
      this.draw(animationTime);
    }
    markReports(ids){
      this.arrivals.clear();
      if(this.reduced||document.hidden||!ids?.length)return;
      const timestamp=performance.now();for(const id of ids)this.arrivals.set(id,timestamp);
      this.invalidate(false);
    }
    setDensity(data){this.density=data||[];this.invalidate(true);}
    setLayer(key,on){
      this.layers[key]=on;
      if(key==='street'){
        if(on&&!this.street){
          this.street=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,keepBuffer:0,updateWhenIdle:true,pane:'tilePane',crossOrigin:false,referrerPolicy:'strict-origin-when-cross-origin'});
          this.street.on('tileerror',()=>{if(this.street&&!this.streetFailed){this.streetFailed=true;this.callbacks.tilesError?.();}});
          this.street.addTo(this.map);this.map.getPane('tilePane').style.zIndex='255';
        }else if(!on&&this.street){this.street.remove();this.street=null;this.streetFailed=false;}
      }
      this.invalidate(true);
    }
    invalidate(base){
      this.baseDirty||=base;this.tracesDirty||=base;this.fleetDirty=true;
      if(this.raf)return;
      this.raf=requestAnimationFrame(timestamp=>{this.raf=null;this.draw(timestamp);});
    }
    transform(){
      const center=this.map.getCenter(),[cx,cy]=unit(center.lng,center.lat);
      const w=this.el.clientWidth,h=this.el.clientHeight,z=this.map.getZoom(),scale=256*2**z,b=this.map.getBounds();
      return {w,h,scale,z,cx,cy,ox:w/2-cx*scale,oy:h/2-cy*scale,geo:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]};
    }
    project(lon,lat){const [x,y]=unit(lon,lat),v=this.view;return [v.ox+x*v.scale,v.oy+y*v.scale];}
    projectTraffic(lon,lat){
      const point=this.project(lon,lat);
      point[0]+=Math.round((this.view.w/2-point[0])/this.view.scale)*this.view.scale;
      return point;
    }
    inView(f){return this.map.getBounds().contains([f.lat,f.lon]);}
    setup(layer){
      const {w,h}=this.view,dpr=Math.min(window.devicePixelRatio||1,2),c=layer.canvas;
      if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);c.style.width=w+'px';c.style.height=h+'px';}
      const ctx=layer.ctx;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);return ctx;
    }
    draw(timestamp=performance.now()){
      this.view=this.transform();
      if(!this.view.w||!this.view.h)return;
      if(this.baseDirty){this.drawBase(this.setup(this.base));this.baseDirty=false;}
      if(this.tracesDirty){
        this.traceTime=this.time;this.lastTraceDraw=timestamp;this.drawTraces(this.setup(this.traces));
        this.tracesDirty=false;
      }
      if(this.fleetDirty){
        this.fleetDirty=false;
        const active=this.drawFleet(this.setup(this.fleet),timestamp);
        if(active&&!this.reduced&&!document.hidden)this.invalidate(false);
      }
    }
    rect(ctx,bounds){const p=this.project(bounds[0],bounds[3]),q=this.project(bounds[2],bounds[1]);ctx.rect(p[0],p[1],q[0]-p[0],q[1]-p[1]);}
    exclude(ctx,boxes){
      for(const box of boxes){ctx.beginPath();ctx.rect(-2,-2,this.view.w+4,this.view.h+4);this.rect(ctx,box);ctx.clip('evenodd');}
    }
    land(ctx,object){
      if(!object?.polygons?.length)return;
      let path=this.paths.get(object);
      if(!path){path=polygonPath(object.polygons);this.paths.set(object,path);}
      const {ox,oy,scale}=this.view,f=scale/baseSize;
      ctx.save();ctx.translate(ox,oy);ctx.scale(f,f);ctx.fillStyle=this.colors.land;ctx.fill(path,'evenodd');
      ctx.strokeStyle=this.colors.shore;ctx.lineWidth=.75/f;ctx.stroke(path);ctx.restore();
    }
    raster(ctx,reg,file){
      if(!file)return;
      reg.images??=new Map();
      let picture=reg.images.get(file);
      if(!picture){
        picture=new Image();picture.onload=()=>this.invalidate(true);
        reg.images.set(file,picture);picture.src=file;
      }
      if(!picture.complete||!picture.naturalWidth)return;
      const nw=this.project(reg.bounds[0],reg.bounds[3]),se=this.project(reg.bounds[2],reg.bounds[1]);
      ctx.drawImage(picture,nw[0],nw[1],se[0]-nw[0],se[1]-nw[1]);
    }
    depthAt(lon,lat){
      if(!this.layers.depth||this.layers.street)return null;
      for(const reg of [...this.depths].reverse()){
        if(!inside(reg.bounds,lon,lat))continue;
        if(!reg.values&&!reg.valuesStarted){
          reg.valuesStarted=true;
          const img=new Image();img.onload=()=>{
            const c=document.createElement('canvas');c.width=reg.valueWidth;c.height=reg.valueHeight;
            const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
            try{reg.values=ctx.getImageData(0,0,c.width,c.height).data;}catch{}
            if(this.inspect&&inside(reg.bounds,this.inspect.lng,this.inspect.lat))this.callbacks.inspect?.(this.inspect,this.depthAt(this.inspect.lng,this.inspect.lat));
          };img.src=reg.valueImage;
        }
        if(!reg.values)return null;
        const p=unit(lon,lat),nw=unit(reg.bounds[0],reg.bounds[3]),se=unit(reg.bounds[2],reg.bounds[1]);
        const x=M.clamp(Math.floor(reg.valueWidth*(p[0]-nw[0])/(se[0]-nw[0])),0,reg.valueWidth-1),y=M.clamp(Math.floor(reg.valueHeight*(p[1]-nw[1])/(se[1]-nw[1])),0,reg.valueHeight-1);
        const at=4*(y*reg.valueWidth+x),q=reg.values[at]*256+reg.values[at+1];
        if(reg.values[at+3]&&q)return {metres:(q-1)/10,datum:reg.datumShort||(reg.id==='san-francisco'?'MHW':'LAT')};
        return null;
      }
      return null;
    }
    drawBase(ctx){
      const {w,h,geo,z}=this.view,p=this.colors;
      ctx.fillStyle=p.water;ctx.fillRect(0,0,w,h);
      if(this.layers.depth)for(const reg of this.depths){
        if(overlap(geo,reg.bounds))this.raster(ctx,reg,this.style==='day'?(reg.dayImage||reg.image):reg.image);
      }
      const regions=[...(globalThis.ATLAS_GEOGRAPHY?.regions||[]),globalThis.CR_GALVESTON].filter(r=>r&&overlap(geo,r.bounds));
      const sf=globalThis.CHART_GEOGRAPHY,hasSF=sf&&overlap(geo,sf.bounds)&&z>=8;
      ctx.save();this.exclude(ctx,regions.map(r=>r.bounds));this.land(ctx,globalThis.CR_WORLD);ctx.restore();
      for(const r of regions){ctx.save();ctx.beginPath();this.rect(ctx,r.bounds);ctx.clip();if(hasSF&&r.id==='california')this.exclude(ctx,[sf.bounds]);
        const level=z>=7?'coastal':'overview';for(const chunk of r.land)if(chunk.scale===level&&overlap(geo,chunk.bounds))this.land(ctx,chunk);ctx.restore();}
      if(hasSF){ctx.save();ctx.beginPath();this.rect(ctx,sf.bounds);ctx.clip();this.land(ctx,sf);ctx.restore();}
      if(this.layers.terrain!==false){
        const inset=this.terrains.find(reg=>reg.id==='helsinki');
        for(const reg of this.terrains){
          if(!overlap(geo,reg.bounds))continue;
          ctx.save();
          if(reg.id==='baltic'&&inset?.images?.get(inset.image)?.naturalWidth)this.exclude(ctx,[inset.bounds]);
          this.raster(ctx,reg,reg.image);ctx.restore();
        }
      }
      this.drawRoads(ctx);
      if(this.layers.grid)this.grid(ctx);
      if(this.layers.density)this.drawDensity(ctx);
      if(this.layers.infrastructure&&z>=9)for(const r of regions)for(const l of r.lines){
        if(l.bounds&&!overlap(l.bounds,geo))continue;
        ctx.setLineDash(l.kind==='traffic'?[6,6]:l.kind==='channel'?[3,5]:[]);
        this.line(ctx,l.coordinates,l.kind==='bridge'?p.bridge:l.kind==='channel'?p.channel:p.traffic,l.kind==='bridge'?1.45:.95);
      }ctx.setLineDash([]);
      this.placeBoxes=[];if(this.layers.labels)this.labels(ctx,regions,hasSF?sf:null);
      this.callbacks.scale?.(this.view.scale/Math.max(.01,Math.cos(this.map.getCenter().lat*rad))*1852/40075017);
    }
    drawRoads(ctx){
      const roads=globalThis.CR_ROADS,{geo,z,ox,oy,scale}=this.view;
      if(!roads||z<9||!overlap(geo,roads.bounds))return;
      if(!this.roadPaths){
        this.roadPaths=[new Path2D(),new Path2D(),new Path2D()];
        for(const road of roads.lines){
          const path=this.roadPaths[road.rank-1];let first=true;
          for(const p of road.coordinates){
            const [x,y]=unit(p[0],p[1]);
            if(first)path.moveTo(x*baseSize,y*baseSize);else path.lineTo(x*baseSize,y*baseSize);
            first=false;
          }
        }
      }
      const f=scale/baseSize;
      ctx.save();ctx.translate(ox,oy);ctx.scale(f,f);ctx.lineCap='round';ctx.lineJoin='round';
      for(let i=2;i>=0;i--){
        if(z<[9,10.25,11.5][i])continue;
        ctx.strokeStyle=this.colors.roads[i];ctx.lineWidth=[1.25,.9,.65][i]/f;ctx.stroke(this.roadPaths[i]);
      }
      ctx.restore();
    }
    line(ctx,coords,color,width,wrap=false){
      if(!Array.isArray(coords)||coords.length<2)return;
      ctx.beginPath();let lastX=null;
      for(const p of coords){
        const [x,y]=wrap?this.projectTraffic(p[0],p[1]):this.project(p[0],p[1]);
        if(lastX==null||(wrap&&Math.abs(x-lastX)>this.view.scale/2))ctx.moveTo(x,y);else ctx.lineTo(x,y);
        lastX=x;
      }
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    grid(ctx){
      const {geo,w,h}=this.view;
      const steps=[1/120,1/60,1/30,1/12,1/6,.25,.5,1,2,5,10,20,45];
      const step=steps.find(v=>v*this.view.scale/360>=115)||45;
      ctx.save();ctx.beginPath();ctx.strokeStyle=this.colors.grid;ctx.lineWidth=.7;ctx.setLineDash([2,5]);ctx.fillStyle=this.colors.gridText;ctx.font='9px "IBM Plex Mono",monospace';ctx.textAlign='left';
      for(let x=Math.ceil(geo[0]/step)*step;x<geo[2];x+=step){const [px]=this.project(x,0);ctx.moveTo(px,0);ctx.lineTo(px,h);ctx.fillText(M.coordinate(x,false,0),px+4,12);}
      for(let y=Math.ceil(geo[1]/step)*step;y<geo[3];y+=step){const [,py]=this.project(0,y);ctx.moveTo(0,py);ctx.lineTo(w,py);if(py>18&&py<h-28)ctx.fillText(M.coordinate(y,true,0),5,py-3);}
      ctx.stroke();ctx.restore();
    }
    drawDensity(ctx){
      const size=M.clamp(this.view.scale*.005/360,2,20);
      for(const d of this.density){if(!inside(this.view.geo,d.lon,d.lat))continue;const [x,y]=this.project(d.lon,d.lat);ctx.fillStyle='rgba(231,161,95,'+Math.min(.5,.06+.045*Math.log1p(d.count))+')';ctx.fillRect(x-size/2,y-size/2,size,size);}
    }
    labels(ctx,regions,sf){
      const {z,geo,w,h}=this.view,items=[],seen=new Set(),boxes=[];
      if(sf)items.push(...sf.labels);
      for(const r of regions)items.push(...r.labels);
      items.sort((a,b)=>(a.rank||a.priority)-(b.rank||b.priority));
      for(const l of items){
        const rank=l.rank||l.priority||3,city=l.kind==='city',waterName=['water','sea','strait'].includes(l.kind),aid=['aid','berth'].includes(l.kind);
        if(!inside(geo,l.lon,l.lat)||seen.has(l.name)||(!this.layers.infrastructure&&(aid||l.kind==='bridge')))continue;
        if(z<(rank===1?4.5:rank===2?7.5:rank===3?9.5:11.25))continue;
        if(aid&&z<13)continue;
        const [x,y]=this.project(l.lon,l.lat),name=city&&rank===1?l.name.toLocaleUpperCase():l.name;
        const size=city?(rank===1?16:13):waterName?(rank===1?25:18):aid?10:12;
        ctx.font=(waterName?'italic ':city?'600 ':'500 ')+size+'px '+(waterName?'"Instrument Serif",Georgia,serif':'"DM Sans",sans-serif');
        ctx.letterSpacing=city&&rank===1?'1px':'0px';
        const hw=ctx.measureText(name).width/2+5,rect=[x-hw,y-size-3,x+hw,y+4];
        if(x<-hw||x>w+hw||y<-5||y>h+12||boxes.some(b=>overlap(b,rect)))continue;
        boxes.push(rect);seen.add(l.name);
        if(['port','aid','landmark','island'].includes(l.kind)){
          ctx.beginPath();ctx.arc(x,y+4,aid?1.8:1.4,0,Math.PI*2);ctx.fillStyle=aid?this.colors.aid:this.colors.place;ctx.fill();
        }
        drawName(ctx,name,x,y,{font:ctx.font,color:waterName?this.colors.waterName:city?this.colors.city:aid?this.colors.aid:this.colors.place,
          halo:waterName?this.colors.waterHalo:this.colors.halo,width:waterName?2.8:3.4});
      }
      ctx.letterSpacing='0px';this.placeBoxes=boxes;
    }
    drawTraces(ctx){
      if(!this.layers.trails||!this.time)return;
      const span=this.trailLength*60,{w,h}=this.view;
      ctx.lineCap='round';ctx.lineJoin='round';
      for(const f of this.frames){
        const [x,y]=this.projectTraffic(f.lon,f.lat),focus=f.id===this.selected;
        if(!focus&&(x< -150||x>w+150||y< -150||y>h+150))continue;
        const color=this.vesselColor(f.group);
        ctx.strokeStyle=color;
        for(const run of M.trail(f,this.time,this.trailLength,this.dataOptions)){
          let prior=this.projectTraffic(run[0][0],run[0][1]),band=-1;
          if(run.length===2&&Math.abs(run[1][1]-run[0][1])+Math.abs(run[1][0]-run[0][0])<.000001)continue;
          const paint=()=>{
            if(band<0)return;
            ctx.globalAlpha=(focus?.37:.13)+(focus?.62:.64)*band/4;
            ctx.lineWidth=(focus?1.75:.7)+(focus?1.35:.95)*band/4;
            ctx.stroke();
          };
          for(let j=1;j<run.length;j++){
            const point=run[j],at=this.projectTraffic(point[0],point[1]);
            const next=M.clamp(Math.floor(5*(1-(this.time-(run[j-1][2]+point[2])/2)/span)),0,4);
            if(band!==next){paint();band=next;ctx.beginPath();ctx.moveTo(prior[0],prior[1]);}
            if(Math.abs(at[0]-prior[0])>this.view.scale/2)ctx.moveTo(at[0],at[1]);else ctx.lineTo(at[0],at[1]);
            prior=at;
          }
          paint();
        }
      }
      ctx.globalAlpha=1;
    }
    drawRecentTrace(ctx,f){
      const elapsed=this.time-this.traceTime;
      if(!this.layers.trails||elapsed<=.001||!(f.sog>=.5||f.id===this.selected))return;
      const color=this.vesselColor(f.group);
      ctx.globalAlpha=f.id===this.selected?.95:.78;
      for(const run of M.trail(f,this.time,Math.min(this.trailLength,elapsed/60),this.dataOptions)){
        this.line(ctx,run,color,f.id===this.selected?3:1.65,true);
      }
      ctx.globalAlpha=1;
    }
    ship(ctx,m,p){
      const {x,y,len,beam,f,focus}=m,color=this.vesselColor(f.group);
      const known=f.drawCourse!=null;
      ctx.save();ctx.translate(x,y);ctx.rotate((f.drawCourse||0)*rad);
      if(f.kind==='Last report'&&f.age>300)ctx.globalAlpha=.6;
      ctx.beginPath();
      if(!known){
        ctx.moveTo(0,-len*.42);ctx.lineTo(len*.36,0);ctx.lineTo(0,len*.42);ctx.lineTo(-len*.36,0);
      }else{
        const bow=-len*.58,stern=len*.42,half=beam*.5;
        ctx.moveTo(0,bow);
        ctx.quadraticCurveTo(half*.68,bow+len*.12,half,bow+len*.4);
        ctx.lineTo(half*.93,stern-len*.04);ctx.lineTo(half*.7,stern);
        ctx.lineTo(-half*.7,stern);ctx.lineTo(-half*.93,stern-len*.04);ctx.lineTo(-half,bow+len*.4);
        ctx.quadraticCurveTo(-half*.68,bow+len*.12,0,bow);
      }
      ctx.closePath();ctx.lineJoin='round';
      if(focus||f.sog>=1||len>=14){
        ctx.strokeStyle=p.paper;ctx.lineWidth=focus?3.6:2.4;ctx.stroke();
      }
      ctx.fillStyle=color;ctx.fill();ctx.strokeStyle=p.hull;ctx.lineWidth=len>=20?1.15:.8;ctx.stroke();
      if(known&&len>=15){
        ctx.lineCap='round';ctx.strokeStyle=p.paper;ctx.lineWidth=M.clamp(beam*.13,.9,2.8);
        ctx.beginPath();ctx.moveTo(-beam*.24,len*.13);ctx.lineTo(beam*.24,len*.13);ctx.stroke();
        if(len>28){ctx.strokeStyle=p.hull;ctx.globalAlpha=.55;ctx.lineWidth=M.clamp(beam*.07,.85,2);
          ctx.beginPath();ctx.moveTo(0,-len*.36);ctx.lineTo(0,len*.005);ctx.stroke();}
      }
      ctx.restore();
    }
    ring(ctx,x,y,radius,color,alpha){
      ctx.globalAlpha=alpha;ctx.strokeStyle=color;ctx.lineWidth=1.45;
      ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;
    }
    fleetLabels(ctx,labels,p){
      const boxes=this.layers.street?[]:this.placeBoxes.slice();
      labels.sort((a,b)=>Number(b.focus)-Number(a.focus)||Number(b.f.id===this.hover)-Number(a.f.id===this.hover)||(b.f.sog||0)-(a.f.sog||0));
      for(const {x,y,r,f,focus} of labels){
        const caption=f.name;
        const font=(focus?'600 12px':'500 11px')+' "DM Sans",sans-serif';
        ctx.font=font;
        const key=font+caption;
        let width=this.labelWidths.get(key);
        if(width==null){width=ctx.measureText(caption).width;this.labelWidths.set(key,width);}
        const labelW=width+(focus?19:3),height=focus?22:14;
        const positions=[[x+r+5,y-height-2],[x-r-5-labelW,y-height-2],[x+r+5,y+4],[x-r-5-labelW,y+4]];
        let position=positions.find(([left,top])=>left>=2&&left+labelW<=this.view.w-2&&top>=2&&top+height<=this.view.h-2&&
          !boxes.some(b=>overlap([left-2,top-2,left+labelW+2,top+height+2],b)));
        if(!position&&focus)position=positions[0];if(!position)continue;
        const [left,top]=position;boxes.push([left-2,top-2,left+labelW+2,top+height+2]);
        ctx.textAlign='left';
        if(focus){
          ctx.fillStyle=p.pin;ctx.beginPath();ctx.roundRect(left,top,labelW,height,5);ctx.fill();
          ctx.fillStyle=this.vesselColor(f.group);ctx.fillRect(left+5,top+5,2,height-10);
          ctx.fillStyle=p.pinText;ctx.fillText(caption,left+10,top+15);
        }else{
          ctx.strokeStyle=p.labelHalo;ctx.lineWidth=3.4;ctx.lineJoin='round';ctx.strokeText(caption,left,top+11);
          ctx.fillStyle=p.label;ctx.fillText(caption,left,top+11);
        }
      }
    }
    drawWatch(ctx,p){
      this.watchHits=[];
      if(!this.watch)return;
      const {pairs,current,observed}=this.watch;
      ctx.save();
      ctx.lineJoin='round';ctx.lineCap='round';
      const paintPass=(pass,color,dash,fullTrack=false)=>{
        for(const [path,end] of [[pass.a,pass.pointA],[pass.b,pass.pointB]]){
          const leg=fullTrack?path.points:path.points.filter((_,i)=>path.times[i]<pass.seconds).concat([end]);
          ctx.setLineDash(dash);this.line(ctx,leg,color,2.4,true);ctx.setLineDash([]);
          const start=this.projectTraffic(...path.points[0]);
          this.ring(ctx,...start,5,color,.9);
          const finish=this.projectTraffic(...end);
          this.ring(ctx,...finish,3.5,color,1);
        }
        this.line(ctx,[pass.pointA,pass.pointB],color,2,true);
      };
      if(observed)paintPass(observed,this.style==='night'&&!this.layers.street?'#7de8cf':'#006859',[2,4],true);
      if(current)paintPass(current,p.prediction,[7,5]);
      const marks=current?[...pairs.filter(item=>item.key!==current.key),current]:pairs;
      for(const pair of marks){
        const center=EncounterWatch.interpolate(pair.pointA,pair.pointB,.5);
        const [x,y]=this.projectTraffic(...center),focus=pair===current;
        if(x<0||y<0||x>this.view.w||y>this.view.h)continue;
        if(!focus&&this.watchHits.some(hit=>Math.hypot(x-hit.x,y-hit.y)<14))continue;
        const r=focus?6.5:4.5;
        ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();
        ctx.fillStyle=focus?p.prediction:p.paper;ctx.fill();ctx.strokeStyle=focus?p.paper:p.prediction;ctx.lineWidth=1.65;ctx.stroke();
        this.watchHits.push({x,y,key:pair.key});
        if(!focus)continue;
        const caption='CPA  '+(pair.distance<.005?'<0.01':pair.distance.toFixed(2))+' nm';
        ctx.font='600 12px "DM Sans",sans-serif';ctx.textAlign='left';
        const width=ctx.measureText(caption).width+14;
        const left=M.clamp(x+10,3,Math.max(3,this.view.w-width-3)),top=M.clamp(y-27,3,this.view.h-24);
        ctx.beginPath();ctx.roundRect(left,top,width,21,5);ctx.fillStyle=p.pin;ctx.fill();
        ctx.fillStyle=p.pinText;ctx.fillText(caption,left+7,top+14);
      }
      ctx.restore();
    }
    watchHit(point){
      if(!this.watch)return null;
      return this.watchHits?.slice().reverse().find(h=>Math.hypot(point.x-h.x,point.y-h.y)<=9);
    }
    drawFleet(ctx,timestamp){
      const {w,h,z,scale}=this.view,p=this.layers.street?palettes.day:this.colors;
      this.marks=[];const labels=[];let animating=false;
      for(const [id,t] of this.arrivals)if(timestamp-t>=pulseDuration)this.arrivals.delete(id);
      for(const f of this.frames){
        const [x,y]=this.projectTraffic(f.lon,f.lat);
        if(x< -140||x>w+140||y< -140||y>h+140)continue;
        const focus=f.id===this.selected,underway=f.sog>=1;
        const perMetre=scale/(40075017*Math.cos(f.lat*rad)),real=(f.v.length||0)*perMetre;
        const min=underway?(z<9?10:15):(z<9?5.4:8);
        const len=M.clamp(Math.max(real,min,focus?17:0),5,180);
        const beam=real>=23&&f.v.width?M.clamp(f.v.width*perMetre,len*.12,len*.75):M.clamp((f.v.width||0)*perMetre,len*.42,len*.72);
        const r=Math.max(7,Math.min(95,len*.64)),m={x,y,r,len,beam,f,focus};
        this.marks.push(m);this.drawRecentTrace(ctx,f);
        if(this.layers.vectors&&f.cog!=null&&underway){
          const length=f.sog*.1*1852*perMetre,angle=f.cog*rad;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+length*Math.sin(angle),y-length*Math.cos(angle));
          ctx.setLineDash([3,4]);ctx.lineWidth=1.15;ctx.strokeStyle=this.vesselColor(f.group);ctx.stroke();ctx.setLineDash([]);
        }
        const arrival=this.arrivals.get(f.id);
        if(arrival!=null&&!this.reduced){
          const t=M.clamp((timestamp-arrival)/pulseDuration,0,1);
          this.ring(ctx,x,y,r+2+15*(1-(1-t)**2),this.vesselColor(f.group),.65*(1-t));
          animating||=t<1;
        }
        if(focus||f.id===this.hover||(this.layers.names&&((z>=11.55&&underway)||(z>=13.75))&&f.name!==f.id))labels.push(m);
      }
      // Moorings paint first so a passing vessel stays legible in a crowded harbor.
      this.marks.sort((a,b)=>Number(a.focus)-Number(b.focus)||Number(a.f.sog>=1)-Number(b.f.sog>=1));
      for(const mark of this.marks){
        if(mark.focus||mark.f.id===this.hover){
          this.ring(ctx,mark.x,mark.y,mark.r+3,p.reticle,.88);
          const t=(timestamp-this.pickAt)/500;
          if(mark.focus&&!this.reduced&&t>=0&&t<1){
            this.ring(ctx,mark.x,mark.y,mark.r+3+10*t,p.reticle,.5*(1-t));animating=true;
          }
        }
        this.ship(ctx,mark,p);
      }
      const selected=this.frames.find(f=>f.id===this.selected);
      if(selected&&this.pass){
        const {target,ownPoint,targetPoint}=this.pass;
        ctx.save();ctx.setLineDash([6,5]);this.line(ctx,[[selected.lon,selected.lat],ownPoint],p.prediction,1.8);
        this.line(ctx,[[target.lon,target.lat],targetPoint],p.prediction,1.8);ctx.setLineDash([]);
        this.line(ctx,[ownPoint,targetPoint],p.prediction,2.5);
        for(const point of [ownPoint,targetPoint]){const [x,y]=this.project(...point);this.ring(ctx,x,y,4,p.prediction,1);}
        ctx.restore();
      }
      if(this.ruler.length){
        const pts=this.ruler.map(q=>[q.lng,q.lat]);
        if(pts.length===2){ctx.setLineDash([6,4]);this.line(ctx,pts,p.ruler,1.75);ctx.setLineDash([]);}
        for(const point of pts){const [x,y]=this.project(...point);ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);
          ctx.fillStyle=p.ruler;ctx.fill();ctx.strokeStyle=p.rulerHalo;ctx.lineWidth=1.5;ctx.stroke();}
      }
      this.fleetLabels(ctx,labels,p);
      this.drawWatch(ctx,p);
      return animating;
    }
    hit(point){let best=null,score=Infinity;for(const mark of this.marks){const d=Math.hypot(mark.x-point.x,mark.y-point.y);if(d<=mark.r+5&&d<score){best=mark;score=d;}}return best;}
    pointer(e){const hit=this.hit(e.containerPoint),id=hit?.f.id||null;
      if(id!==this.hover){this.hover=id;this.invalidate(false);}
      this.el.style.cursor=this.measure?'crosshair':hit||this.watchHit(e.containerPoint)?'pointer':'';
      this.callbacks.hover?.(this.measure?null:hit,e.containerPoint);
      this.callbacks.coord?.(e.latlng,this.depthAt(e.latlng.lng,e.latlng.lat));
    }
    click(e){
      if(this.measure){
        if(this.ruler.length===2)this.ruler.length=0;this.ruler.push(e.latlng);this.invalidate(false);
        if(this.ruler.length===2){const [a,b]=this.ruler;this.callbacks.measured?.(M.nm(a.lng,a.lat,b.lng,b.lat),M.bearing(a.lng,a.lat,b.lng,b.lat));}else this.callbacks.measured?.();
        return;
      }
      const forecast=this.watchHit(e.containerPoint);
      if(forecast){this.inspect=null;this.callbacks.watchSelect?.(forecast.key);return;}
      const hit=this.hit(e.containerPoint);this.callbacks.select?.(hit?.f||null);
      this.inspect=hit?null:e.latlng;if(this.inspect)this.callbacks.inspect?.(e.latlng,this.depthAt(e.latlng.lng,e.latlng.lat));
    }
    setMeasure(on){this.measure=on;this.ruler=[];this.el.style.cursor=on?'crosshair':'';this.invalidate(false);}
  }
  globalThis.TrafficChart=Chart;
})();
