import {rainReport} from '../../rain-report.mjs';
const H=3600000, D=24*H, REF=Date.parse('2026-12-18T00:00:00+01:00');
const finite=Number.isFinite;
const round=x=>Math.round(x*1000)/1000;
const time=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const stamp=t=>finite(t)?time.format(t):'–';
const num=(n,u='')=>finite(n)?n.toLocaleString('de-DE',{maximumFractionDigits:2})+u:'–';
const original={asOf:Date.parse('2026-12-18T21:24:24+01:00'),rain:45.7,hour:14.5,base:1.23,peak:1.88};
function amount(spans,start,stop){
 let mm=0,ms=0;
 for(const p of spans){
  if(p.b<=start||p.a>=stop)continue;
  if(p.mm>0&&(p.a<start||p.b>stop))continue;
  ms+=Math.min(p.b,stop)-Math.max(p.a,start);
  mm+=p.mm;
 }
 return {mm:ms?round(mm):null,partial:!ms||ms<stop-start};
}
// Keep the reference day separate from the rolling event catalogue.
export function analyse(report,river,regional,stations,now){
 const {spans,bins,end}=report;
 const windows=[];
 let last=null;
 for(const p of spans){
  if(!p.mm)continue;
  if(!last||p.a-last.to>=6*H){
   last={start:p.a,to:p.b};windows.push(last);
  }else last.to=p.b;
 }
 const list=windows.map((w,i)=>({...w,stop:Math.min(w.to+12*H,windows[i+1]?.start??Infinity)}));
 if(now>=REF)list.unshift({start:REF,to:REF+D,stop:REF+D,ref:true});
 return list.map(w=>{
  const {start,ref=false}=w;
  const to=Math.min(w.to,now),stop=Math.min(w.stop,now);
  const rain=amount(spans,start,to),prior=amount(spans,start-7*D,start);
  if(ref&&end>=start&&end<=now&&now<w.to&&now-end<=900000)rain.partial=amount(spans,start,end).partial;
  const hours=[...bins.values()].filter(b=>b.t>=Math.floor(start/H)*H&&b.t<to&&b.n===12).sort((a,b)=>a.t-b.t);
  const strongest=hours.reduce((best,b)=>!best||b.mm>best.mm?b:best,null);
  // Last substantial hour before the observed crest, independent of later showers.
  const data=river.filter(p=>p.observed_at>=start&&p.observed_at<=stop&&finite(p.level_mm));
  const first=data[0],tail=data.at(-1);
  const base=first&&first.observed_at-start<=900000?first.level_mm:null;
  const top=data.reduce((best,p)=>!best||p.level_mm>best.level_mm?p:best,null);
  let speed=null,riseAt=null,j=0,gap=!finite(base)||!tail||stop-tail.observed_at>900000;
  for(let i=0;i<data.length;i++){
   const p=data[i];
   if(i&&p.observed_at-data[i-1].observed_at>900000){gap=true;j=i;}
   if(finite(base)&&!riseAt&&p.level_mm-base>=50)riseAt=p.observed_at;
   while(j<i&&p.observed_at-data[j].observed_at>65*60000)j++;
   const dt=p.observed_at-data[j].observed_at;
   if(dt>=55*60000)speed=Math.max(speed??0,(p.level_mm-data[j].level_mm)*H/dt/10);
  }
  const main=hours.filter(b=>b.mm>=2&&b.t+H<=top?.observed_at).at(-1);
  const region=[];
  for(const [id,name] of stations){
   const rows=regional.filter(r=>r.station_id===id&&r.t>start&&r.t<=to&&finite(r.rain_mm)&&r.rain_mm>=0);
   if(rows.length)region.push({name,n:rows.length,mm:round(rows.reduce((s,p)=>s+p.rain_mm,0))});
  }
  const complete=now>=w.stop&&end>=w.stop&&!gap&&!rain.partial&&
   (ref||!amount(spans,to,w.stop).partial);
  const trace=data.filter((p,i)=>i%3===0||p===top||p===tail).map(p=>[p.observed_at,p.level_mm]);
  const bars=hours.map(b=>[b.t,b.mm]);
  return {id:ref?'ref-20261218':String(start),ref,start,to,stop,complete,rain,prior,region,gap,
   trace,bars,original:ref?original:null,
   maxHour:strongest?.mm??null,hourAt:strongest?.t??null,base,peak:top?.level_mm??null,peakAt:top?.observed_at??null,
   delta:finite(base)?(top.level_mm-base)/10:null,speed,riseAt,
   mainEnd:main?main.t+H:null,lag:main?round((top.observed_at-main.t-H)/H):null};
 });
}

