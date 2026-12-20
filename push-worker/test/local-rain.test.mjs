import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {archiveLocalRain,syncJournal} from '../src/local-rain.mjs';
import {rainReport} from '../../rain-report.mjs';
import {amount,hourValue,timingNote,sources} from '../../admin-worker/src/rain-display.mjs';

const minute=60000,base=Date.parse('2026-12-20T00:00:00+01:00');
const row=(min,mm,y=2,seq=1)=>({seq,checked_at:base+min*minute,today_mm:mm,yesterday_mm:y,raining:null});
function database(){
 const sql=new DatabaseSync(':memory:');
 return {sql,prepare(q){
  const stmt=sql.prepare(q);
  let args=[];
  return {bind(...values){args=values;return this;},
   run(){return stmt.run(...args);},first(){return stmt.get(...args);},
   all(){return {results:stmt.all(...args)}}};
 },batch(list){
  sql.exec('BEGIN');
  try{const r=list.map(x=>x.run());sql.exec('COMMIT');return r;}
  catch(e){sql.exec('ROLLBACK');throw e;}
 }};
}
test('all packets in a five-minute slot survive and a second channel cannot double count them',()=>{
 const stream=[row(0,0),row(1,0.3),row(2,0.6),row(4,0.9),row(5,1.2)];
 const live=[{...row(4,0.9),status:'ok'},{...row(2,10),status:'missing'}];
 const r=rainReport([row(4,0.9)],live,base+5*minute,stream);
 assert.equal(r.spans.length,4);
 assert.deepEqual(r.spans.map(x=>x.mm),[0.3,0.3,0.3,0.3]);
 assert.deepEqual(r.summary.today,{mm:1.2,partial:false});
 assert.equal(r.summary.stamp,base+5*minute);
});
test('a known midnight increment is credited to the new day once while hourly timing remains uncertain',()=>{
 const readings=[row(-60,0),row(-1,16.5),row(1,16.8),row(59,18),row(61,18)];
 const r=rainReport([],[],base+61*minute,readings);
 assert.equal(r.unassigned.length,1);assert.equal(r.unassigned[0].mm,0.3);
 assert.deepEqual(r.summary.today,{mm:1.5,partial:false});
 assert.equal(r.summary.yesterday.mm,16.5);
 for(const t of [base-3600000,base]){
  assert.match(hourValue(t,r.bins.get(t),base+61*minute,r.end,false),/Aufteilung offen/);
 }
 assert.match(timingNote(r.unassigned,base-3600000),/0,3 mm/);
 assert.equal(amount(r.summary.today),'1,5 mm');
 assert.match(timingNote(r.unassigned,base-3600000),/späteren Tag zugeordnet/);
 const withMidnight=rainReport([],[],base+61*minute,[...readings,row(0,16.5)]);
 assert.deepEqual(withMidnight.summary.today,{mm:1.5,partial:false});
 assert.equal(withMidnight.unassigned.length,0);
});
test('a rainy hour boundary is included once in the day and the rolling window',()=>{
 const readings=[row(-300,0),row(-1,0),row(1,0),row(59,3),row(61,3.3),row(63,4)];
 const r=rainReport([],[],base+63*minute,readings);
 assert.deepEqual(r.summary.today,{mm:4,partial:false});
 assert.deepEqual(r.rolling[6],{mm:4,partial:false});
 assert.equal(r.unassigned[0].midnight,false);
 const broken=rainReport([],[],base+63*minute,[row(0,2),row(1,0),row(63,0)]);
 assert.match(amount(broken.summary.today),/Datenlücke/);
 assert.equal(broken.unassigned.length,0);
});
test('irregular subminute precision, delayed 07:00 reset and unreachable packets',()=>{
 const readings=[row(0,1),row(418,3),row(421,3),row(422,3),row(424,0.3,3.3),row(425,0.6,3.3)];
 assert.deepEqual(rainReport([],[],base+425*minute,readings).summary.today,{mm:2.9,partial:false});
 const times=[0,2371,179000,315528,3503371,3600000].map((t,i)=>({...row(0,i),checked_at:base+t}));
 const r=rainReport([],[],base+3600000,[...times,row(1,null)]);
 assert.equal(r.bins.get(base).n,12);
 assert.equal(r.summary.today.partial,false);
});
test('a failed page can be retried and an outage longer than three pages is caught up',async()=>{
 const db=database();
 const entries=Array.from({length:607},(_,i)=>row(i,1,0,i+1));
 let fail=true;
 const remote={async readFloodRainPage(after){
  if(after===200&&fail)throw Error('offline');
  return {entries:entries.slice(after,after+200),more:entries.length>after+200};
 }};
 await assert.rejects(syncJournal(db,remote),/offline/);
 assert.equal(db.prepare('SELECT MAX(seq) AS n FROM local_rain_stream').first().n,200);
 fail=false;
 await Promise.all([syncJournal(db,remote),syncJournal(db,remote)]);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM local_rain_stream').first().n,607);
 const clean=database();
 assert.equal(await syncJournal(clean,remote),'catching_up');
 assert.equal(await syncJournal(clean,remote),'ok');
 assert.equal(clean.prepare('SELECT COUNT(*) AS n FROM local_rain_stream').first().n,607);
 db.sql.close();clean.sql.close();
});
test('backup polling always runs, including when the journal fails or repeats',async t=>{
 const db=database(),at=Date.now()-40000;
 const saved=[],log=t.mock.method(console,'error',()=>{});
 let polls=0,broken=true;
 const monitor={
  async readFloodRainPage(after){
   if(broken)throw Error('unavailable');
   return {entries:after?[]:[{...row(0,2),checked_at:at-120000},{...row(0,2.3,2,2),checked_at:at}],more:false};
  },
  async readFloodRain(){polls++;return {ok:true,checkedAt:new Date(at).toISOString(),todayMm:2.3,yesterdayMm:2};},
  async readFloodRainHistory(){return [];},
  async storeRainSummary(summary){saved.push(summary);}
 };
 const run=()=>archiveLocalRain({DB:db,SMART_GARDEN_MONITOR:monitor});
 await run();
 assert.equal(log.mock.callCount(),1);
 assert.equal(db.prepare('SELECT status FROM local_rain_archive').first().status,'ok');
 assert.equal(db.prepare('SELECT status FROM local_rain_sync').first().status,'error');
 broken=false;await run();await run();
 assert.equal(polls,3);assert.equal(saved.length,3);
 assert.equal(log.mock.callCount(),1);
 const records=db.prepare('SELECT * FROM local_rain_stream ORDER BY seq').all().results;
 assert.equal(records.length,2);
 assert.equal(saved[2].stamp,at);
 assert.equal(saved[2].last24.mm,0.3);
 assert.match(sources(records,db.prepare('SELECT * FROM local_rain_sync').first(),[],at-200000,Date.now()),/Aktuell · 2 Zählerstände/);
 db.sql.close();
});
test('wait for the next transfer at the top of the hour without concealing a stale sensor',()=>{
 const r=rainReport([],[],base+61*minute,[row(0,0),row(59,1.5)]);
 const bin=r.bins.get(base);
 assert.equal(hourValue(base,bin,base+61*minute,r.end,false),'1,5 mm (Abgleich läuft)');
 assert.equal(hourValue(base,bin,base+85*minute,r.end,true),'1,5 mm (Datenlücke)');
});
