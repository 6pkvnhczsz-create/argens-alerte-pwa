import {estimate,outlookVersion,horizons} from './river-outlook-model.mjs';
import {profiles} from './river-outlook-data.mjs';
import {regionalDay} from './rain-regional-history.mjs';

const H=3600000,M=60000,station='Y531201001';
const finite=Number.isFinite;
const hour=t=>Math.floor(t/H)*H;
const iso=t=>new Date(t).toISOString();

// Météo-France sync at :31 requests the preceding full hour. Use the same
// fixed observation lag as in the replay, with a second check for late arrivals.
export function rainContext(rows,t,issued){
 const end=hour(t-91*M), series=new Map();
 for(const r of rows){
  const at=Date.parse(r.hour_utc),received=Date.parse(r.inserted_at);
  if(!finite(received)||received>issued||!finite(at)||at%H||at<=end-24*H||at>end||
     !finite(r.rain_mm)||r.rain_mm<0||r.rain_mm>400)continue;
  if(!series.has(r.station_id))series.set(r.station_id,[]);
  series.get(r.station_id).push({t:at,rain_mm:r.rain_mm});
 }
 const day=regionalDay(series,end,end);
 return day?{end,mm:day.mm,count:day.amounts.filter(finite).length,amounts:day.amounts}:null;
}

export function project(points,rows,now){
 const series=points.filter(r=>finite(r.observed_at)&&r.observed_at<=now&&finite(r.archived_at)&&r.archived_at<=now&&
  finite(r.level_mm)).sort((a,b)=>a.observed_at-b.observed_at);
 const p=series.at(-1),at=p?.observed_at;
 const rain=rainContext(rows,at>=now-15*M?at:now,now);
 const out={series,at,mm:p?.level_mm,rain,issued:now,steps:[]};
 if(!p)return {...out,reason:'Keine aktuelle Pegelmessung verfügbar.'};
 if(now-at>15*M)return {...out,reason:'Der letzte Pegel ist älter als 15 Minuten.'};
 const distance=q=>Math.abs(q.observed_at-(at-H));
 const prev=series.filter(q=>distance(q)<=10*M).sort((a,b)=>distance(a)-distance(b)||b.observed_at-a.observed_at)[0];
 if(!prev)return {...out,reason:'Der Vergleichswert von vor etwa einer Stunde fehlt.'};
 out.prior=prev.observed_at;
 out.rate=Math.round((p.level_mm-prev.level_mm)/((at-prev.observed_at)/H));
 if(prev.level_mm<850||prev.level_mm>5100)return {...out,reason:'Der frühere Pegel liegt außerhalb des Prüfbereichs.'};
 out.steps=estimate(profiles,p.level_mm,out.rate,rain?.mm);
 if(out.steps.length<horizons.length)out.reason='Pegel, Änderung oder Schätzung außerhalb des Prüfbereichs.';
 return out;
}

export async function collectOutlook(db,now=Date.now()){
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
 const points=tables.has('river_forecast_archive')?(await db.prepare(
  `SELECT observed_at,level_mm,archived_at FROM river_forecast_archive WHERE station=? AND model_version='station-v1'
    AND observed_at BETWEEN ? AND ? ORDER BY observed_at`).bind(station,now-6*H,now).all()).results:[];
 let rows=[];
 if(tables.has('forecast_shadow_rain')){
  try{
   rows=(await db.prepare('SELECT * FROM forecast_shadow_rain WHERE hour_utc BETWEEN ? AND ?')
    .bind(iso(hour(now)-27*H),iso(hour(now))).all()).results;
  }catch{ /* no regional weighting when the optional station archive is offline */ }
 }
 const {series,...out}=project(points,rows,now);
 if(!out.steps.length)return {series,...out};
 // One immutable, forward-only issuance per gauge observation. A concurrent
 // page view, later station import or cron retry must never rewrite it.
 try{
  if(!tables.has('river_outlook'))await db.prepare(`CREATE TABLE IF NOT EXISTS river_outlook(
    version TEXT NOT NULL,origin INTEGER NOT NULL,issued INTEGER NOT NULL,payload TEXT NOT NULL,
    PRIMARY KEY(version,origin))`).run();
  await db.prepare('INSERT OR IGNORE INTO river_outlook(version,origin,issued,payload) VALUES(?,?,?,?)')
   .bind(outlookVersion,out.at,out.issued,JSON.stringify(out)).run();
  const saved=await db.prepare('SELECT payload FROM river_outlook WHERE version=? AND origin=?')
   .bind(outlookVersion,out.at).first();
  const frozen=JSON.parse(saved.payload);
  if(frozen.mm!==out.mm||frozen.issued>now)return {...out,series,steps:[],reason:'Die Messung wurde korrigiert. Warte auf den nächsten Pegel.'};
  return {series,...frozen};
 }catch(error){
  console.error('Outlook archive unavailable',error?.name);
  return {...out,series,unsaved:true};
 }
}

export async function verifyOutlook(db,now=Date.now()){
 const result={};
 // The archive key starts with station, observed_at. Bound the join around
 // each target, break ties towards the later reading as in the offline replay.
 for(const h of horizons){
  const path='$.steps['+horizons.indexOf(h)+'].level';
  const sql=`WITH forecast AS (
    SELECT origin,issued,origin+? AS target,json_extract(payload,'$.mm') AS start_mm,
     json_extract(payload,'${path}') AS prediction,json_extract(payload,'$.rate') AS rate
    FROM river_outlook WHERE version=? AND origin BETWEEN ? AND ?
   ), paired AS (
    SELECT f.*,g.level_mm AS actual,ROW_NUMBER() OVER (PARTITION BY origin
     ORDER BY ABS(g.observed_at-f.target),g.observed_at DESC) AS priority
    FROM forecast f CROSS JOIN river_forecast_archive g
    WHERE f.prediction IS NOT NULL AND g.station=? AND g.model_version='station-v1'
     AND g.observed_at BETWEEN f.target-300000 AND f.target+300000
     AND g.observed_at>f.issued AND g.archived_at>f.issued AND g.archived_at<=? AND g.level_mm IS NOT NULL
   ) SELECT COUNT(*) AS n,AVG(ABS(actual-prediction))/10 AS mae,
     AVG(ABS(actual-start_mm))/10 AS persistence,
     COUNT(CASE WHEN rate>=50 THEN 1 END) AS rapid,
     AVG(CASE WHEN rate>=50 THEN ABS(actual-prediction) END)/10 AS rapidMae
    FROM paired WHERE priority=1`;
  result[h]=await db.prepare(sql).bind(h*H,outlookVersion,now-30*24*H,now-h*H-30*M,station,now).first();
 }
 return result;
}