export async function refresh(db,stations,now=Date.now()){
 await db.prepare('CREATE TABLE IF NOT EXISTS garden_river_events (id TEXT PRIMARY KEY, start_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL, payload TEXT NOT NULL)').run();
 const archived=await db.prepare("SELECT id FROM garden_river_events WHERE id='ref-20261218'").all();
 const since=archived.results.length?now-21*D:Math.min(now-21*D,REF-8*D);
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
 async function rows(table,where,...args){
  if(!tables.has(table))return [];
  return (await db.prepare('SELECT '+(table==='river_forecast_archive'?'observed_at,level_mm':'*')+' FROM '+table+' WHERE '+where).bind(...args).all()).results;
 }
 const live=await rows('local_rain_archive',"checked_at>=? AND status='ok'",since);
 const history=await rows('local_rain_history','checked_at>=?',since);
 const river=await rows('river_forecast_archive',"station=? AND model_version='station-v1' AND observed_at>=? ORDER BY observed_at",'Y531201001',since);
 const regional=(await rows('forecast_shadow_rain','hour_utc>=?',new Date(since).toISOString())).map(r=>({...r,t:Date.parse(r.hour_utc)}));
 const stream=await rows('local_rain_stream','checked_at>=? AND today_mm IS NOT NULL',since);
 const report=rainReport(history,live,now,stream);
 const events=analyse(report,river,regional,stations,now);
 const old=(await db.prepare('SELECT payload FROM garden_river_events ORDER BY start_ms DESC').all()).results.map(r=>JSON.parse(r.payload));
 const byId=new Map(old.map(e=>[e.id,e]));
 const writes=[];
 for(const e of events){
  const before=byId.get(e.id);
  if(!e.ref&&e.start<since+7*D&&!before)continue;
  if(before&&(e.start<since+7*D||(!e.complete&&before.complete)||(!finite(e.rain.mm)&&finite(before.rain.mm))||(!finite(e.peak)&&finite(before.peak))))continue;
  if(before?.region.length)for(const r of before.region){
   const fresh=e.region.find(v=>v.name===r.name);
   if(!fresh)e.region.push(r);
   else if(fresh.n<r.n)Object.assign(fresh,r);
  }
  const json=JSON.stringify(e);
  if(JSON.stringify(before)===json)continue;
  writes.push(db.prepare('INSERT INTO garden_river_events VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_ms=excluded.updated_ms,payload=excluded.payload WHERE excluded.updated_ms>=garden_river_events.updated_ms').bind(e.id,e.start,now,json));
  byId.set(e.id,e);
 }
 for(let i=0;i<writes.length;i+=40)await db.batch(writes.slice(i,i+40));
 // Late observations can join previously separate episodes. Keep old records
 // for audit but suppress superseded windows in the catalogue.
 return [...byId.values()].filter(e=>e.ref||!events.some(n=>!n.ref&&n.id!==e.id&&n.start<=e.start&&n.to>=e.to)).sort((a,b)=>Number(b.ref)-Number(a.ref)||b.start-a.start);
}

