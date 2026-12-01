(() => {
  'use strict';
  const M=TrafficModel,baseSize=65536,rad=Math.PI/180;
  const water='#193946',land='#253b40',shore='#62818a';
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
      this.base=freshCanvas(this.el,220);this.fleet=freshCanvas(this.el,460);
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
      document.fonts?.ready.then(()=>this.invalidate(true));
    }
    fit(bounds,maxZoom=15){
      if(!bounds||!bounds.every(Number.isFinite))return;
      const pad=this.el.clientWidth<650?20:38;
      this.map.fitBounds([[bounds[1],bounds[0]],[bounds[3],bounds[2]]],{padding:[pad,pad],maxZoom,animate:false});
      this.invalidate(true);
    }
    focus(f,z){this.map.setView([f.lat,f.lon],z??this.map.getZoom(),{animate:false});}
    setFrames(frames,time,options,selected){this.frames=frames;this.time=time;this.dataOptions=options;this.selected=selected;this.invalidate(false);}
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
      this.baseDirty||=base;this.fleetDirty=true;
      if(this.raf)return;
      this.raf=requestAnimationFrame(()=>{this.raf=null;this.draw();});
    }
    transform(){
      const center=this.map.getCenter(),[cx,cy]=unit(center.lng,center.lat);
      const w=this.el.clientWidth,h=this.el.clientHeight,z=this.map.getZoom(),scale=256*2**z,b=this.map.getBounds();
      return {w,h,scale,z,cx,cy,ox:w/2-cx*scale,oy:h/2-cy*scale,geo:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]};
    }
    project(lon,lat){const [x,y]=unit(lon,lat),v=this.view;return [v.ox+x*v.scale,v.oy+y*v.scale];}
    inView(f){return this.map.getBounds().contains([f.lat,f.lon]);}
    setup(layer){
      const {w,h}=this.view,dpr=Math.min(window.devicePixelRatio||1,2),c=layer.canvas;
      if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);c.style.width=w+'px';c.style.height=h+'px';}
      const ctx=layer.ctx;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);return ctx;
    }
    draw(){
      this.view=this.transform();
      if(!this.view.w||!this.view.h)return;
      if(this.baseDirty){this.drawBase(this.setup(this.base));this.baseDirty=false;}
      if(this.fleetDirty){this.drawFleet(this.setup(this.fleet));this.fleetDirty=false;}
    }
    rect(ctx,bounds){const p=this.project(bounds[0],bounds[3]),q=this.project(bounds[2],bounds[1]);ctx.rect(p[0],p[1],q[0]-p[0],q[1]-p[1]);}
    exclude(ctx,boxes){
      for(const box of boxes){ctx.beginPath();ctx.rect(-2,-2,this.view.w+4,this.view.h+4);this.rect(ctx,box);ctx.clip('evenodd');}
    }
    land(ctx,object,color=land){
      if(!object?.polygons?.length)return;
      let path=this.paths.get(object);
      if(!path){path=polygonPath(object.polygons);this.paths.set(object,path);}
      const {ox,oy,scale}=this.view,f=scale/baseSize;
      ctx.save();ctx.translate(ox,oy);ctx.scale(f,f);ctx.fillStyle=color;ctx.fill(path,'evenodd');
      ctx.strokeStyle=shore;ctx.lineWidth=.75/f;ctx.stroke(path);ctx.restore();
    }
    loadDepth(reg){
      if(reg.pic)return;
      reg.pic=new Image();reg.pic.onload=()=>this.invalidate(true);reg.pic.src=reg.image;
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
        if(reg.values[at+3]&&q)return {metres:(q-1)/10,datum:reg.id==='san-francisco'?'MHW':'LAT'};
        return null;
      }
      return null;
    }
    drawBase(ctx){
      const {w,h,geo,z}=this.view;ctx.fillStyle=water;ctx.fillRect(0,0,w,h);
      if(this.layers.depth)for(const reg of this.depths){
        if(!overlap(geo,reg.bounds))continue;
        this.loadDepth(reg);if(!reg.pic.complete||!reg.pic.naturalWidth)continue;
        const a=this.project(reg.bounds[0],reg.bounds[3]),b=this.project(reg.bounds[2],reg.bounds[1]);ctx.drawImage(reg.pic,a[0],a[1],b[0]-a[0],b[1]-a[1]);
      }
      const regions=(globalThis.ATLAS_GEOGRAPHY?.regions||[]).filter(r=>overlap(geo,r.bounds)),sf=globalThis.CHART_GEOGRAPHY,hasSF=sf&&overlap(geo,sf.bounds)&&z>=8;
      ctx.save();this.exclude(ctx,regions.map(r=>r.bounds));this.land(ctx,globalThis.CR_WORLD);ctx.restore();
      for(const r of regions){ctx.save();ctx.beginPath();this.rect(ctx,r.bounds);ctx.clip();if(hasSF&&r.id==='california')this.exclude(ctx,[sf.bounds]);
        const level=z>=7?'coastal':'overview';for(const chunk of r.land)if(chunk.scale===level&&overlap(geo,chunk.bounds))this.land(ctx,chunk);ctx.restore();}
      if(hasSF){ctx.save();ctx.beginPath();this.rect(ctx,sf.bounds);ctx.clip();this.land(ctx,sf);ctx.restore();}
      const roads=globalThis.CR_ROADS;
      if(roads&&z>=9&&overlap(geo,roads.bounds)){
        ctx.save();ctx.lineCap='round';
        for(const line of roads.lines){if(!overlap(geo,line.bounds)||z<({1:9,2:10.25,3:11.5}[line.rank]||12.5))continue;
          this.line(ctx,line.coordinates,line.rank===1?'#4c5d5d':line.rank===2?'#405252':'#354b4d',line.rank===1?1.25:.7);}
        ctx.restore();
      }
      if(this.layers.grid)this.grid(ctx);
      if(this.layers.density)this.drawDensity(ctx);
      if(this.layers.infrastructure&&z>=9)for(const r of regions)for(const l of r.lines){
        if(l.bounds&&!overlap(l.bounds,geo))continue;
        ctx.setLineDash(l.kind==='traffic'?[6,6]:l.kind==='channel'?[3,5]:[]);
        this.line(ctx,l.coordinates,l.kind==='bridge'?'#9aaba7':l.kind==='channel'?'#649193':'#a18c9a',l.kind==='bridge'?1.45:.95);
      }ctx.setLineDash([]);
      if(this.layers.labels)this.labels(ctx,regions,hasSF?sf:null);
      this.callbacks.scale?.(this.view.scale/Math.max(.01,Math.cos(this.map.getCenter().lat*rad))*1852/40075017);
    }
    line(ctx,coords,color,width){
      if(!Array.isArray(coords)||coords.length<2)return;
      ctx.beginPath();coords.forEach((p,i)=>{const [x,y]=this.project(p[0],p[1]);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    grid(ctx){
      const {geo,w,h}=this.view;
      const steps=[1/120,1/60,1/30,1/12,1/6,.25,.5,1,2,5,10,20,45];
      const step=steps.find(v=>v*this.view.scale/360>=115)||45;
      ctx.save();ctx.beginPath();ctx.strokeStyle='#abc1bc24';ctx.lineWidth=.7;ctx.setLineDash([2,5]);ctx.fillStyle='#a4babb9e';ctx.font='9px "IBM Plex Mono",monospace';ctx.textAlign='left';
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
        const size=city?(rank===1?15:12):waterName?(rank===1?17:12):aid?10:11;
        ctx.font=(waterName?'italic ':city?'600 ':'500 ')+size+'px '+(waterName?'Georgia,serif':'"DM Sans",sans-serif');
        const hw=ctx.measureText(name).width/2+5,rect=[x-hw,y-size-3,x+hw,y+4];
        if(x<-hw||x>w+hw||y<-5||y>h+12||boxes.some(b=>overlap(b,rect)))continue;
        boxes.push(rect);seen.add(l.name);
        if(['port','aid','landmark','island'].includes(l.kind)){ctx.beginPath();ctx.arc(x,y+4,aid?1.8:1.4,0,Math.PI*2);ctx.fillStyle=aid?'#b8aa76':'#96b3b4';ctx.fill();}
        drawName(ctx,name,x,y,{font:ctx.font,color:waterName?'#93b6c1':city?'#c0d1cd':aid?'#c1b995':'#adc0be',width:waterName?2.5:3});
      }
    }
    drawFleet(ctx){
      const {w,h,z,scale}=this.view;this.marks=[];const labels=[];
      const selected=this.frames.find(f=>f.id===this.selected);
      for(const f of this.frames){
        const [x,y]=this.project(f.lon,f.lat),focus=f.id===this.selected;
        const near=x>=-130&&x<=w+130&&y>=-130&&y<=h+130;
        const color=M.byId[f.group].color;
        if(this.layers.trails&&(near||focus))for(const run of M.trail(f,this.time,this.trailLength,this.dataOptions)){
          ctx.globalAlpha=focus?.88:.48;this.line(ctx,run,color,focus?2.2:1.25);
        }ctx.globalAlpha=1;
        if(!near)continue;
        if(this.layers.vectors&&f.cog!=null&&f.sog>=1){
          const length=f.sog*.1*1852*scale/(40075017*Math.cos(f.lat*rad)),angle=f.cog*rad;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+length*Math.sin(angle),y-length*Math.cos(angle));ctx.setLineDash([3,3]);ctx.lineWidth=1;ctx.strokeStyle=color;ctx.stroke();ctx.setLineDash([]);
        }
        const underway=f.sog>=1,known=f.drawCourse!=null;
        const real=(f.v.length||0)*scale/(40075017*Math.cos(f.lat*rad));
        const len=M.clamp(Math.max(real,(underway?11:7)+(z>12?2:0)),5,180);
        const beam=M.clamp((f.v.width||0)*scale/(40075017*Math.cos(f.lat*rad)),len*.29,len*.68);
        ctx.save();ctx.translate(x,y);ctx.rotate((f.drawCourse||0)*rad);ctx.fillStyle=color;ctx.lineWidth=focus?1.5:1.05;ctx.strokeStyle='#132933';
        ctx.globalAlpha=f.kind==='Last report'&&f.age>300?.62:1;ctx.beginPath();
        if(known){ctx.moveTo(0,-len*.62);ctx.lineTo(beam*.51,-len*.05);ctx.lineTo(beam*.44,len*.42);ctx.lineTo(-beam*.44,len*.42);ctx.lineTo(-beam*.51,-len*.05);}
        else{ctx.moveTo(0,-len*.43);ctx.lineTo(len*.36,0);ctx.lineTo(0,len*.43);ctx.lineTo(-len*.36,0);}
        ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
        const r=Math.max(9,Math.min(65,len*.55));this.marks.push({x,y,r,f});
        if(focus||f.id===this.hover){ctx.beginPath();ctx.strokeStyle=focus?'#f8f2cc':'#e4efea';ctx.lineWidth=1.35;ctx.arc(x,y,r+3,0,Math.PI*2);ctx.stroke();}
        if(focus||(this.layers.names&&((z>=11.75&&underway)||(z>=13.75))&&f.name!==f.id))labels.push({x,y,r,f,focus});
      }
      const boxes=[];labels.sort((a,b)=>Number(b.focus)-Number(a.focus)||(b.f.sog||0)-(a.f.sog||0));
      for(const l of labels){
        const size=l.focus?12:10,name=l.f.name;ctx.font=(l.focus?'600 ':'500 ')+size+'px "DM Sans",sans-serif';
        const width=ctx.measureText(name).width,tx=l.x+l.r+5,ty=l.y-4,b=[tx-2,ty-size-1,tx+width+2,ty+3];
        if(!l.focus&&boxes.some(other=>overlap(other,b)))continue;boxes.push(b);
        ctx.textAlign='left';ctx.lineJoin='round';ctx.strokeStyle='#132a34';ctx.lineWidth=3.3;ctx.fillStyle=l.focus?'#fff2c7':'#d3e2df';ctx.strokeText(name,tx,ty);ctx.fillText(name,tx,ty);
      }
      if(selected&&!this.marks.some(m=>m.f.id===selected.id))this.hover=null;
      if(selected&&this.pass){
        const {target,ownPoint,targetPoint}=this.pass;
        ctx.save();ctx.setLineDash([5,5]);this.line(ctx,[[selected.lon,selected.lat],ownPoint],'#f6ce85',1.6);
        this.line(ctx,[[target.lon,target.lat],targetPoint],'#f6ce85',1.6);ctx.setLineDash([]);
        this.line(ctx,[ownPoint,targetPoint],'#fff0c8',2.5);
        for(const p of [ownPoint,targetPoint]){const [x,y]=this.project(...p);ctx.beginPath();ctx.arc(x,y,3.5,0,Math.PI*2);ctx.strokeStyle='#ffdc9c';ctx.lineWidth=1.5;ctx.stroke();}
        ctx.restore();
      }
      if(this.ruler.length){
        const points=this.ruler.map(p=>[p.lng,p.lat]);if(points.length===2){ctx.setLineDash([6,4]);this.line(ctx,points,'#f6d394',1.7);ctx.setLineDash([]);}
        for(const [lon,lat] of points){const [x,y]=this.project(lon,lat);ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle='#f8d08d';ctx.fill();ctx.strokeStyle='#1b3139';ctx.lineWidth=1.5;ctx.stroke();}
      }
    }
    hit(point){let best=null,score=Infinity;for(const mark of this.marks){const d=Math.hypot(mark.x-point.x,mark.y-point.y);if(d<=mark.r+5&&d<score){best=mark;score=d;}}return best;}
    pointer(e){const hit=this.hit(e.containerPoint),id=hit?.f.id||null;
      if(id!==this.hover){this.hover=id;this.invalidate(false);}
      this.el.style.cursor=this.measure?'crosshair':hit?'pointer':'';
      this.callbacks.hover?.(this.measure?null:hit,e.containerPoint);
      this.callbacks.coord?.(e.latlng,this.depthAt(e.latlng.lng,e.latlng.lat));
    }
    click(e){
      if(this.measure){
        if(this.ruler.length===2)this.ruler.length=0;this.ruler.push(e.latlng);this.invalidate(false);
        if(this.ruler.length===2){const [a,b]=this.ruler;this.callbacks.measured?.(M.nm(a.lng,a.lat,b.lng,b.lat),M.bearing(a.lng,a.lat,b.lng,b.lat));}else this.callbacks.measured?.();
        return;
      }
      const hit=this.hit(e.containerPoint);this.callbacks.select?.(hit?.f||null);
      this.inspect=hit?null:e.latlng;if(this.inspect)this.callbacks.inspect?.(e.latlng,this.depthAt(e.latlng.lng,e.latlng.lat));
    }
    setMeasure(on){this.measure=on;this.ruler=[];this.el.style.cursor=on?'crosshair':'';this.invalidate(false);}
  }
  globalThis.TrafficChart=Chart;
})();
