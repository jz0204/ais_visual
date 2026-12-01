(() => {
  'use strict';
  const TYPES=[
    {id:'cargo',label:'Cargo',color:'#56d9b0',dayColor:'#08755b'},
    {id:'passenger',label:'Passenger / HSC',color:'#ffc66d',dayColor:'#ad5115'},
    {id:'tanker',label:'Tanker',color:'#cba1ff',dayColor:'#78489e'},
    {id:'service',label:'Tug / service',color:'#64c9f1',dayColor:'#126c9a'},
    {id:'fishing',label:'Fishing',color:'#ff9287',dayColor:'#bd4351'},
    {id:'leisure',label:'Sailing / pleasure',color:'#a5bfdc',dayColor:'#526f86'},
    {id:'other',label:'Other',color:'#c8d0d3',dayColor:'#58656b'}
  ];
  const byId=Object.fromEntries(TYPES.map(t=>[t.id,t]));
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const rad=Math.PI/180,earthNM=3440.065;
  function category(code){
    if(code>=70&&code<80)return 'cargo';
    if(code>=80&&code<90)return 'tanker';
    if((code>=60&&code<70)||(code>=40&&code<50))return 'passenger';
    if(code===30)return 'fishing';
    if(code===36||code===37)return 'leisure';
    if([31,32,33,34].includes(code)||(code>=50&&code<60))return 'service';
    return 'other';
  }
  function nm(lon1,lat1,lon2,lat2){
    const a=Math.sin((lat2-lat1)*rad/2)**2+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin((lon2-lon1)*rad/2)**2;
    return 2*earthNM*Math.asin(Math.sqrt(clamp(a,0,1)));
  }
  function bearing(lon1,lat1,lon2,lat2){
    const d=(lon2-lon1)*rad,a=lat1*rad,b=lat2*rad;
    return (Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d))/rad+360)%360;
  }
  function upper(points,t){
    let low=0,high=points.length;
    while(low<high){const mid=(low+high)>>>1;if(points[mid][0]<=t)low=mid+1;else high=mid;}
    return low;
  }
  function validLeg(a,b,gap=300,speed=65){
    const dt=b[0]-a[0];
    return dt>0 && dt<=gap && nm(a[1],a[2],b[1],b[2])*3600/dt<=speed;
  }
  const segments=new WeakMap();
  function displayCourse(point){
    return point[5]??(point[3]>=.5?point[4]:null);
  }
  function segmentFor(v,a,b,gap,maxSpeed){
    const cached=segments.get(v);
    if(cached&&cached.a===a&&cached.b===b&&cached.gap===gap&&cached.maxSpeed===maxSpeed)return cached;
    const dlon=((b[1]-a[1]+540)%360)-180;
    const allowed=validLeg(a,b,gap,maxSpeed);
    let from=displayCourse(a),turn=0;
    if(allowed){
      const to=a[5]!=null?b[5]:(b[3]>=.5?b[4]:null);
      if(from!=null&&to!=null)turn=((to-from+540)%360)-180;
      if(from==null&&nm(a[1],a[2],b[1],b[2])>.006)from=bearing(a[1],a[2],b[1],b[2]);
    }
    const segment={a,b,gap,maxSpeed,dlon,allowed,from,turn};
    segments.set(v,segment);
    return segment;
  }
  function sample(v,ts,options){
    const {offset=0,gap=300,maxSpeed=65,hold=180,interpolate=true}=options||{};
    const t=ts-offset,points=v.points,i=upper(points,t)-1;
    if(i<0)return null;
    const a=points[i],b=points[i+1],age=t-a[0];
    let lon=a[1],lat=a[2],kind=age<1?'Report':'Last report',drawCourse=displayCourse(a);
    const leg=age>0&&b&&interpolate?segmentFor(v,a,b,gap,maxSpeed):null;
    if(leg?.allowed){
      const ratio=age/(b[0]-a[0]);
      lon=((a[1]+ratio*leg.dlon+540)%360)-180;
      lat=a[2]+ratio*(b[2]-a[2]);kind='Interpolated';
      drawCourse=leg.from==null?null:(leg.from+ratio*leg.turn+360)%360;
    }else if(age>hold)return null;
    return {v,id:v.id,name:v.name||v.id,type:v.type,group:v.group||category(v.type),lon,lat,sog:a[3],cog:a[4],heading:a[5],drawCourse,ts:a[0]+offset,age,kind,index:i};
  }
  function interpolateLongitude(a,b,fraction){
    return (a+fraction*(((b-a+540)%360)-180)+540)%360-180;
  }
  function trail(frame,ts,minutes,options){
    const {offset=0,gap=300,maxSpeed=65}=options||{},pts=frame.v.points,t=ts-offset,start=t-minutes*60;
    if(!minutes||!pts.length)return [];
    const first=Math.max(0,upper(pts,start)-1),last=upper(pts,t)-1,runs=[];
    let run=[];
    for(let i=first;i<=last;i++){
      const b=pts[i],a=pts[i-1];
      if(i===first && b[0]<start)continue;
      if(a && !validLeg(a,b,gap,maxSpeed)){if(run.length>1)runs.push(run);run=[];}
      if(!run.length && a && a[0]<start && b[0]>=start && validLeg(a,b,gap,maxSpeed)){
        const u=(start-a[0])/(b[0]-a[0]);
        run.push([interpolateLongitude(a[1],b[1],u),a[2]+(b[2]-a[2])*u,start+offset]);
      }
      run.push([b[1],b[2],b[0]+offset]);
    }
    if(frame.kind==='Interpolated'){
      const a=pts[frame.index];if(!run.length&&a[0]<start){const span=t-a[0];if(span>0){const u=clamp((start-a[0])/span,0,1);run.push([interpolateLongitude(a[1],frame.lon,u),a[2]+(frame.lat-a[2])*u,start+offset]);}}
      run.push([frame.lon,frame.lat,ts]);
    }
    if(run.length>1)runs.push(run);
    return runs;
  }
  function prepareArchive(data){
    const start=Date.parse(data.start)/1000,end=Date.parse(data.end)/1000,span=Math.max(1,end-start);
    const bins=new Uint32Array(96),density=new Map(),cell=.005;
    let reports=0;
    for(const v of data.vessels){
      v.group=category(v.type);
      for(const p of v.points){
        bins[clamp(Math.floor(p[0]*96/span),0,95)]++;reports++;
        const x=Math.floor(p[1]/cell),y=Math.floor(p[2]/cell),key=x+','+y;
        const mark=density.get(key);if(mark)mark.count++;else density.set(key,{lon:(x+.5)*cell,lat:(y+.5)*cell,count:1});
      }
    }
    return {data,start,end,initial:clamp(Date.parse(data.initial)/1000||start,start,end),bins,reports,density:[...density.values()],
      options:{offset:start,gap:data.maxInterpolationGapSeconds||300,maxSpeed:data.maxInterpolationSpeedKnots||65,hold:180},byId:new Map(data.vessels.map(v=>[v.id,v]))};
  }
  class LiveHistory{
    constructor(){this.vessels=new Map();this.first=null;this.updated=0;this.lastFetch=0;this.sampleCount=0;this.windowSeconds=3600;}
    ingest(feed,received){
      if(!Number.isFinite(feed.updated)||!Array.isArray(feed.vessels))throw Error('The provider response is incomplete.');
      if(this.updated && feed.updated<this.updated)return [];
      const arrivals=new Set();
      if(!this.first)this.first=feed.updated;
      if(feed.updated!==this.updated)this.sampleCount++;
      this.updated=feed.updated;this.lastFetch=received;
      const cutoff=this.updated-this.windowSeconds-300;
      for(const v of feed.vessels){
        if(!Number.isFinite(v.ts)||!Number.isFinite(v.lon)||!Number.isFinite(v.lat)||v.ts<cutoff||v.ts>received+300)continue;
        const id=String(v.id),row=this.vessels.get(id)||{id,points:[]};
        const pts=row.points;
        const previous=pts.at(-1)?.[0]??-Infinity;
        if(v.ts>previous&&v.ts<=feed.updated&&received-v.ts>=0&&received-v.ts<=120)arrivals.add(id);
        const fix=[v.ts,v.lon,v.lat,v.sog??null,v.cog??null,v.heading??null];
        const i=upper(pts,v.ts);
        if(i>0&&pts[i-1][0]===v.ts)pts[i-1]=fix;else pts.splice(i,0,fix);
        Object.assign(row,v,{id,points:pts,group:category(v.type)});this.vessels.set(id,row);
      }
      for(const [id,v] of this.vessels){
        const trim=Math.max(0,upper(v.points,cutoff)-1);if(trim)v.points.splice(0,trim);
        if(!v.points.length||v.points.at(-1)[0]<cutoff)this.vessels.delete(id);
      }
      return [...arrivals];
    }
    get start(){return Math.max(this.first||0,this.updated-this.windowSeconds);}
  }
  function closestPass(own,others,horizon=30){
    function velocity(f){
      if(f.sog==null||f.sog>65||f.sog<0||f.age>180)return null;
      if(f.sog===0)return [0,0];
      if(f.cog==null)return null;
      return [Math.sin(f.cog*rad)*f.sog,Math.cos(f.cog*rad)*f.sog];
    }
    const a=velocity(own);if(!a||Math.abs(own.lat)>80)return null;
    let best=null;
    for(const target of others){
      if(target.id===own.id||Math.abs(target.lat-own.lat)>.4)continue;
      const b=velocity(target);if(!b)continue;
      const k=60*Math.cos((own.lat+target.lat)*rad/2);
      const x=(((target.lon-own.lon+540)%360)-180)*k,y=(target.lat-own.lat)*60;
      if(Math.hypot(x,y)>20)continue;
      const vx=b[0]-a[0],vy=b[1]-a[1],v2=vx*vx+vy*vy;if(v2<.01)continue;
      const hours=-(x*vx+y*vy)/v2;
      if(hours<=0||hours*60>horizon)continue;
      const distance=Math.hypot(x+hours*vx,y+hours*vy);
      if(!best||distance<best.distance){
        best={target,distance,minutes:hours*60,ownPoint:[own.lon+hours*a[0]/k,own.lat+hours*a[1]/60],targetPoint:[target.lon+hours*b[0]/k,target.lat+hours*b[1]/60]};
      }
    }
    return best;
  }
  function boundsFor(frames){
    if(!frames.length)return null;
    const b=[Infinity,Infinity,-Infinity,-Infinity];
    for(const p of frames){b[0]=Math.min(b[0],p.lon);b[1]=Math.min(b[1],p.lat);b[2]=Math.max(b[2],p.lon);b[3]=Math.max(b[3],p.lat);}
    return b;
  }
  function coordinate(d,isLat,precision=2){
    const value=Number((Math.abs(d)*60).toFixed(precision));
    return Math.floor(value/60)+'°'+(value%60).toFixed(precision).padStart(precision?3+precision:2,'0')+'′'+(isLat?(d<0?'S':'N'):(d<0?'W':'E'));
  }
  const api={TYPES,byId,category,clamp,nm,bearing,upper,validLeg,sample,trail,prepareArchive,LiveHistory,boundsFor,coordinate,closestPass};
  globalThis.TrafficModel=api;if(typeof module!=='undefined')module.exports=api;
})();
