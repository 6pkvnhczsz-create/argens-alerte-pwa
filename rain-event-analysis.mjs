import {regionalDay,regionalMatch} from './rain-regional-history.mjs';
import {compareRain} from './rain-event-comparison.mjs';
import {rainReport} from './rain-report.mjs';

const H=3600000, D=24*H, REF=Date.parse('2026-12-18T00:00:00+01:00');
const NIGHT=Date.parse('2026-12-19T21:00:00+01:00');
const finite=Number.isFinite;
const round=x=>Math.round(x*1000)/1000;

// Keep the evidence that was available when each reference was chosen.
// The separate screenshot series is never inserted into sensor tables.
const nightHours=[0,1.2,16.5,1.2,0,0,0,0.3,0,0,0,0];
const levels=[
 ['2026-12-19T20:00',1603],['2026-12-19T21:00',1609],
 ['2026-12-19T23:20',1623],['2026-12-20T00:20',1722],
 ['2026-12-20T02:05',1798],['2026-12-20T03:05',1832],
 ['2026-12-20T08:00',2165],['2026-12-20T09:00',2157]
].map(([time,mm])=>[Date.parse(time+':00+01:00'),mm]);
export const references=[
 {id:'ref-20261218',number:'01',start:REF,to:REF+D,stop:REF+D,ref:true,
  original:{asOf:Date.parse('2026-12-18T21:24:24+01:00'),rain:45.7,hour:14.5,base:1.23,peak:1.88,
   hourAt:REF+H,peakAt:REF+16*H,delta:65,lag:14,approx:true,partial:true}},
 {id:'ref-20261219-20',number:'02',start:NIGHT,to:NIGHT+12*H,stop:NIGHT+12*H,ref:true,
  original:{asOf:Date.parse('2026-12-20T09:11:57+01:00'),rain:round(nightHours.reduce((a,b)=>a+b,0)),
   dayTotals:[23,1.5],hour:16.5,hourAt:NIGHT+2*H,partial:true,
   hours:nightHours.map((mm,i)=>[NIGHT+i*H,mm,i===2||i===3]),
   levels,base:1.609,peak:2.165,peakAt:NIGHT+11*H,delta:55.6,lag:8,
   source:'Hub’Eau · Y531201001 · river-status.json',
   snapshots:['1f0576e738e3d4b96754f43e23b369f729dde293','79d2f0571b56a8f93115498a22577d4e42164d3f',
    '9af88312c8b8fc7ad8c254c8fede93008cf2bbc5','9f84481f376abc98056855f00b2440644db79217']}}
];
function amount(spans,start,stop){
 let mm=0,ms=0,uncertain=0;
 for(const p of spans){
  if(p.b<=start||p.a>=stop)continue;
  const length=Math.min(p.b,stop)-Math.max(p.a,start);
  if(p.mm>0&&(p.a<start||p.b>stop)){uncertain+=length;continue;}
  ms+=length;mm+=p.mm;
 }
 return {mm:ms?round(mm):null,partial:!ms||ms<stop-start,ms,timing:uncertain>0&&ms+uncertain===stop-start};
}
// A probe reading is eligible only if it was received before the event.
// A later installation, an offline report or an old sample cannot fill the gap.
function soilAt(soil,t){
 const latest=new Map();
 for(const r of soil){
  if(r.checked_at>t||r.checked_at<t-H)continue;
  const old=latest.get(r.sensor);
  if(!old||r.checked_at>old.checked_at||(r.checked_at===old.checked_at&&r.seq>old.seq))latest.set(r.sensor,r);
 }
 return [...latest.values()].filter(r=>!r.offline&&(finite(r.pct)||finite(r.raw)))
  .map(({sensor,checked_at,pct,raw})=>({sensor,at:checked_at,pct,raw}));
}
function regionalTotals(entries,stations,start,to){
 const expected=Math.max(0,Math.floor(to/H)-Math.floor(start/H));
 return stations.map(([id,name])=>{
  const rows=entries.get(id)||[];
  let n=0,mm=0;
  for(const p of rows)if(p.t>start&&p.t<=to){mm+=p.rain_mm;n++;}
  return {id,name,n,expected,mm:n?round(mm):null,partial:!n||n<expected};
 });
}
// Selection for retrospective reports only. Alert thresholds are independent.
export const criteria=Object.freeze({hour:5,total:10,rise:5,breakHours:6,followHours:12});
export function reasonsFor(e){
 const reasons=[];
 if((e.burst?.mm??e.maxHour)>=criteria.hour)reasons.push('hour');
 if(e.rain?.mm>=criteria.total)reasons.push('total');
 if(e.rain?.mm>0&&e.delta>=criteria.rise)reasons.push('rise');
 return reasons;
}