function chart(e){
 if(!e.trace.length)return '';
 const x=t=>Math.max(0,Math.min(600,600*(t-e.start)/Math.max(H,e.stop-e.start)));
 const high=Math.max(1,e.peak),max=Math.max(1,e.maxHour);
 const bars=e.bars.map(([t,r])=>'<rect fill="#2483b9" x="'+x(t)+'" y="'+(58-55*r/max)+'" width="'+Math.max(0,x(t+H)-x(t)-1)+'" height="'+55*r/max+'"><title>'+stamp(t)+' · '+num(r,' mm')+'</title></rect>').join('');
 const line=e.trace.map(([t,h],i)=>((!i||t-e.trace[i-1][0]>25*60000)?'M':'L')+x(t)+' '+(158-90*h/high)).join(' ');
 return '<svg viewBox="0 0 600 164" role="img" aria-label="Stundenregen oben und Pegel unten">'+bars+'<path d="M0 58H600 M0 158H600" stroke="#cadbe0"/><path d="'+line+'" stroke="#007b76" fill="none" stroke-width="2"/></svg><small>'+stamp(e.start)+' bis '+stamp(e.stop)+' · Oben volle Stunden bis '+num(e.maxHour,' mm')+' · Unten Pegel bis '+num(e.peak/1000,' m')+'</small>';
}
const rainLabel=r=>num(r.mm,' mm')+(r.partial&&finite(r.mm)?' (unvollständig)':'');
function card(e,reference,catalogue=[]){
 const title=e.ref?'Referenz 01 · 18.12.2026':stamp(e.start)+' – '+stamp(e.to);
 const status=e.complete?'Ausgewertet':e.gap||e.rain.partial?'Vorläufig · Datenlücken':'In Beobachtung';
 const metrics=[
 ['Regen',rainLabel(e.rain)],['Stärkste volle Stunde',num(e.maxHour,' mm'),stamp(e.hourAt)],
 ['Ausgangspegel',finite(e.base)?num(e.base/1000,' m'):'–'],['Höchster Messwert',finite(e.peak)?num(e.peak/1000,' m'):'–',stamp(e.peakAt)],
 ['Anstieg',num(e.delta,' cm')],['Max. Anstieg pro Stunde',num(e.speed,' cm/h')],
 ['Erstmals +5 cm',stamp(e.riseAt),e.riseAt?num((e.riseAt-e.start)/H,' h nach Beginn'):''],
 ['Ende der letzten kräftigen Stunde vor dem Maximum',stamp(e.mainEnd)],
 ['Bis zum höchsten Messwert',num(e.lag,' h')],['Regen in den 7 Tagen davor',rainLabel(e.prior)]];
 const source=e.ref?'<p class="note">Screenshot vom 18.12.2026 · Letzte Abfrage 21:24 Uhr · 45,7 mm (unvollständig), stärkste volle Stunde 01–02 Uhr mit 14,5 mm. Aus der Grafik abgelesen etwa 1,23 m zu Beginn und 1,88 m gegen 16 Uhr. Die Werte oben stammen ausschließlich aus dem Messarchiv.</p>':'';
 const nearest=e.complete&&!e.ref?catalogue.filter(p=>!p.ref&&p.complete&&p.stop<=e.start).sort((a,b)=>Math.abs(a.rain.mm-e.rain.mm)-Math.abs(b.rain.mm-e.rain.mm))[0]:null;
 const similar=nearest?'<p>Frühere Phase mit der ähnlichsten Regenmenge · '+stamp(nearest.start)+' · '+rainLabel(nearest.rain)+' · Ausgangspegel '+num(nearest.base/1000,' m')+' · Anstieg '+num(nearest.delta,' cm')+'</p>':'';
 const compare=!e.ref&&reference?.complete&&e.complete&&(e.start>=REF+D||e.to<=REF)?'<p>Abweichung gegenüber dem Referenztag · Regen '+num(e.rain.mm-reference.rain.mm,' mm')+' · Pegelanstieg '+num(e.delta-reference.delta,' cm')+' (unterschiedliche Zeiträume)</p>':'';
 return '<'+(e.ref?'section':'details')+'>'+(e.ref?'<h2>'+title+'</h2>':'<summary>'+title+' · '+rainLabel(e.rain)+' · '+num(e.delta,' cm')+'</summary>')+'<p>'+status+' · Pegelbeobachtung bis '+stamp(e.stop)+'</p><dl>'+metrics.map(([k,v,s])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd><small>'+(s||'')+'</small></div>').join('')+'</dl>'+source+compare+similar+chart(e)+'<details><summary>Regionale Messungen · Météo-France</summary><p>Summe der verfügbaren Stundenwerte nach Meldezeit. Die Anzahl kann je Station abweichen.</p>'+(e.region.map(r=>'<p>'+r.name+' · '+num(r.mm,' mm')+' aus '+r.n+' Stundenwerten</p>').join('')||'Keine Messwerte im Zeitraum.')+'</details></'+(e.ref?'section':'details')+'>';
}
export function eventPage(events,offline=false){
 const reference=events.find(e=>e.ref);
 return new Response(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Regen und Pegel · Roquebrune</title>
 <style>body{font:16px/1.45 system-ui;color:#153547;background:#f5f9fa;margin:auto;max-width:950px;padding:18px}a,summary{color:#006877;font-weight:650}summary{cursor:pointer}section,details{border:1px solid #d4e4e9;background:white;border-radius:14px;padding:16px;margin:12px 0}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(185px,100%),1fr));gap:10px}dl div,.note{background:#edf6f6;padding:12px;border-radius:9px}dd{font-weight:bold;font-size:1.28rem;margin:4px 0}small,dt{color:#496471}h2{margin:0}svg{width:100%}</style>
 <a href="/local-rain">← Lokaler Niederschlag</a><h1>Regen und Pegel · Roquebrune</h1>
 <p>Homematic am Haus und Argens Y531201001 · Ortszeit Paris. Beobachtungen liefern keine Hochwasserprognose. Für Warnungen gilt <a href="https://www.vigicrues.gouv.fr/">Vigicrues</a>.</p>
 ${offline?'<p>Archivaktualisierung fehlgeschlagen. Letzter gespeicherter Stand.</p>':''}
 ${reference?card(reference):''}
 <h2>Automatisch erkannte Regenphasen</h2>
 <p>Eine neue Phase beginnt nach mindestens sechs Stunden ohne registrierten Zuwachs. Messlücken können Phasen trennen. Der Pegel wird bis zwölf Stunden nach dem Regen oder bis zur nächsten Phase ausgewertet. Der Referenztag umfasst den Kalendertag und kann mehrere Phasen enthalten.</p>
 <p>Als kräftig zählt hier eine vollständige Stunde ab 2 mm. Der Abstand zum höchsten beobachteten Pegel beschreibt den zeitlichen Verlauf. Der maximale Anstieg nutzt Messpaare im Abstand von 55 bis 65 Minuten. Fehlende Werte erscheinen als Strich.</p>
 ${events.filter(e=>!e.ref).map(e=>card(e,reference,events)).join('')||'<p>Noch keine Regenphase im Archiv.</p>'}</html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}});
}
