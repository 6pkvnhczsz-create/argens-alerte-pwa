import {rainReport} from "../../rain-report.mjs";
const valid=v=>Number.isFinite(v)&&v>=0&&v<=966;

// A page is committed in one SQLite statement. MAX(seq) cannot acknowledge
// unwritten rows after a timeout, retry or simultaneous scheduled invocation.
export async function syncJournal(db,monitor){
 await db.prepare(`CREATE TABLE IF NOT EXISTS local_rain_stream(
  seq INTEGER PRIMARY KEY, checked_at INTEGER NOT NULL, today_mm REAL, yesterday_mm REAL, raining INTEGER
 )`).run();
 await db.prepare("CREATE INDEX IF NOT EXISTS local_rain_stream_time ON local_rain_stream(checked_at)").run();
 let after=(await db.prepare("SELECT COALESCE(MAX(seq),0) AS n FROM local_rain_stream").first()).n;
 for(let page=0;page<3;page++){
  const {entries,more}=await monitor.readFloodRainPage(after);
  if(!Array.isArray(entries)||entries.length>200||typeof more!=='boolean'||(!entries.length&&more))
   throw Error('Invalid rain journal page');
  for(const p of entries){
   if(!Number.isSafeInteger(p.seq)||p.seq<=after||!Number.isSafeInteger(p.checked_at)||p.checked_at<=0||
      !(p.today_mm===null||valid(p.today_mm))||!(p.yesterday_mm===null||valid(p.yesterday_mm))||
      ![null,0,1].includes(p.raining))throw Error('Invalid rain entry');
   after=p.seq;
  }
  if(entries.length)await db.prepare(`INSERT INTO local_rain_stream(seq,checked_at,today_mm,yesterday_mm,raining)
    SELECT json_extract(value,'$.seq'),json_extract(value,'$.checked_at'),json_extract(value,'$.today_mm'),
           json_extract(value,'$.yesterday_mm'),json_extract(value,'$.raining')
    FROM json_each(?) WHERE true ON CONFLICT(seq) DO NOTHING`).bind(JSON.stringify(entries)).run();
  if(!more)return 'ok';
 }
 return 'catching_up';
}

async function ingest(db,monitor){
 await db.prepare("CREATE TABLE IF NOT EXISTS local_rain_sync (id INTEGER PRIMARY KEY, checked_at INTEGER, status TEXT)").run();
 let status='error';
 try{status=await syncJournal(db,monitor);}
 finally{
  await db.prepare("INSERT OR REPLACE INTO local_rain_sync VALUES(1,?,?)").bind(Date.now(),status).run();
 }
}

// This separate observation remains enabled even if no journal page is available.
async function poll(env){
 const db=env.DB,slot=Math.floor(Date.now()/300000)*300000;
 await db.prepare('CREATE TABLE IF NOT EXISTS local_rain_archive (slot INTEGER PRIMARY KEY, checked_at INTEGER, today_mm REAL, yesterday_mm REAL, raining INTEGER, status TEXT NOT NULL)').run();
 let r=null;
 try{r=await env.SMART_GARDEN_MONITOR.readFloodRain()}catch(e){console.error('Private rain RPC unavailable',String(e))}
 const stamp=Date.parse(r?.checkedAt||'');
 const ok=r?.ok===true&&Number.isFinite(stamp)&&stamp<=Date.now()&&Date.now()-stamp<300000&&valid(r.todayMm);
 await db.prepare('INSERT INTO local_rain_archive(slot,checked_at,today_mm,yesterday_mm,raining,status) VALUES(?,?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET checked_at=excluded.checked_at,today_mm=excluded.today_mm,yesterday_mm=excluded.yesterday_mm,raining=excluded.raining,status=excluded.status WHERE local_rain_archive.status<>\'ok\'').bind(slot,Number.isFinite(stamp)?stamp:null,ok?r.todayMm:null,ok&&Number.isFinite(r.yesterdayMm)?r.yesterdayMm:null,ok&&typeof r.raining==='boolean'?Number(r.raining):null,ok?'ok':'missing').run();
 await db.prepare("CREATE INDEX IF NOT EXISTS local_rain_archive_time ON local_rain_archive(checked_at)").run();
}

