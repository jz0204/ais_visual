(() => {
  'use strict';
  const geo=globalThis.CHART_GEOGRAPHY;
  function bounds(points){
    return points.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]);
  }
  const overlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
  const inside=(p,b)=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3];
  const shapes=(geo?.polygons||[]).map(rings=>({rings,bounds:bounds(rings[0]),edges:rings.flatMap(r=>r.slice(1).map((p,i)=>({a:r[i],b:p,bounds:bounds([r[i],p])})))}));
  function insideRing(p,r){
    let within=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++){
      const a=r[i],b=r[j];
      if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])within=!within;
    }
    return within;
  }
  function contactFraction(a,b,c,d){
    const dx=b[0]-a[0],dy=b[1]-a[1],ex=d[0]-c[0],ey=d[1]-c[1];
    const denom=dx*ey-dy*ex;
    if(Math.abs(denom)<1e-14)return null;
    const wx=c[0]-a[0],wy=c[1]-a[1],u=(wx*ey-wy*ex)/denom,v=(wx*dy-wy*dx)/denom;
    return u>=0&&u<=1&&v>=0&&v<=1?u:null;
  }
  function screen(context,path){
    const points=path.map(context.unproject);
    if(!geo?.bounds||points.some(p=>!inside(p,geo.bounds)))return {status:'outside coverage'};
    const area=bounds(points),local=shapes.filter(s=>overlap(s.bounds,area));
    const startsOnLand=local.some(s=>inside(points[0],s.bounds)&&s.rings.reduce((odd,r)=>insideRing(points[0],r)?!odd:odd,false));
    if(startsOnLand)return {status:'intersects mapped land',time:0};
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],area=bounds([a,b]);let first=Infinity;
      for(const s of local){
        if(!overlap(s.bounds,area))continue;
        for(const edge of s.edges){
          if(!overlap(edge.bounds,area))continue;
          const u=contactFraction(a,b,edge.a,edge.b);
          if(u!==null)first=Math.min(first,u);
        }
      }
      if(first<=1)return {status:'intersects mapped land',time:context.times[i-1]+first*(context.times[i]-context.times[i-1])};
    }
    return {status:'no mapped shoreline crossing'};
  }
  globalThis.screenShoreline=screen;
})();
