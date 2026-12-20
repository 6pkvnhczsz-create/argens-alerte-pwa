// Separate scheduled invocation, offset from the five-minute flood checks.
// No UI request, user token, GitHub run or previous reading is needed.
import {activeBackupStationCodes, MANDATORY_BACKUP_STATIONS, ingestSnapshot} from './vigicrues-snapshot.mjs';

export const BACKUP_CRON='2,7,12,17,22,27,32,37,42,47,52,57 * * * *';
const DAY=86400000;

// The signed publisher can still rescue a missing station. It should not fetch
// or overwrite healthy local deliveries when a GitHub schedule finally fires.
export async function reserveBackupStations(db,{now=Date.now()}={}){
 const listing=await activeBackupStationCodes(db,{now});
 const rows=await db.prepare(`SELECT station_code FROM vigicrues_backup_snapshots
   WHERE run_id LIKE 'cf:%' AND received_ms BETWEEN ? AND ? AND latest_ms BETWEEN ? AND ?`)
   .bind(now-10*60000,now,now-60*60000,now).all();
 const covered=new Set((rows.results||[]).map(r=>r.station_code));
 return {...listing,stations:listing.stations.filter(code=>!covered.has(code)),
  deferred:[...listing.deferred,...listing.stations.filter(code=>covered.has(code))]};
}

async function readStation(code,fetchImpl,clock){
 let url=new URL('https://www.vigicrues.gouv.fr/services/observations.json');
 url.searchParams.set('CdStationHydro',code);
 const signal=AbortSignal.timeout(12000);
 let response;
 for(let hops=0;hops<=3;hops++){
  response=await fetchImpl(url.href,{
   headers:{Accept:'application/json','User-Agent':'RiviereAlerteBackup/1.0 (+https://riviere-alerte.fr)'},
   signal,cf:{cacheTtl:0},redirect:'manual'
  });
  if(![301,302,303,307,308].includes(response.status))break;
  const location=response.headers.get('Location');
  await response.body?.cancel();
  if(!location||hops===3)throw Error('redirect_limit');
  url=new URL(location,url);
  if(!['https://www.vigicrues.gouv.fr','https://vigicrues.gouv.fr'].includes(url.origin)||
     url.username||url.password)throw Error('external_redirect');
 }
 if(!response.ok){
  if(response.body)await response.body.cancel().catch(()=>{});
  throw Error('http_'+response.status);
 }
 if(response.headers.get('Content-Type')?.includes('text/html')){await response.body?.cancel();throw Error('html')}
 const payload=await response.json();
 const series=Array.isArray(payload?.Serie)?payload.Serie.find(s=>s?.CdStationHydro===code):payload?.Serie;
 if(series?.CdStationHydro!==code||series.GrdSerie!=='H'||!Array.isArray(series.ObssHydro))throw Error('invalid_series');
 const collectedAt=clock(),samples=new Map();
 for(const row of series.ObssHydro){
  const t=row?.DtObsHydro,m=row?.ResObsHydro;
  if(!Number.isSafeInteger(t)||t<collectedAt-4*DAY||t>collectedAt+900000||
     !Number.isFinite(m)||m< -5||m>30||samples.has(t))continue;
  samples.set(t,Math.round(m*1000));
 }
 const readings=[...samples].sort((a,b)=>b[0]-a[0]).slice(0,700);
 if(readings.length<2)throw Error('insufficient_data');
 if(collectedAt-readings[0][0]>10800000)throw Error('stale');
 return {station:code,readings,collectedAt};
}

// Store diagnostics separately. Failed polls never advance the backup timestamps.
// Retain the previous successful run so the actual schedule is verifiable.
async function logAttempt(db,code,scheduled,checked,result){
 await db.prepare(`INSERT INTO vigicrues_cron_status(station_code,scheduled_ms,checked_ms,result,success_ms)
  VALUES(?,?,?,?,?) ON CONFLICT(station_code) DO UPDATE SET
  scheduled_ms=excluded.scheduled_ms,checked_ms=excluded.checked_ms,result=excluded.result,
  previous_ms=CASE WHEN excluded.success_ms IS NOT NULL THEN success_ms ELSE previous_ms END,
  success_ms=COALESCE(excluded.success_ms,success_ms)
  WHERE excluded.scheduled_ms>scheduled_ms`)
  .bind(code,scheduled,checked,result,result==='stored'?checked:null).run();
}

export async function refreshVigicruesBackups(db,scheduled,{fetchImpl=fetch,clock=Date.now}={}){
 const codes=new Set(MANDATORY_BACKUP_STATIONS);
 try{
  const {stations,deferred}=await activeBackupStationCodes(db,{now:clock()});
  // A cooldown on the external publisher does not reflect Cloudflare connectivity.
  for(const s of [...stations,...deferred])codes.add(s);
 }catch(e){console.error('Backup station discovery failed, retaining permanent stations',e.name)}
 let diagnostic=false;
 try{
  await db.prepare(`CREATE TABLE IF NOT EXISTS vigicrues_cron_status(
   station_code TEXT PRIMARY KEY,scheduled_ms INTEGER NOT NULL,checked_ms INTEGER NOT NULL,
   result TEXT NOT NULL,success_ms INTEGER,previous_ms INTEGER)`).run();
  diagnostic=true;
  await db.prepare('DELETE FROM vigicrues_cron_status WHERE checked_ms<?').bind(clock()-30*DAY).run();
 }catch(e){console.warn('Backup diagnostics maintenance failed',e.name)}
 const queue=codes.values(),results={stations:codes.size,stored:0,failed:0,ignored:0};
 async function poll(){
  for(const code of queue){
   let result,phase='fetch';
   try{
    const payload=await readStation(code,fetchImpl,clock);
    phase='store';
    const saved=await ingestSnapshot(db,payload,{now:clock(),runId:'cf:'+scheduled});
    result=saved.stored?'stored':'ignored';
    results[result]++;
   }catch(error){
    const reason=String(error?.message);
    result=/^(http_\d{3}|invalid_series|insufficient_data|stale|redirect_limit|external_redirect|html)$/.test(reason)?reason:
      error?.name==='TimeoutError'?'timeout':error?.name==='SyntaxError'?'invalid_json':phase==='store'?'storage_error':
      error?.name==='TypeError'?'request_error':'network_error';
    results.failed++;
    console.warn('Vigicrues refresh failed',code,result,error?.name);
   }
   if(diagnostic)await logAttempt(db,code,scheduled,clock(),result).catch(()=>console.warn('Unable to record backup status'));
  }
 }
 await Promise.all([poll(),poll(),poll()]);
 return results;
}