async function history(env){
 const db=env.DB;
 await db.prepare('CREATE TABLE IF NOT EXISTS local_rain_history (checked_at INTEGER PRIMARY KEY,today_mm REAL NOT NULL,yesterday_mm REAL)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS local_rain_import_status (id INTEGER PRIMARY KEY, checked_at INTEGER, status TEXT, received INTEGER)').run();
 const previous=await db.prepare('SELECT * FROM local_rain_import_status WHERE id=1').first();
 if(!previous||previous.status!=='ok'||Date.now()-previous.checked_at>3600000){
  let status='error',received=0;
  try{
   const history=await env.SMART_GARDEN_MONITOR.readFloodRainHistory();
   if(!Array.isArray(history))throw Error('Invalid history response');
   const statements=history.filter(x=>Number.isFinite(Date.parse(x.checkedAt))&&Number.isFinite(x.todayMm)).map(x=>db.prepare('INSERT OR IGNORE INTO local_rain_history VALUES(?,?,?)').bind(Date.parse(x.checkedAt),x.todayMm,Number.isFinite(x.yesterdayMm)?x.yesterdayMm:null));
   received=statements.length;
   for(let i=0;i<statements.length;i+=50)await db.batch(statements.slice(i,i+50));
   status=received?'ok':'empty';
  }catch(e){console.error('Historical rain import failed',String(e))}
  await db.prepare('INSERT OR REPLACE INTO local_rain_import_status VALUES(1,?,?,?)').bind(Date.now(),status,received).run();
 }
}

// Preserve the separate legacy five-minute interval archive. The visible
// reports use the original timestamps from all three sources.
async function persistRainIntervals(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS local_rain_intervals (start_at INTEGER PRIMARY KEY,end_at INTEGER NOT NULL,mm REAL,quality TEXT NOT NULL)").run();
 const last=await db.prepare("SELECT MAX(end_at) AS t FROM local_rain_intervals").first();
 const from=last?.t??0;
 const history=(await db.prepare("SELECT checked_at,today_mm,yesterday_mm FROM local_rain_history WHERE checked_at>=?").bind(Math.max(0,from-120000)).all()).results||[];
 const live=(await db.prepare("SELECT checked_at,today_mm,yesterday_mm FROM local_rain_archive WHERE status='ok' AND checked_at>=?").bind(Math.max(0,from-120000)).all()).results||[];
 const points=new Map();
 for(const p of [...history,...live]){
  const t=Math.round(p.checked_at/300000)*300000;
  if(Number.isFinite(p.today_mm)&&Math.abs(t-p.checked_at)<=120000&&t>=from&&t<=Date.now())points.set(t,{...p,t});
 }
 const ordered=[...points.values()].sort((a,b)=>a.t-b.t),writes=[];
 for(let i=1;i<ordered.length;i++){
  const a=ordered[i-1],b=ordered[i],dt=b.t-a.t;
  let mm=b.today_mm-a.today_mm,quality='normal';
  const changed=Number.isFinite(a.yesterday_mm)&&Number.isFinite(b.yesterday_mm)&&Math.abs(b.yesterday_mm-a.yesterday_mm)>.001;
  if(changed||mm<-.001){
   const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',hourCycle:'h23'}).format(b.t);
   if(hour==='07'&&Number.isFinite(b.yesterday_mm)&&b.yesterday_mm>=a.today_mm-.001){mm=b.yesterday_mm-a.today_mm+b.today_mm;quality='reset_reconstructed';}
   else {mm=null;quality='gap';}
  }
  if(dt>1800000||Math.floor(a.t/3600000)!==Math.floor((b.t-1)/3600000)||mm===null||!Number.isFinite(mm)||mm<-.001){mm=null;quality='gap';}
  writes.push(db.prepare("INSERT OR IGNORE INTO local_rain_intervals VALUES(?,?,?,?)").bind(a.t,b.t,mm===null?null:Math.max(0,Math.round(mm*1000)/1000),quality));
 }
 for(let i=0;i<writes.length;i+=50)await db.batch(writes.slice(i,i+50));

}
export async function archiveLocalRain(env){
 const db=env.DB;
 const tasks=await Promise.allSettled([poll(env),ingest(db,env.SMART_GARDEN_MONITOR),history(env)]);
 tasks.forEach((task,i)=>{
  if(task.status==='rejected')console.error(['Rain poll','Rain journal','Rain history'][i]+' failed',String(task.reason));
 });
 const now=Date.now(),since=now-80*3600000;
 const read=async table=>(await db.prepare('SELECT * FROM '+table+' WHERE checked_at>=? ORDER BY checked_at').bind(since).all()).results||[];
 const inputs=await Promise.allSettled(['local_rain_history','local_rain_archive','local_rain_stream'].map(read));
 if(inputs.every(x=>x.status==='rejected'))throw Error('No local rain sources available');
 const [past,live,stream]=inputs.map(x=>x.value||[]);
 const report=rainReport(past,live,now,stream);
 try{await env.SMART_GARDEN_MONITOR.storeRainSummary(report.summary);}
 catch(e){console.error('Rain display sync failed',String(e))}
 try{await persistRainIntervals(db);}
 catch(e){console.error('Rain interval archive failed',String(e))}
 return report;
}
