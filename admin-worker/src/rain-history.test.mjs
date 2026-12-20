import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {regionalCases,regionalDay,regionalMatch} from '../../rain-regional-history.mjs';
import {regionalArchive as archive} from '../../rain-regional-data.mjs';
import {RAIN_STATIONS} from '../../rain-stations.mjs';
import {refresh,eventPage} from './rain-events.mjs';

const H=3600000,D=24*H,NOW=Date.parse('2026-12-20T10:00:00+01:00');
const finite=Number.isFinite;
const all=archive.cases;
function median(items){
 const sorted=items.filter(finite).sort((a,b)=>a-b);
 return (sorted[Math.floor(sorted.length/2)]+sorted[Math.floor((sorted.length-1)/2)])/2;
}
test('regional references use disjoint 48 h windows and complete rainfall stations, separate from the home archive',()=>{
 assert.deepEqual(archive.stationIds,RAIN_STATIONS.map(s=>s[0]));
 assert.equal(archive.windows,113);assert.equal(all.length,111);assert.equal(regionalCases.length,65);
 assert.equal(archive.readings,80357);
 for(const [i,c] of all.entries()){
  assert.ok(c.amounts.filter(finite).length>=8);
  assert.ok(c.mm>=20&&Math.abs(median(c.amounts)-c.mm)<0.001);
  assert.ok(c.peakAt>=c.end-D&&c.peakAt<c.end+D&&c.n>=2);
  assert.ok(c.hourAt>c.end-D&&c.hourAt<=c.end);
  assert.ok(i===0||c.end-all[i-1].end>=2*D);
  assert.equal(regionalCases.includes(c),c.gap<=360);
 }
 const top=[...regionalCases].sort((a,b)=>b.peak-a.peak).slice(0,3);
 assert.deepEqual(top.map(c=>[c.peak,c.mm,(c.peakAt-c.hourAt)/H]),[[7120,167.25,12],[6220,95.7,9.5],[6180,97.3,9]]);
});
test('a comparison requires the same eight complete stations, no missing-hour substitution or future records',()=>{
 const target=regionalCases.find(c=>c.peak===6220);
 const map=new Map();
 for(const [i,id] of archive.stationIds.entries())map.set(id,Array.from({length:24},(_,j)=>({t:NOW-j*H,rain_mm:j===4?target.amounts[i]:0})));
 const snapshot=regionalDay(map,NOW-H,NOW);
 const match=regionalMatch(snapshot,NOW-D);
 assert.equal(match.end,target.end);assert.equal(match.diff,0);assert.equal(match.count,11);
 assert.equal(regionalMatch(snapshot,archive.first),null);
 assert.equal(regionalMatch({...snapshot,mm:2},NOW),null);
 for(const id of archive.stationIds.slice(0,3))map.get(id).pop();
 assert.equal(regionalMatch(regionalDay(map,NOW-H,NOW),NOW).count,8);
 map.get(archive.stationIds[3]).pop();
 assert.equal(regionalDay(map,NOW-H,NOW),null);
 assert.equal(regionalMatch({mm:100,amounts:snapshot.amounts.map((v,i)=>i<7?v:null)},NOW),null);
});
function database(){
 const sql=new DatabaseSync(':memory:');
 const db={prepare(q){
  const stmt=sql.prepare(q);let params=[];
  return {bind(...v){params=v;return this;},all:()=>({results:stmt.all(...params)}),run:()=>stmt.run(...params)};
 },batch:v=>v.map(q=>q.run())};
 sql.exec("CREATE TABLE river_forecast_archive(observed_at INTEGER,level_mm INTEGER,station TEXT,model_version TEXT);CREATE TABLE local_rain_history(checked_at INTEGER,today_mm REAL)");
 const add=(start,missing=false)=>{
  for(let i=0;i<=168;i++){
   const t=start+i*5*60000;
   sql.prepare("INSERT INTO local_rain_history VALUES(?,?)").run(t,i===0?0:12);
   if(!missing||i>20||i<8)sql.prepare("INSERT INTO river_forecast_archive VALUES(?,?,'Y531201001','station-v1')").run(t,1500+Math.min(i,120));
  }
 };
 return {sql,db,add};
}
test('progressive home backfill reaches older weeks, excludes gappy records, and reuses the past cases immediately',async()=>{
 const {sql,db,add}=database();
 const starts=[-51,-44,-32,-5].map(d=>Date.parse('2026-12-20T09:00:00Z')+d*D);
 starts.forEach((s,i)=>add(s,i===2));
 const status={};
 const first=await refresh(db,RAIN_STATIONS,NOW,null,status);
 assert.ok(status.through);assert.equal(first.filter(e=>!e.ref).length,2);
 for(let i=0;i<6;i++)await refresh(db,RAIN_STATIONS,NOW+i+1);
 const info={};
 const done=await refresh(db,RAIN_STATIONS,NOW+10,null,info);
 assert.equal(info.through,undefined);
 assert.equal(done.filter(e=>e.ref).length,2);
 assert.deepEqual(done.filter(e=>!e.ref).map(e=>e.start),starts.slice().reverse());
 assert.equal(done.find(e=>e.start===starts[2]).comparison.learned,false);
 assert.equal(done.find(e=>e.start===starts[3]).comparison.matched,2);
 assert.equal(done.filter(e=>!e.ref&&e.comparison.learned).length,3);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM garden_river_events").get().n,6);
 const html=await eventPage(done,false,null,NOW,info).text();
 assert.match(html,/65 regionale Fälle/);
 assert.match(html,/3 zusätzliche Fälle am Haus/);
 assert.match(html,/id="region-2019-11-23"/);
 assert.doesNotMatch(html,/NaN|undefined|Infinity/);
 assert.deepEqual(await refresh(db,RAIN_STATIONS,NOW+20),done);
 sql.close();
});
test('archived cases remain available even before private telemetry is present',async()=>{
 const {sql,db}=database();
 const events=await refresh(db,RAIN_STATIONS,NOW);
 assert.equal(events.length,2);
 const html=await eventPage(events,false,null,NOW).text();
 assert.equal((html.match(/class="historical-row"/g)||[]).length,111);
 assert.match(html,/Weitere Zeiträume mit Pegellücken · 46/);
 assert.doesNotMatch(html,/NaN|undefined|Infinity/);
 sql.close();
});
