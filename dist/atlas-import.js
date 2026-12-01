(() => {
  'use strict';
  // Reads one row at a time. NOAA fields can contain quoted commas, double quotes and line breaks.
  function* rows(text){
    let row=[],field='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
      else if(!quoted&&c===','){row.push(field);field='';}
      else if(!quoted&&(c==='\r'||c==='\n')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(s=>s.trim()))yield row;row=[];field='';}
      else field+=c;
    }
    if(quoted)throw Error('A quoted CSV field has no closing quote.');
    row.push(field);if(row.some(s=>s.trim()))yield row;
  }
  function seconds(value){
    const raw=(value||'').trim();
    if(/^\d{10}(?:\.\d+)?$/.test(raw))return Math.floor(Number(raw));
    if(/^\d{13}$/.test(raw))return Math.floor(Number(raw)/1000);
    if(!/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?)?(?:Z|[+-]\d\d:?\d\d)?$/i.test(raw))return NaN;
    let date=raw.replace(' ','T');if(!date.includes('T'))date+='T00:00:00';
    if(!/(?:Z|[+-]\d\d:?\d\d)$/i.test(date))date+='Z';
    return Date.parse(date)/1000;
  }
  function numeric(raw,low,high){
    if(raw==null||raw.trim()==='')return null;const v=Number(raw);return Number.isFinite(v)&&v>=low&&v<=high?v:null;
  }
  async function read(file){
    if(file.size>32*1024*1024)throw Error('Choose a regional extract under 32 MB.');
    const all=rows((await file.text()).replace(/^\uFEFF/,'')),first=all.next().value;
    if(!first)throw Error('This file has no rows.');
    const headers=first.map(s=>s.trim().toLowerCase().replace(/[^a-z0-9]/g,''));
    const field=(...names)=>names.map(n=>headers.indexOf(n)).find(i=>i>=0)??-1;
    const id=field('mmsi'),time=field('basedatetime','timestamp','time','datetimeutc','utc','datetime'),lon=field('lon','longitude'),lat=field('lat','latitude');
    if([id,time,lon,lat].includes(-1))throw Error('The header must include MMSI, BaseDateTime (or timestamp), LAT and LON.');
    const name=field('vesselname','shipname','name'),type=field('vesseltype','shiptype','type'),sog=field('sog','speedoverground'),cog=field('cog','courseoverground'),hdg=field('heading','trueheading');
    const length=field('length'),width=field('width','beam'),draft=field('draft','draught'),call=field('callsign');
    const fleet=new Map();let start=Infinity,end=-Infinity,skipped=0,readRows=0;
    const extent=[Infinity,Infinity,-Infinity,-Infinity];
    for(const row of all){
      if(++readRows%25000===0)await new Promise(resolve=>setTimeout(resolve,0));
      const mmsi=(row[id]||'').trim(),t=seconds(row[time]),x=numeric(row[lon],-180,180),y=numeric(row[lat],-85.05,85.05);
      if(!/^\d{9}$/.test(mmsi)||!Number.isFinite(t)||x===null||y===null){skipped++;continue;}
      const vessel=fleet.get(mmsi)||{id:mmsi,points:[],name:'',type:null,length:null,width:null,draft:null,callsign:''};
      vessel.name||=row[name]?.trim()||'';vessel.type??=numeric(row[type],0,99);vessel.callsign||=row[call]?.trim()||'';
      vessel.length??=numeric(row[length],.1,600);vessel.width??=numeric(row[width],.1,150);vessel.draft??=numeric(row[draft],.1,35);
      vessel.points.push([t,x,y,numeric(row[sog],0,102.2),numeric(row[cog],0,359.99),numeric(row[hdg],0,359)]);
      fleet.set(mmsi,vessel);start=Math.min(start,t);end=Math.max(end,t);
      extent[0]=Math.min(extent[0],x);extent[1]=Math.min(extent[1],y);extent[2]=Math.max(extent[2],x);extent[3]=Math.max(extent[3],y);
    }
    if(!fleet.size)throw Error('No rows contained a nine-digit MMSI, a valid UTC time and valid coordinates.');
    const vessels=[...fleet.values()];let count=0;
    for(const v of vessels){
      v.points.sort((a,b)=>a[0]-b[0]);const unique=[];for(const p of v.points){const t=p[0]-start;p[0]=t;if(unique.at(-1)?.[0]===t)unique.pop();unique.push(p);}v.points=unique;count+=unique.length;
    }
    const iso=t=>new Date(t*1000).toISOString();
    return {id:'local-file',title:file.name,source:{name:'Local AIS CSV',license:'User-provided file'},extent,start:iso(start),end:iso(end),initial:iso(start),vessels,
      stats:{reportCount:count,vesselCount:vessels.length,skipped},maxInterpolationGapSeconds:300,maxInterpolationSpeedKnots:65};
  }
  globalThis.TrafficCSV={read};
})();