// Derive both intervals on read, including for previously saved episodes.
// The first qualifying measurement is an observation, not an interpolated crossing.
// A reference snapshot uses only the readings available in that snapshot.
export function riverTiming(e,original=false){
 const snapshot=original?e.original:null;
 if(original&&!snapshot)return null;
 const burst=!original&&e.burst;
 const hourAt=original?snapshot.hourAt:e.hourAt;
 const hour=original?snapshot.hour:e.maxHour;
 const period=burst?.mm>0?burst:finite(hourAt)&&hour>0?{start:hourAt,end:hourAt+H,mm:hour}:null;
 if(!period||!finite(period.start)||!finite(period.end)||period.end<=period.start)return null;
 const trace=original?(snapshot.levels||[]).filter(([t])=>t>=e.start&&t<=snapshot.asOf):(e.trace||[]);
 const base=original?(finite(snapshot.base)?Math.round(snapshot.base*1000):null):e.base;
 const index=finite(base)?trace.findIndex(([,mm])=>finite(mm)&&mm-base>=criteria.rise*10):-1;
 const riseAt=index>=0?trace[index][0]:!original&&finite(base)?e.riseAt:null;
 const prior=index>0?trace[index-1]:null;
 const source=original?snapshot:e;
 const time=at=>finite(at)?{at,delayMs:at-period.end}:null;
 const peak=source.delta===0||(!original&&trace.length<2&&!finite(source.delta))?null:time(source.peakAt);
 return {
  period,source:original?'snapshot':burst?.mm>0?'rolling':'hour',
  base,approx:!!snapshot?.approx,
  measured:trace.length>1,flat:source.delta===0,pending:!original&&e.stop<e.until,
  rise:time(riseAt),peak,
  change:index>=0?round((trace[index][1]-base)/10):null,
  riseToPeakMs:peak&&finite(riseAt)&&peak.at>=riseAt?peak.at-riseAt:null,
  preceding:prior&&riseAt-prior[0]>15*60000?{at:prior[0],change:round((prior[1]-base)/10)}:null
 };
}

// Use a moving hour ending at each observed increase. Whole counter increments
// only, including across midnight. Never distribute a long gap by interpolation.
function rainWindows(spans,now){
 const windows=[];
 let last=null,left=0,sum=0;
 for(let i=0;i<spans.length;i++){
  const p=spans[i];
  if(!(p.mm>0)||p.b>now)continue;
  if(!last||p.a-last.to>=criteria.breakHours*H){
   last={start:p.a,to:p.b,burst:null,uncertainTime:false};
   windows.push(last);
   left=i;sum=0;
  }
  last.to=p.b;
  if(p.b-p.a>H)last.uncertainTime=true;
  sum+=p.mm;
  while(left<=i&&spans[left].a<p.b-H)sum-=spans[left++].mm;
  while(left<=i&&!spans[left].mm)left++;
  if(left<=i&&round(sum)>(last.burst?.mm??0))last.burst={mm:round(sum),start:spans[left].a,end:p.b};
 }
 return windows.map((w,i)=>({...w,stop:Math.min(w.to+criteria.followHours*H,windows[i+1]?.start??Infinity)}));
}

