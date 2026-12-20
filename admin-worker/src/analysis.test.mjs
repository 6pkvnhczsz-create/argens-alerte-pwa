import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {analysisPage,forecastSummary} from './analysis.mjs';
import {RAIN_STATIONS} from '../../rain-stations.mjs';
import {profiles,outlookCheck} from '../../river-outlook-data.mjs';
import {estimate,horizons,rateBounds} from '../../river-outlook-model.mjs';
import {collectOutlook,verifyOutlook,project,rainContext} from '../../river-outlook.mjs';

const H=3600000,M=60000,now=Date.parse('2026-12-20T09:30:00Z');
const iso=t=>new Date(t).toISOString();
const point=(observed_at,level_mm,archived_at=observed_at)=>({observed_at,level_mm,archived_at});
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE river_forecast_archive(station TEXT,model_version TEXT,observed_at INTEGER,level_mm INTEGER,
  archived_at INTEGER,PRIMARY KEY(station,observed_at,model_version));
  CREATE TABLE forecast_shadow_rain(station_id TEXT,hour_utc TEXT,rain_mm REAL,inserted_at TEXT);`);
 const db={prepare(q){
  const stmt=sql.prepare(q);let params=[];
  return {bind(...v){params=v;return this;},all(){return {results:stmt.all(...params)};},
    first(){return stmt.get(...params);},run(){return stmt.run(...params);}};
 }};
 const insert=(t,v,at=t,model='station-v1')=>sql.prepare("INSERT INTO river_forecast_archive VALUES('Y531201001',?,?,?,?)").run(model,t,v,at);
 return {sql,db,insert};
}
function stations(n,cutoff){
 return RAIN_STATIONS.slice(0,n).flatMap(([station_id])=>Array.from({length:24},(_,j)=>({
  station_id,hour_utc:iso(cutoff-j*H),rain_mm:j===2?18:0,inserted_at:iso(now-M)
 })));
}

test('replay uses sufficiently populated profiles and reports fast rises separately',()=>{
 for(const h of horizons){
  const r=outlookCheck[h];
  assert.ok(r.all.n<=r.eligible&&r.all.n>20000&&r.rapid.days>20);
  assert.ok(r.rapid.mae>r.all.mae&&r.rapid.worst>r.rapid.p90);
  assert.ok(r.rapid.mae<r.rapid.persistence);
  assert.equal(profiles[h].length,rateBounds.length+1);
  for(const p of profiles[h])for(const v of Object.values(p)){
   assert.ok(v.days>=5&&v.n>=20&&Number.isFinite(v.value));
  }
 }
 assert.notDeepEqual(estimate(profiles,2000,40,18).map(x=>x.level),estimate(profiles,2000,40,null).map(x=>x.level));
 assert.deepEqual(estimate(profiles,5200,40,18),[]);
 assert.deepEqual(estimate(profiles,2000,901,18),[]);
 assert.equal(estimate(profiles,5030,60,8).length,1);
});

test('missing, old, premature, late and unpaired observations do not produce a current estimate',()=>{
 const a=point(now-H,1700),b=point(now,1750);
 for(const rows of [[],[a],[b],[point(now-49*M,1700),b],[a,point(now+1,1740)],[a,point(now,1740,now+1)]]){
  assert.equal(project(rows,[],now).steps.length,0);
 }
 assert.equal(project([a,b],[],now+15*M).steps.length,2);
 assert.equal(project([a,b],[],now+15*M+1).steps.length,0);
 const p=project([b,point(now-65*M,1750),point(now-55*M,1695),point(now+M,2000)],[],now);
 assert.equal(p.rate,60);
 assert.equal(p.rain,null);
 assert.ok(p.steps.every(x=>x.wetDays===null&&x.level>b.level_mm));
});

test('precipitation inputs respect the 91-minute lag, received times and 8 full stations',()=>{
 const end=Date.parse('2026-12-20T07:00:00Z'),rows=stations(8,end);
 assert.equal(rainContext(rows,now,now).mm,18);
 assert.equal(rainContext(rows,now+M,now+M),null);
 rows[0].inserted_at=iso(now+M);
 assert.equal(rainContext(rows,now,now),null);
 rows[0].inserted_at=iso(now);
 rows[0].rain_mm=null;
 assert.equal(rainContext(rows,now,now),null);
 assert.equal(rainContext(rows,now,now+M),null);
});

test('first issue stays immutable even if a late station import would change the prediction',async()=>{
 const {sql,db,insert}=fixture();
 insert(now-H,1960);insert(now,2000);
 const first=await collectOutlook(db,now);
 assert.equal(first.steps.length,2);
 for(const r of stations(11,Date.parse('2026-12-20T07:00:00Z')))
  sql.prepare('INSERT INTO forecast_shadow_rain VALUES(?,?,?,?)').run(r.station_id,r.hour_utc,r.rain_mm,iso(now+M));
 assert.deepEqual(await collectOutlook(db,now+M),first);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM river_outlook').get().n,1);
 sql.prepare('UPDATE river_forecast_archive SET level_mm=2050 WHERE observed_at=?').run(now);
 assert.equal((await collectOutlook(db,now+2*M)).steps.length,0);
});

test('live scoring waits, uses a single nearest future gauge and excludes late, missing and other model matches',async()=>{
 const {db,insert}=fixture();
 insert(now-H,1900);insert(now,2000);
 const out=await collectOutlook(db,now+2*M);
 const a=out.steps[0].level;
 insert(now+H,a+500,now+H,'station-v2');
 insert(now+H-M,a+90,now+6*H);
 insert(now+H-2*M,a+70);insert(now+H+2*M,a-30);
 insert(now+3*H-6*M,a+500);
 assert.equal((await verifyOutlook(db,now+H+29*M))[1].n,0);
 const checked=await verifyOutlook(db,now+4*H);
 assert.equal(checked[1].n,1);
 assert.equal(checked[1].mae,3);
 assert.equal(checked[1].rapidMae,3);
 assert.equal(checked[3].n,0);
 assert.equal((await verifyOutlook(db,now+31*24*H))[1].n,0);
});

test('analysis shows a measured trace, a separate estimate and historical fallback, never stale numbers as current',async()=>{
 const {db,insert}=fixture();
 const read=t=>analysisPage(db,t).then(r=>r.text());
 const initial=await read(now);
 assert.match(initial,/Prognose pausiert/);
 assert.match(initial,/Letzte feste Referenz/);
 assert.match(initial,/8 Std. später/);
 assert.match(initial,/Kein Messwert/);
 insert(now-H,1900);insert(now,2000);
 const response=await analysisPage(db,now);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 const html=await response.text();
 assert.match(html,/Tendenz steigend/);
 assert.match(html,/Nur Pegeltrend/);
 assert.match(html,/Einzelne Abweichungen/);
 assert.match(html,/Vigicrues/);
 assert.match(html,/content="300"/);
 assert.doesNotMatch(html,/undefined|NaN|<script/);
 const late=await read(now+16*M);
 assert.match(late,/älter als 15 Minuten/);
 // The historical plot stays visible, but the live forecast must disappear.
 assert.doesNotMatch(late,/≈|Bis [0-9:]+ Uhr erwartet|Tendenz steigend/);
 assert.match(late,/Gemessener Pegel/);
 assert.equal(late.match(/keine Schätzung/g)?.length,2);
});

test('home reports and historical analogues stay separate from the model and no stale soil percentage leaks through',async()=>{
 const {sql,db,insert}=fixture();
 insert(now-H,1930);insert(now,2000);
 sql.exec(`CREATE TABLE local_soil_sync(id INTEGER,checked_at INTEGER,status TEXT);
 CREATE TABLE local_soil_readings(sensor INTEGER,seq INTEGER,checked_at INTEGER,pct REAL,raw REAL,offline INTEGER);
 CREATE TABLE local_rain_history(checked_at INTEGER,today_mm REAL,yesterday_mm REAL);`);
 sql.prepare("INSERT INTO local_soil_sync VALUES(1,?,'ok')").run(now);
 sql.prepare('INSERT INTO local_soil_readings VALUES (1,1,?,66.5,NULL,0)').run(now-2*H);
 sql.prepare('INSERT INTO local_rain_history VALUES (?,?,0),(?,?,0)').run(now-H,2,now,13);
 for(const r of stations(11,Date.parse('2026-12-20T07:00:00Z')))
  sql.prepare('INSERT INTO forecast_shadow_rain VALUES(?,?,?,?)').run(r.station_id,r.hour_utc,r.rain_mm*2,iso(now-M));
 const html=await (await analysisPage(db,now)).text();
 assert.match(html,/11 mm<\/b><small class="incomplete">Datenlücke/);
 assert.match(html,/veraltet/);
 assert.doesNotMatch(html,/66,5 %/);
 assert.match(html,/Regionalregen berücksichtigt/);
 assert.match(html,/stärksten regionalen Regenstunde/);
 assert.match(html,/keine Aussage zum heutigen Höchststand/);
});

test('the text and both displayed levels agree after independent centimetre rounding',async()=>{
 const {sql,db,insert}=fixture();
 insert(now-H,2037);insert(now,2086);
 for(const r of stations(11,Date.parse('2026-12-20T07:00:00Z')))
  sql.prepare('INSERT INTO forecast_shadow_rain VALUES(?,?,?,?)').run(r.station_id,r.hour_utc,r.rain_mm*2,iso(now-M));
 const html=await (await analysisPage(db,now)).text();
 assert.match(html,/2,09 m/);
 assert.match(html,/≈ 2,11 m/);
 assert.match(html,/Anstieg um etwa 2 cm/);
});

test('forecast accuracy distinguishes sample size, error and a pending horizon in everyday German',()=>{
 const one={mae:1.24,n:7,persistence:5,rapid:0};
 const html=forecastSummary({1:one,3:{n:0}}, {steps:[]});
 const visible=html.split('<details>')[0];
 assert.match(visible,/1 Stunde im Voraus/);
 assert.match(visible,/1,2 cm daneben/);assert.match(visible,/7 geprüfte Prognosen/);
 assert.match(visible,/3 Stunden im Voraus/);assert.match(visible,/Noch offen/);
 assert.doesNotMatch(visible,/Mittlerer absoluter Fehler|30 Minuten|0 cm daneben|5 cm/);
 assert.doesNotMatch(forecastSummary(null,{steps:[]}),/NaN|undefined|0 cm daneben/);
});
