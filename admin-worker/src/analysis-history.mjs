// Calendar days and gauge readings in the same time zone as rainReport.
// Read a bounded week at a time, keeping both sides of counter boundaries.
import {rainReport} from '../../rain-report.mjs';
import {distinctEpisodes,riverTiming,reasonsFor,references,analyse} from '../../rain-event-analysis.mjs';

const H=3600000,DAY=24*H,finite=Number.isFinite;
const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
export const localKey=t=>calendar.format(t);
const floor=t=>Math.floor(t/H)*H;
const mid=d=>Date.parse(d+'T12:00:00Z');
const shift=(d,n)=>localKey(mid(d)+n*DAY);
function valid(d){
 return /^\d{4}-\d\d-\d\d$/.test(d)&&finite(mid(d))&&localKey(mid(d))===d;
}
export function localBounds(d){
 if(!valid(d))throw new Error('Invalid local day');
 let start=mid(d),end=start;
 while(localKey(start-H)===d)start-=H;
 while(localKey(end)===d)end+=H;
 return {start,end};
}

export function gaugeStats(points,start,end,now){
 const series=points.filter(p=>p.observed_at>=start&&p.observed_at<end&&p.observed_at<=now&&finite(p.level_mm))
  .sort((a,b)=>a.observed_at-b.observed_at);
 if(!series.length)return null;
 let top=series[0],low=top,gap=top.observed_at-start>900000;
 for(const [i,p] of series.entries()){
  if(i&&p.observed_at-series[i-1].observed_at>900000)gap=true;
  if(p.level_mm>top.level_mm)top=p;
  if(p.level_mm<low.level_mm)low=p;
 }
 const last=series.at(-1);
 return {low:low.level_mm,high:top.level_mm,peakAt:top.observed_at,first:series[0].level_mm,last:last.level_mm,
  gap:gap||Math.min(now,end)-last.observed_at>900000,count:series.length};
}

const rainSources=[['local_rain_history','today_mm IS NOT NULL'],['local_rain_archive',"status='ok' AND today_mm IS NOT NULL"],['local_rain_stream','today_mm IS NOT NULL']];
const gaugeFilter="station='Y531201001' AND model_version='station-v1' AND level_mm IS NOT NULL";
async function readBlock(db,tables,start,end,now){
 const lo=start-26*H,hi=Math.min(now,end+26*H);
 const read=async(table,query)=>tables.has(table)?(await db.prepare(query).bind(lo,hi).all()).results:[];
 const [past,live,stream,gauge]=await Promise.all([
  ...rainSources.map(([table,where])=>read(table,'SELECT * FROM '+table+' WHERE checked_at BETWEEN ? AND ? AND '+where+' ORDER BY checked_at')),
  read('river_forecast_archive','SELECT observed_at,level_mm FROM river_forecast_archive WHERE '+gaugeFilter+' AND observed_at BETWEEN ? AND ? ORDER BY observed_at')
 ]);
 return {lo,hi,report:rainReport(past,live,now,stream),gauge};
}
async function archiveStart(db,tables,now){
 const bounds=rainSources.filter(([table])=>tables.has(table)).map(([table,where])=>
  'SELECT min(checked_at) AS t FROM '+table+' WHERE '+where+' AND checked_at>0');
 if(tables.has('river_forecast_archive'))bounds.push('SELECT min(observed_at) AS t FROM river_forecast_archive WHERE '+gaugeFilter+' AND observed_at>0');
 if(!bounds.length)return null;
 const origins=(await db.prepare(bounds.join(' UNION ALL ')).all()).results.map(r=>r.t).filter(t=>finite(t)&&t<=now);
 return origins.length?localKey(Math.min(...origins)):null;
}

async function savedEvents(db,tables,start,end,now){
 if(!tables.has('garden_river_events'))return [];
 // Allow for a rain response that started before the selected day.
 const rows=await db.prepare(`SELECT payload FROM garden_river_events
  WHERE start_ms<? AND updated_ms<=? AND id NOT LIKE 'ref-%' AND json_extract(payload,'$.stop')>=?
  ORDER BY start_ms DESC`).bind(end,now,start).all();
 const events=[];
 for(const r of rows.results){
  try{
   const e=JSON.parse(r.payload);
   if(!e.ref&&e.start<=now&&e.stop<=now&&reasonsFor(e).length)events.push(e);
  }catch{ /* an unreadable old record must not hide valid days */ }
 }
 return distinctEpisodes(events);
}
async function latest(db,tables,now){
 if(!tables.has('garden_river_events'))return null;
 const rows=await db.prepare(`SELECT payload FROM garden_river_events WHERE start_ms<=? AND updated_ms<=?
  AND id NOT LIKE 'ref-%' AND (json_extract(payload,'$.rain.mm')>=10 OR json_extract(payload,'$.burst.mm')>=5
  OR (json_extract(payload,'$.rain.mm')>0 AND json_extract(payload,'$.delta')>=5))
  ORDER BY start_ms DESC LIMIT 3`).bind(now,now).all();
 return distinctEpisodes(rows.results.map(r=>JSON.parse(r.payload))).find(e=>e.stop<=now&&reasonsFor(e).length);
}

function snapshot(ref){
 // These partial records are examples, never mixed into daily measurements.
 const s=ref.original;
 const points=(s.levels??[[ref.start,Math.round(s.base*1000)],[s.peakAt,Math.round(s.peak*1000)]])
  .filter(([t])=>t<=s.asOf).map(([observed_at,level_mm])=>({observed_at,level_mm}));
 const hours=s.hours??[[s.hourAt,s.hour,true]];
 const bins=new Map(hours.map(([t,mm,gap])=>[t,{mm,t,ms:H,uncertainMs:0,partial:!!gap}]));
 return {gauge:points,report:{bins,unassigned:[],end:Math.min(ref.stop,s.asOf)}};
}