// Record a handful of comparable stages. Only use closed counter intervals
// and actual gauge readings, never a split rain increment or an interpolated peak.
function observedSteps(e,spans){
 const steps={};
 if(e.ref||!e.reasons.length||!finite(e.base)||e.uncertainTime)return steps;
 const local=spans.filter(s=>s.b>e.start&&s.a<e.stop);
 for(const minutes of [15,30,60,120,180,360,720,1440,2880]){
  const cutoff=e.start+minutes*60000;
  if(cutoff>e.stop)break;
  const rain=amount(local,e.start,cutoff);
  if(rain.partial||!(rain.mm>0))continue;
  const burst=rainWindows(local,cutoff)[0]?.burst;
  if(!burst)continue;
  let previous=e.start,peak=e.base,n=0,broken=false;
  for(const [t,h] of e.trace){
   if(t>cutoff)break;
   if(t-previous>900000){broken=true;break;}
   previous=t;peak=Math.max(peak,h);n++;
  }
  if(!broken&&n>=2&&cutoff-previous<=900000)steps[minutes]={mm:rain.mm,burst:burst.mm,delta:round((peak-e.base)/10)};
 }
 return steps;
}
export function comparisonIndex(events){
 const archive=distinctEpisodes(events);
 const fixed=references.map(ref=>{
  const saved=archive.find(e=>e.id===ref.id);
  return {...saved,...ref};
 });
 const history=archive.filter(e=>!e.ref&&reasonsFor(e).length);
 return e=>({...compareRain(e,history,fixed,riverTiming,criteria.followHours),
  regional:regionalMatch(e.regionalDay,e.start)});
}

export function analyse(report,river,regional,stations,now,soil=[],recentOnly=false){
 const {spans,bins,end}=report;
 const byStation=new Map();
 for(const r of regional)if(finite(r.rain_mm)&&r.rain_mm>=0&&finite(r.t)){
  if(!byStation.has(r.station_id))byStation.set(r.station_id,[]);
  byStation.get(r.station_id).push(r);
 }
 const windows=rainWindows(spans,now);
 const list=recentOnly?windows.filter(w=>w.start>=now-2*D):[...references.filter(r=>r.start<=now),...windows];
 return list.map(w=>{
  const {start,ref=false}=w;
  const to=Math.min(w.to,now),stop=Math.min(w.stop,now);
  const rain=amount(spans,start,ref&&end>=start&&end<=now&&now<w.to&&now-end<=900000?end:to);
  const before=Object.fromEntries([24,48,72,168].map(h=>[h,amount(spans,start-h*H,start)]));
  const hours=[...bins.values()].filter(b=>b.t>=Math.floor(start/H)*H&&b.t<to&&b.n===12).sort((a,b)=>a.t-b.t);
  const strongest=hours.reduce((best,b)=>!best||b.mm>best.mm?b:best,null);
  // Only for the fixed night, fill missing timestamps from the independently
  // archived Hub'Eau points. A matching D1 observation always wins.
  const readings=new Map();
  for(const [t,h] of w.original?.levels||[])if(t>=start&&t<=stop)readings.set(t,{observed_at:t,level_mm:h,backup:true});
  for(const p of river)if(p.observed_at>=start&&p.observed_at<=stop&&finite(p.level_mm))readings.set(p.observed_at,p);
  const data=[...readings.values()].sort((a,b)=>a.observed_at-b.observed_at);
  const first=data[0],tail=data.at(-1);
  const base=first&&first.observed_at-start<=900000?first.level_mm:null;
  const top=data.reduce((best,p)=>!best||p.level_mm>best.level_mm?p:best,null);
  let speed=null,riseAt=null,j=0,gap=!finite(base)||!tail||stop-tail.observed_at>900000;
  for(let i=0;i<data.length;i++){
   const p=data[i];
   if(i&&p.observed_at-data[i-1].observed_at>900000)gap=true;
   if(finite(base)&&!riseAt&&p.level_mm-base>=criteria.rise*10)riseAt=p.observed_at;
   while(j<i&&p.observed_at-data[j].observed_at>65*60000)j++;
   const dt=p.observed_at-data[j].observed_at;
   if(dt>=55*60000)speed=Math.max(speed??0,(p.level_mm-data[j].level_mm)*H/dt/10);
  }
  const main=hours.filter(b=>b.mm>=2&&b.t+H<=top?.observed_at).at(-1);
  const region=regionalTotals(byStation,stations,start,to);
  const complete=now>=w.stop&&end>=w.stop&&!gap&&!rain.partial&&(ref||!amount(spans,to,w.stop).partial);
  const trace=data.map(p=>[p.observed_at,p.level_mm]);
  const bars=hours.map(b=>[b.t,b.mm]);
  const peakLag=strongest?.mm>0&&strongest.t+H<=top?.observed_at?round((top.observed_at-strongest.t-H)/H):null;
  const event={id:w.id??String(start),ref,number:w.number??null,start,to,stop,until:w.stop,complete,
   burst:w.burst??null,uncertainTime:w.uncertainTime??false,
   rainStale:!ref&&stop<w.stop&&(!finite(end)||now-end>900000),rain,prior:before[168],before,region,gap,
   trace,bars,original:w.original??null,soil:soilAt(soil,start),peakLag,baseAt:finite(base)?first.observed_at:null,
   maxHour:strongest?.mm??null,hourAt:strongest?.t??null,base,peak:top?.level_mm??null,peakAt:top?.observed_at??null,
   delta:finite(base)&&data.length>1?round((top.level_mm-base)/10):null,speed,riseAt,
   mainEnd:main?main.t+H:null,lag:main?round((top.observed_at-main.t-H)/H):null};
  event.reasons=reasonsFor(event);
  if(!event.ref&&event.reasons.length){
   event.steps=observedSteps(event,spans);
   event.regionalDay=regionalDay(byStation,start,stop);
  }
  return event;
 });
}

