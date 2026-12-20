import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {rainReport} from '../../rain-report.mjs';
import {analyse,refreshRecent,distinctEpisodes,reasonsFor} from '../../rain-event-analysis.mjs';
import {eventPage,refresh} from './rain-events.mjs';
import {rainTeaser} from './rain-event-page.mjs';

const M=60000,H=60*M,A=Date.parse('2026-12-19T23:40:00+01:00');
const gauge=(minute,level_mm)=>({observed_at:A+minute*M,level_mm});
function report(points,now){
 return rainReport(points.map(([min,today_mm])=>({checked_at:A+min*M,today_mm})),[],now);
}
function episodes(points,minutes,river=[]){
 const now=A+minutes*M;
 return analyse(report(points,now),river,[],[],now).filter(e=>!e.ref);
}

test('rolling hour spans midnight, before the next clock hour is complete',()=>{
 const [event]=episodes([[0,15],[15,17.4],[25,20]],25);
 assert.equal(event.rain.mm,5);
 assert.equal(event.maxHour,null);
 assert.deepEqual(event.burst,{start:A,end:A+25*M,mm:5});
 assert.deepEqual(event.reasons,['hour']);
 assert.equal(event.until,A+25*M+12*H);
 assert.equal(event.complete,false);
 assert.equal(event.delta,null);
 assert.equal(episodes([[0,0],[39,3],[60,5]],60)[0].reasons[0],'hour');
 assert.deepEqual(episodes([[0,0],[39,3],[61,5]],61)[0].reasons,[]);
});
test('slow accumulation qualifies on total, uncertain times do not fabricate intensity',()=>{
 const [event]=episodes([[0,0],[45,3],[95,6],[150,10]],150);
 assert.deepEqual(event.reasons,['total']);
 assert.equal(event.burst.mm,4);
 const [gap]=episodes([[0,0],[121,8]],121);
 assert.equal(gap.uncertainTime,true);
 assert.equal(gap.burst,null);
 assert.deepEqual(gap.reasons,[]);
 assert.deepEqual(episodes([[0,0],[121,12]],121)[0].reasons,['total']);
 assert.deepEqual(reasonsFor({maxHour:5,rain:{mm:5}}),['hour']);
});
test('late rise promotes light rain, requires measured baseline and a second reading',()=>{
 const points=[[0,0],[5,0.3],[290,0.3]];
 const [early]=episodes(points,5,[gauge(0,1600)]);
 assert.equal(early.delta,null);
 assert.deepEqual(early.reasons,[]);
 const [before]=episodes(points,280,[gauge(0,1600),gauge(275,1649)]);
 assert.deepEqual(before.reasons,[]);
 const [after]=episodes(points,290,[gauge(0,1600),gauge(275,1649),gauge(290,1650)]);
 assert.deepEqual(after.reasons,['rise']);
 assert.equal(after.delta,5);
 assert.equal(after.gap,true);
 const [late]=episodes(points,290,[gauge(16,1600),gauge(290,1750)]);
 assert.equal(late.delta,null);
 assert.deepEqual(late.reasons,[]);
 assert.equal(episodes([[0,0],[5,0]],290,[gauge(0,1600),gauge(290,1750)]).length,0);
 assert.deepEqual(episodes(points,726,[gauge(0,1600),gauge(726,1700)])[0].reasons,[]);
});
test('six hours without increases split phases, later merged records appear once',()=>{
 const points=[[0,0],[5,1],[365,1],[370,6]];
 const [first,second]=episodes(points,370,[gauge(0,1600),gauge(370,1700)]);
 assert.equal(first.until,second.start);
 assert.deepEqual(first.reasons,[]);
 assert.equal(second.rain.mm,5);
 const merged=episodes([[0,0],[5,1],[364,1.3],[365,1.3],[370,6]],370);
 assert.equal(merged.length,1);
 assert.deepEqual(distinctEpisodes([second,merged[0]]),merged);
});
test('five-minute update persists promotions before any page visit, full refresh preserves data',async()=>{
 const sql=new DatabaseSync(':memory:');
 const db={prepare(q){
  const stmt=sql.prepare(q);let params=[];
  return {bind(...v){params=v;return this;},all:()=>({results:stmt.all(...params)}),run:()=>stmt.run(...params)};
 },batch:v=>v.map(q=>q.run())};
 sql.exec("CREATE TABLE river_forecast_archive(observed_at INTEGER,level_mm INTEGER,station TEXT,model_version TEXT);CREATE TABLE local_rain_history(checked_at INTEGER,today_mm REAL)");
 const add=(min,h)=>sql.prepare("INSERT INTO river_forecast_archive VALUES(?,?,'Y531201001','station-v1')").run(A+min*M,h);
 const points=[[0,0],[5,0.3],[10,0.3]];
 for(const [min,mm] of points)sql.prepare("INSERT INTO local_rain_history VALUES(?,?)").run(A+min*M,mm);
 const update=min=>refreshRecent(db,[],report(points,A+min*M),A+min*M);
 const read=()=>JSON.parse(sql.prepare("SELECT payload FROM garden_river_events WHERE id NOT LIKE 'ref-%'").get().payload);
 add(0,1600);await update(5);
 assert.deepEqual(read().reasons,[]);
 assert.equal(await rainTeaser(db,A+5*M),'');
 add(10,1650);await update(10);await update(10);
 assert.deepEqual(read().reasons,['rise']);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM garden_river_events").get().n,1);
 assert.match(await rainTeaser(db,A+10*M),/Pegel \+5 cm/);
 const full=await refresh(db,[],A+10*M);
 assert.equal(full.filter(e=>!e.ref).length,1);
 assert.equal(full.filter(e=>e.ref).length,2);
 assert.deepEqual(read().reasons,['rise']);
 await update(10);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM garden_river_events").get().n,3);
 sql.close();
});
test('compact view leads with relevant events and explains missing data without assigning zero',async()=>{
 const events=episodes([[0,0],[10,5],[370,5],[375,5.3]],380);
 const html=await eventPage(events,false,null,A+380*M).text();
 assert.match(html,/Viel Regen in kurzer Zeit/);
 assert.match(html,/Pegeldaten fehlen/);
 assert.match(html,/Weitere Regenphasen \(1\)/);
 assert.match(html,/Pegelbeobachtung bis/);
 assert.ok(html.indexOf('Letztes relevantes Ereignis')<html.indexOf('Weitere Regenphasen'));
 assert.doesNotMatch(html,/NaN|undefined|Infinity|<details open|Pegelanstieg<\/dt><dd>0 cm/);
 const saved=await eventPage(events,true,null,A+380*M).text();
 assert.match(saved,/Gespeicherter Stand/);
 assert.doesNotMatch(saved,/Pegelbeobachtung bis/);
 const empty=await eventPage([],false,null,A).text();
 assert.match(empty,/noch keine automatischen Regenphasen/);
});