export function selectedHours(params){
 const requested=params.get('stunden')??params.get('hours');
 return requested==='48'||requested==='72'?Number(requested):24;
}

export async function historyView(db,now,params=new URLSearchParams()){
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
 const today=localKey(now);
 const [first,archiveEvent]=await Promise.all([archiveStart(db,tables,now),latest(db,tables,now)]);
 const usable=d=>valid(d)&&first&&d>=first&&d<=today;
 const selected=usable(params.get('tag'))?params.get('tag'):null;
 const requested=params.get('fall');
 const fixed=references.filter(e=>e.original.asOf<=now);
 const ref=!selected&&fixed.find(e=>e.number===requested);
 const specific=!selected&&requested&&/^\d{12,13}$/.test(requested)&&+requested<=now&&+requested>0?+requested:null;
 const choice=selected??(specific&&usable(localKey(specific))?localKey(specific):null);
 let last=usable(params.get('bis'))?params.get('bis'):today;
 if(choice&&(choice>last||choice<shift(last,-6)))last=choice;
 const days=[];
 for(let i=0;i<7&&first;i++){
  const key=shift(last,-i);
  if(key<first)break;
  days.push({key,...localBounds(key)});
 }
 const oldest=days.at(-1)?.start??localBounds(today).start;
 const newest=days[0]?.end??localBounds(today).end;
 const [block,saved]=await Promise.all([readBlock(db,tables,oldest,newest,now),savedEvents(db,tables,oldest,newest,now)]);
 for(const d of days){
  d.rain=block.report.daily.get(d.key);
  d.gauge=gaugeStats(block.gauge,d.start,d.end,now);
  const stop=d.key===today?Math.min(now,block.report.stale?now:block.report.end):d.end;
  const span=stop-d.start;
  d.coverage=span>0&&d.rain?.ms?Math.min(100,Math.floor(d.rain.ms/span*100)):null;
  d.peak=null;
  for(let t=d.start;t+H<=stop;t+=H){
   const b=block.report.bins.get(t);
   if(b?.ms===H&&(!d.peak||b.mm>d.peak.mm))d.peak=b;
  }
 }
 // Also handle the time between a sensor import and the event archive update.
 const computed=analyse(block.report,block.gauge,[],[],Math.min(now,block.hi)).filter(e=>
  !e.ref&&e.start>=block.lo+6*H&&reasonsFor(e).length&&!saved.some(s=>s.start<=e.to&&s.to>=e.start));
 const events=distinctEpisodes([...saved,...computed]);
 const recent=[archiveEvent,...events].filter(Boolean).sort((a,b)=>b.start-a.start)[0];
 const picked=days.find(d=>d.key===selected);
 const overlap=picked?events.filter(e=>e.stop>picked.start&&e.start<picked.end)
  .sort((a,b)=>Number(b.to>picked.start)-Number(a.to>picked.start)||(b.burst?.mm??0)-(a.burst?.mm??0))[0]:null;
 const exact=specific&&events.find(e=>e.start===specific);
 const reference=ref||(!recent&&!picked?fixed.at(-1):null);
 const event=ref||exact||(picked?overlap:recent??reference);
 const timing=event?riverTiming(event,!!event.ref):null;
 const rollingEnd=floor(now)+H;
 const mode=picked?'day':ref||exact||(requested==='letzter'&&event)?'event':'recent';
 let start=picked?.start??rollingEnd-selectedHours(params)*H,end=Math.min(picked?.end??rollingEnd,rollingEnd);
 if(mode==='event'){
  const stop=event.ref?Math.min(event.original.asOf,event.stop):event.stop;
  start=floor(event.start)-H;
  end=Math.min(rollingEnd,floor(stop)+H);
  // Very long multi-day episodes remain accessible in the calendar.
  if(end-start>48*H){
   start=Math.max(start,Math.min(end-48*H,floor(timing?.period.end??event.to)-12*H));
   end=start+48*H;
  }
 }
 // One window for the chart, hourly readings and any uncertain increments.
 const data=mode==='event'&&event.ref?snapshot(event):
  start>=block.lo+H&&end<=block.hi+H?block:await readBlock(db,tables,start,end,now);
 const slots=[];
 for(let t=start;t<end;t+=H){
  const b=data.report.bins.get(t);
  const expected=Math.min(t+H,now)-t;
  const running=t<=now&&t+H>now;
  const partial=!!b&&(b.partial||b.uncertainMs>0||b.ms<expected-(running&&now-data.report.end<=900000?now-data.report.end:0));
  slots.push({t,mm:b?.ms?b.mm:null,partial:!!partial,running,gauge:gaugeStats(data.gauge,t,t+H,now)});
 }
 const points=data.gauge.filter(r=>r.observed_at>=start&&r.observed_at<end&&r.observed_at<=now&&finite(r.level_mm));
 const hourly=slots;
 const overlaps=data.report.unassigned.filter(p=>p.a<end&&p.b>start);
 const totals=mode==='event'&&event.ref?new Map():data.report.daily;
 return {mode,now,today,selected,last,first,days,picked,older:days.length&&days.at(-1).key>first?shift(last,-7):null,
  newer:last<today?(shift(last,7)>today?today:shift(last,7)):null,
  start,end,hourly,slots,totals,points,overlaps,event,timing,latest:recent??fixed.at(-1),fixed,
  todayRain:days.find(d=>d.key===today)?.rain,report:newest>now?block.report:null};
}