// Scan one bounded week per admin reconciliation. The overlap on either
// side is for seven-day antecedents, multi-day storms and the gauge follow-up.
// Progress is committed only after the resulting events are safely persisted.
async function historicalSlice(db,tables,rows,stations,now,info){
 const sources=[['local_rain_archive',"status='ok' AND today_mm IS NOT NULL"],
  ['local_rain_history','today_mm IS NOT NULL'],['local_rain_stream','today_mm IS NOT NULL']]
  .filter(([name])=>tables.has(name));
 if(!sources.length||!tables.has('river_forecast_archive'))return null;
 const bounds=await db.prepare(sources.map(([name,filter])=>
  'SELECT min(checked_at) AS lo,max(checked_at) AS hi FROM '+name+' WHERE '+filter).join(' UNION ALL ')).all();
 const lower=bounds.results.map(p=>p.lo).filter(finite),upper=bounds.results.map(p=>p.hi).filter(finite);
 const river=(await db.prepare("SELECT min(observed_at) AS lo,max(observed_at) AS hi FROM river_forecast_archive WHERE station='Y531201001' AND model_version='station-v1' AND level_mm IS NOT NULL").all()).results[0];
 if(!lower.length||!finite(river?.lo)||!finite(river?.hi))return null;
 const first=Math.max(Math.min(...lower),river.lo-900000),last=Math.min(Math.max(...upper),river.hi,now);
 if(last<=first)return null;
 Object.assign(info,{first:Math.max(first,river.lo),last});
 const limit=Math.min(Math.floor(now/D)*D-14*D,last);
 if(limit<=first)return null;
 await db.prepare('CREATE TABLE IF NOT EXISTS garden_rain_scan (id INTEGER PRIMARY KEY, first_ms INTEGER, through_ms INTEGER, checked_ms INTEGER)').run();
 const saved=(await db.prepare('SELECT * FROM garden_rain_scan WHERE id=1').all()).results[0];
 const from=!saved||first<saved.first_ms?first:Math.max(saved.through_ms,first);
 if(from>=limit)return null;
 const to=Math.min(from+7*D,limit),lo=from-8*D,hi=Math.min(now,to+7*D);
 const series={};
 for(const [name,condition] of sources){
  series[name]=await rows(name,'checked_at BETWEEN ? AND ? AND '+condition,lo,hi);
 }
 const report=rainReport(series.local_rain_history||[],series.local_rain_archive||[],hi,series.local_rain_stream||[]);
 const data=await rows('river_forecast_archive',"station=? AND model_version='station-v1' AND observed_at BETWEEN ? AND ? ORDER BY observed_at",'Y531201001',lo,hi);
 const soil=await rows('local_soil_readings','checked_at BETWEEN ? AND ? ORDER BY checked_at,seq',lo,hi);
 const regional=(await rows('forecast_shadow_rain','hour_utc BETWEEN ? AND ?',new Date(lo).toISOString(),new Date(hi).toISOString()))
  .map(r=>({...r,t:Date.parse(r.hour_utc)}));
 const events=analyse(report,data,regional,stations,hi,soil)
  .filter(e=>!e.ref&&e.start>=from&&e.start<to&&e.until<=hi&&e.reasons.length);
 if(to<limit)info.through=to;
 return {events,save:()=>db.prepare('INSERT INTO garden_rain_scan VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET first_ms=excluded.first_ms,through_ms=excluded.through_ms,checked_ms=excluded.checked_ms WHERE excluded.checked_ms>=garden_rain_scan.checked_ms').bind(first,to,now).run()};
}

