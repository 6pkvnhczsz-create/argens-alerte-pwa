import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {analyse,comparisonIndex,refresh,refreshRecent} from '../../rain-event-analysis.mjs';
import {rainReport} from '../../rain-report.mjs';
import {eventPage} from './rain-events.mjs';
import {rainTeaser} from './rain-event-page.mjs';

const H=3600000,M=60000,D=24*H,A=Date.parse('2026-12-30T12:00:00+01:00');
function event(days,extra={}){
 const start=A+days*D,stop=start+14*H;
 return {id:String(start),start,to:start+2*H,stop,until:stop,ref:false,complete:true,base:1600,baseAt:start,
  peakAt:start+7*H,peak:1850,delta:25,riseAt:start+90*M,trace:[],rain:{mm:18,partial:false},
  burst:{mm:16,start:start+10*M,end:start+70*M},hourAt:start,maxHour:15,gap:false,
  before:{24:{mm:12,partial:false}},soil:[{sensor:1,pct:34}],
  steps:{60:{mm:15,burst:15,delta:2},120:{mm:18,burst:16,delta:6}},...extra};
}
test('compare fixed references on clock hours and keep snapshots separate from full archives',async()=>{
 const e=event(0);
 const compare=comparisonIndex([e]);
 const c=compare(e);
 assert.equal(c.fixed.length,2);
 assert.deepEqual(c.fixed.map(r=>r.hourDifference),[0.5,-1.5]);
 assert.deepEqual(c.fixed.map(r=>r.source),['snapshot','snapshot']);
 assert.equal(c.current.peak,6*H);assert.equal(c.fixed[1].peak,8*H);
 assert.equal(c.fixed[1].rise,20*M);assert.equal(c.fixed[0].rise,null);
 assert.equal(c.fixed[1].mm,19.2);
 assert.equal(c.learned,true);assert.equal(c.matched,0);
 const first=event(-12,{id:'ref-20261218',ref:true,number:'01',maxHour:18});
 const archive=comparisonIndex([first])(e);
 assert.equal(archive.fixed[0].source,'archive');
 assert.equal(archive.fixed[0].hourDifference,-3);
 const night=event(-11,{start:Date.parse('2026-12-19T22:00:00+01:00'),to:Date.parse('2026-12-20T05:00:00+01:00')});
 assert.deepEqual(compare(night).overlaps,['02']);
 assert.deepEqual(compare(night).fixed.map(r=>r.number),['01']);
 assert.equal(compare(event(-13)).fixed.length,0);
 const html=await eventPage([e],false,null,A+15*H).text();
 assert.match(html,/0,5 mm mehr als bei Referenz 01 und 1,5 mm weniger als bei Referenz 02/);
 assert.match(html,/Messlücken/);assert.doesNotMatch(html,/undefined|NaN|Infinity/);
});
test('pending phases compare identical elapsed windows without using later river outcomes',()=>{
 const pending=event(0,{complete:false,stop:A+2*H,steps:{60:{mm:12,burst:12,delta:3},120:{mm:17,burst:15,delta:7}}});
 const past=event(-2,{delta:123,peak:2830});
 const c=comparisonIndex([past,pending])(pending);
 assert.equal(c.minutes,120);assert.equal(c.best.then.delta,6);assert.equal(c.best.now.delta,7);
 assert.equal(c.best.peak,null);assert.equal(c.learned,false);
 assert.equal(comparisonIndex([pending])(event(1)).eligible,0);
 const short=event(-3,{steps:{60:{mm:13,burst:13,delta:8}}});
 assert.equal(comparisonIndex([short])(pending).minutes,60);
 assert.equal(comparisonIndex([{...past,steps:{}}])(pending).minutes,null);
 assert.equal(comparisonIndex([past])({...pending,steps:{}}).best,null);
 assert.equal(comparisonIndex([past])({...pending,rainStale:true}).best,null);
});
test('exclude gaps, old duplicates, following events, shortened observations and unrelated starting conditions',()=>{
 const subject=event(0);
 const old=event(-2);
 const samples=[old,event(-3,{gap:true}),event(-4,{rain:{mm:20,partial:true}}),event(-5,{uncertainTime:true}),
  event(-6,{complete:false}),event(-7,{stop:A-7*D+8*H}),event(-8,{base:2200}),
  event(-9,{rain:{mm:48}}),event(-10,{burst:{mm:6}}),event(1),subject,old,
  event(-1,{stop:A+M,until:A+M})];
 const c=comparisonIndex(samples)(subject);
 assert.equal(c.eligible,4);assert.equal(c.matched,1);assert.equal(c.best.start,old.start);
 assert.equal(c.stats,null);
 const overlap=event(-2.05);
 assert.equal(comparisonIndex([old,overlap])(subject).matched,1);
 const missing=comparisonIndex([old])({...subject,base:null,delta:null});
 assert.equal(missing.best,null);assert.equal(missing.learned,false);
 assert.equal(missing.current.base,null);assert.equal(missing.current.delta,null);
});
test('rank by measured conditions, never by outcome or soil values from another channel',()=>{
 const subject=event(0);
 const other=event(-1,{delta:25,soil:[{sensor:1,pct:93}],before:{24:{mm:96,partial:false}}});
 const similar=event(-2,{delta:72,soil:[{sensor:1,pct:34}]});
 const c=comparisonIndex([similar,other])(subject);
 assert.equal(c.best.start,similar.start);assert.equal(c.best.then.delta,72);
 assert.deepEqual(c.best.soil,[{sensor:1,previous:34,current:34}]);
 const noSoil=comparisonIndex([event(-2,{soil:[{sensor:2,pct:34},{sensor:1,raw:2800}],before:{24:{mm:0,partial:true}}})])(subject);
 assert.equal(noSoil.best.priorMm,null);assert.deepEqual(noSoil.best.soil,[]);
});
test('medians and ranges require three independent actual readings for each metric',()=>{
 const current=event(0);
 const a=event(-1,{delta:12}),b=event(-2,{delta:25}),c=event(-3,{delta:75,riseAt:null});
 assert.equal(comparisonIndex([a,b])(current).stats,null);
 const result=comparisonIndex([a,b,c])(current);
 assert.deepEqual(result.stats.delta,{n:3,median:25,min:12,max:75});
 assert.equal(result.stats.rise,null);assert.equal(result.stats.peak.n,3);
 assert.equal(result.stats.peak.median,350*M);
});
test('the 5-minute job uses older cases without an admin visit and promotes a clean event only at the end',async()=>{
 const sql=new DatabaseSync(':memory:');
 const db={prepare(q){
  const stmt=sql.prepare(q);let params=[];
  return {bind(...v){params=v;return this;},all:()=>({results:stmt.all(...params)}),run:()=>stmt.run(...params)};
 },batch:v=>v.map(q=>q.run())};
 sql.exec("CREATE TABLE river_forecast_archive(observed_at INTEGER,level_mm INTEGER,station TEXT,model_version TEXT);CREATE TABLE local_rain_history(checked_at INTEGER,today_mm REAL)");
 const readings=[];
 for(let i=0;i<=180;i++){
  const checked_at=A+i*5*M,today_mm=i===0?0:i<13?15:18;
  readings.push({checked_at,today_mm});
  sql.prepare("INSERT INTO local_rain_history VALUES(?,?)").run(checked_at,today_mm);
  sql.prepare("INSERT INTO river_forecast_archive VALUES(?,?,'Y531201001','station-v1')").run(checked_at,1600+Math.min(i*2,400));
 }
 const early=A+H;
 const doPoll=async now=>refreshRecent(db,[],rainReport(readings,[],now),now);
 const read=()=>JSON.parse(sql.prepare("SELECT payload FROM garden_river_events WHERE id=?").get(String(A)).payload);
 await doPoll(early);
 assert.equal(read().comparison.fixed.length,2);assert.equal(read().comparison.matched,0);
 const prior=event(-5);
 sql.prepare('INSERT INTO garden_river_events VALUES(?,?,?,?)').run(prior.id,prior.start,prior.stop,JSON.stringify(prior));
 await doPoll(early);
 const first=read();
 assert.equal(first.steps[60].mm,15);assert.equal(first.steps[60].delta,2.4);
 assert.equal(first.comparison.best.start,prior.start);assert.equal(first.comparison.minutes,60);
 assert.equal(first.comparison.learned,false);
 const end=A+13*H+5*M;
 await doPoll(end);
 const done=read();
 assert.equal(done.comparison.learned,true);assert.equal(done.comparison.minutes,0);
 assert.equal(done.comparison.best.start,prior.start);
 await doPoll(end);assert.deepEqual(read(),done);
 await refresh(db,[],end);
 assert.equal(read().comparison.matched,1);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM garden_river_events WHERE id LIKE 'ref-%'").get().n,2);
 sql.close();
});
test('a positive increment straddling a checkpoint is never split or guessed',()=>{
 const spans=[{a:A,b:A+10*M,mm:6},{a:A+10*M,b:A+22*M,mm:2},{a:A+22*M,b:A+H,mm:0}];
 const levels=Array.from({length:13},(_,i)=>({observed_at:A+i*5*M,level_mm:1600+i*5}));
 const sample=analyse({spans,bins:new Map(),end:A+H},levels,[],[],A+H).find(e=>!e.ref);
 assert.equal(sample.steps[15],undefined);assert.equal(sample.steps[30].mm,8);
});

test('calendar-hour comparisons stay inside the details, distinct from a storm spanning the hour',async()=>{
 const e=event(0,{hourAt:A,maxHour:2,burst:{mm:14.8,start:A+55*M,end:A+110*M}});
 const html=await eventPage([e],false,null,A+15*H).text();
 const visible=html.split('id="vergleich"')[1].split('<details>')[0];
 assert.doesNotMatch(visible,/2 mm|volle Stunde/);
 assert.match(html,/14,8 mm wurden von .* Stundengrenze/);
 assert.match(html,/nur vollständige Uhrstunden/);
 assert.match(html,/Stundenwerte dieser Regenphase/);
});

test('the local rain preview keeps the latest event when a clock-hour reference is available',async()=>{
 const e=event(0);
 e.comparison=comparisonIndex([e])(e);
 const db={prepare:()=>({bind:()=>({all:async()=>({results:[{payload:JSON.stringify(e)}]})})})};
 const preview=await rainTeaser(db,A+15*H);
 assert.match(preview,/Letztes relevantes Regenereignis/);
 assert.doesNotMatch(preview,/Uhrstunden|Stundengrenze/);
});