// The push Worker can reuse the 80-hour report it just built. The admin
// read and the 15-minute reconciliation still backfill older data and references.
export async function refreshRecent(db,stations,report,now=Date.now()){
 if(!report)return;
 const recent=rainWindows(report.spans,now).filter(w=>w.to>=now-(criteria.followHours+1)*H);
 if(!recent.length)return;
 // A long spell needs the full lookback to locate the first rain correctly.
 if(recent.some(w=>w.start<now-2*D))return refresh(db,stations,now);
 return refresh(db,stations,now,report);
}
export async function refresh(db,stations,now=Date.now(),recent=null,info={}){
 await db.prepare('CREATE TABLE IF NOT EXISTS garden_river_events (id TEXT PRIMARY KEY, start_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL, payload TEXT NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS garden_river_events_time ON garden_river_events(start_ms)').run();
 const read=recent?db.prepare('SELECT payload FROM garden_river_events WHERE start_ms>=?').bind(now-2*D):db.prepare('SELECT payload FROM garden_river_events ORDER BY start_ms DESC');
 const old=(await read.all()).results.map(r=>JSON.parse(r.payload));
 const byId=new Map(old.map(e=>[e.id,e]));
 // First read after migration also populates the fixed cases outside the rolling window.
 const missing=references.filter(r=>now>=r.start&&!byId.get(r.id)?.before);
 const since=recent?now-2*D:Math.min(Math.floor(now/D)*D-21*D,...missing.map(r=>r.start-8*D));
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
 async function rows(table,where,...args){
  if(!tables.has(table))return [];
  return (await db.prepare('SELECT '+(table==='river_forecast_archive'?'observed_at,level_mm':'*')+' FROM '+table+' WHERE '+where).bind(...args).all()).results;
 }
 const live=recent?[]:await rows('local_rain_archive',"checked_at>=? AND status='ok'",since);
 const history=recent?[]:await rows('local_rain_history','checked_at>=?',since);
 const river=await rows('river_forecast_archive',"station=? AND model_version='station-v1' AND observed_at>=? ORDER BY observed_at",'Y531201001',since);
 const regional=(await rows('forecast_shadow_rain','hour_utc>=?',new Date(since-D).toISOString())).map(r=>({...r,t:Date.parse(r.hour_utc)}));
 const stream=recent?[]:await rows('local_rain_stream','checked_at>=? AND today_mm IS NOT NULL',since);
 const soil=await rows('local_soil_readings','checked_at>=? ORDER BY checked_at,seq',since-H);
 const report=recent??rainReport(history,live,now,stream);
 const events=analyse(report,river,regional,stations,now,soil,!!recent);
 let backfill=null;
 if(!recent){
  try{backfill=await historicalSlice(db,tables,rows,stations,now,info);}
  catch(error){info.deferred=true;console.error('Rain history scan deferred',error?.name);}
 }
 const changed=new Set();
 const retrospective=new Set(backfill?.events||[]);
 for(const e of [...retrospective,...events]){
  const before=byId.get(e.id);
  if(!recent&&!retrospective.has(e)&&e.start<since+7*D&&(!e.ref||before?.before))continue;
  // A delayed poll must not roll a still-active episode back to an older end.
  if(before&&!e.ref&&e.to<before.to&&(!finite(report.end)||report.end<before.to))continue;
  if(before&&((!e.complete&&before.complete&&e.to<=before.to)||(!finite(e.rain.mm)&&finite(before.rain.mm))||(!finite(e.peak)&&finite(before.peak))))continue;
  // Do not lose earlier observations as the rolling source tables expire.
  if(before?.region?.length)for(const r of before.region){
   const fresh=e.region.find(v=>v.name===r.name);
   if(!fresh)e.region.push(r);
   else if(fresh.n<r.n)Object.assign(fresh,r);
  }
  if(before?.before)for(const h of [24,48,72,168]){
   if(before.before[h]?.ms>e.before[h].ms)e.before[h]=before.before[h];
  }
  if(before?.regionalDay&&before.regionalDay.end<=e.stop&&(!e.regionalDay||
     (before.regionalDay.end!==e.regionalDay.end&&before.regionalDay.mm>e.regionalDay.mm)))e.regionalDay=before.regionalDay;
  e.prior=e.before[168];
  if(before?.soil?.length&&!e.soil.length)e.soil=before.soil;
  if(before?.ref&&before.trace?.length>e.trace.length&&before.stop>=e.stop){
   for(const k of ['trace','gap','base','baseAt','peak','peakAt','delta','speed','riseAt','lag','mainEnd','peakLag'])e[k]=before[k]??null;
  }
  e.reasons=reasonsFor(e);
  changed.add(e.id);
  byId.set(e.id,e);
 }
 const needsComparison=e=>!e.ref&&reasonsFor(e).length;
 // Older events are not part of the 80-hour poll. Bring back only summary
 // data for the comparison, never the full minute-by-minute gauge curves.
 const older=recent&&events.some(needsComparison)?
  (await db.prepare("SELECT json_remove(payload,'$.trace','$.bars','$.region','$.comparison') AS payload FROM garden_river_events WHERE start_ms<?").bind(since).all()).results.map(r=>JSON.parse(r.payload)):[];
 const compare=comparisonIndex([...older,...byId.values()]);
 const saved=new Map(old.map(e=>[e.id,e]));
 const writes=[];
 for(const e of distinctEpisodes([...byId.values()])){
  const update=changed.has(e.id);
  if(!update&&(recent||!needsComparison(e)||(e.comparison&&!backfill?.events.length)))continue;
  // Also migrate archived episodes that predate automatic comparisons.
  const next=needsComparison(e)?{...e,comparison:compare(e)}:e;
  const json=JSON.stringify(next);
  byId.set(e.id,next);
  if(JSON.stringify(saved.get(e.id))===json)continue;
  writes.push(db.prepare('INSERT INTO garden_river_events VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_ms=excluded.updated_ms,payload=excluded.payload WHERE excluded.updated_ms>=garden_river_events.updated_ms').bind(e.id,e.start,now,json));
 }
 for(let i=0;i<writes.length;i+=40)await db.batch(writes.slice(i,i+40));
 if(backfill)await backfill.save();
 return distinctEpisodes([...byId.values()]);
}

// A late delivery can move a start time earlier or bridge two episodes. Keep
// older snapshots in storage without counting them again in any of the views.
export function distinctEpisodes(all){
 const automatic=all.filter(e=>!e.ref).sort((a,b)=>a.start-b.start||b.to-a.to);
 const kept=all.filter(e=>e.ref).sort((a,b)=>a.start-b.start);
 let lastEnd=-Infinity;
 for(const e of automatic){
  if(e.to<=lastEnd)continue;
  lastEnd=e.to;
  kept.push(e);
 }
 return kept.sort((a,b)=>Number(b.ref)-Number(a.ref)||(a.ref?a.start-b.start:b.start-a.start));
}

