import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {analyse,eventPage,refresh,soilStatus} from './rain-events.mjs';
import {RAIN_STATIONS} from './forecast-shadow.js';
import admin from './index.js';
const H=3600000, A=Date.parse('2026-12-19T21:00:00+01:00'), B=A+12*H, NOW=B+12*60000;
const empty={spans:[],bins:new Map()};
function setup(){
 const db=new DatabaseSync(':memory:');
 const DB={prepare(sql){
  const stmt=db.prepare(sql);let params=[];
  return {bind(...values){params=values;return this;},first:()=>stmt.get(...params),run:()=>stmt.run(...params),all:()=>({results:stmt.all(...params)})};
 },batch:batch=>batch.map(b=>b.run())};
 return {db,DB};
}
test('night reference is distinct, reproducible, and survives a missing sensor history',async()=>{
 const {db,DB}=setup();
 const events=await refresh(DB,RAIN_STATIONS,NOW),night=events[1];
 assert.deepEqual(events.map(e=>e.id),['ref-20261218','ref-20261219-20']);
 assert.equal(night.start,A);assert.equal(night.stop,B);
 assert.equal(night.original.rain,19.2);assert.equal(night.original.hours.length,12);
 assert.deepEqual(night.original.dayTotals,[23,1.5]);
 assert.equal(night.original.levels.length,8);assert.equal(night.trace.length,7);
 assert.equal(night.original.hourAt,A+2*H);assert.equal(night.original.lag,8);
 assert.equal(night.original.hours.filter(a=>a[2]).length,2);
 assert.equal(night.base,1609);assert.equal(night.delta,55.6);
 assert.equal(night.peak,2165);assert.equal(night.peakAt,B-H);
 assert.equal(night.gap,true);assert.equal(night.complete,false);
 assert.equal(night.rain.mm,null);assert.equal(night.maxHour,null);
 assert.equal(night.soil.length,0);
 assert.deepEqual(await refresh(DB,RAIN_STATIONS,NOW+H),events);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM garden_river_events WHERE id LIKE 'ref-%'").get().n,2);
 const later=await refresh(DB,RAIN_STATIONS,NOW+90*24*H);
 assert.deepEqual(later[1],night);
 const html=await eventPage(events).text();
 for(const literal of ['Referenz 01','Referenz 02','19,2 mm','24,5 mm','2,165 m','55,6 cm','8 h','0 von 11 Stationen','Noch nicht gemessen'])assert.ok(html.includes(literal),literal);
 assert.doesNotMatch(html,/NaN|undefined|Infinity/);
 db.close();
});
test('archive uses complete sensor hours, correct lookbacks and only prior soil data',()=>{
 const river=Array.from({length:145},(_,i)=>({observed_at:A+i*H/12,level_mm:i===0?1612:i===134?2188:1650}));
 const spans=[],bins=new Map();
 for(let i=-168;i<12;i++){
  const t=A+i*H,mm=i===2?17:i<0?1:0;
  spans.push({a:t,b:t+H,mm});bins.set(t,{t,mm,n:12});
 }
 const soil=[[-H-1,79,1],[-30000,36,2],[5,68,2],[-60000,0,3]].map(([delta,pct,sensor],i)=>({seq:i+1,sensor,pct,raw:null,checked_at:A+delta,offline:0}));
 const regional=Array.from({length:12},(_,i)=>({station_id:RAIN_STATIONS[0][0],t:A+(i+1)*H,rain_mm:1.5}));
 const r=analyse({spans,bins,end:B},river,regional,RAIN_STATIONS,NOW,soil).find(e=>e.number==='02');
 assert.equal(r.rain.mm,17);assert.equal(r.original.rain,19.2);
 for(const h of [24,48,72,168]){
  assert.equal(r.before[h].mm,h);assert.equal(r.before[h].partial,false);
 }
 assert.equal(r.region[0].mm,18);assert.equal(r.region[0].expected,12);
 assert.equal(r.region[0].partial,false);assert.equal(r.region[1].mm,null);
 assert.equal(r.original.peak,2.165);assert.equal(r.peak,2188);
 assert.equal(r.base,1612);assert.equal(r.peakLag,8.167);
 assert.equal(r.complete,true);assert.equal(r.maxHour,17);
 assert.deepEqual(r.soil.map(x=>x.pct),[36,0]);
});
test('automatic events, timing ambiguity, empty prior data, delayed soil installation and offline rendering',async()=>{
 const spans=[{a:A-24*H-60000,b:A-24*H+60000,mm:4},{a:A-24*H+60000,b:A,mm:0},{a:A,b:A+H,mm:2}];
 const events=analyse({spans,bins:new Map(),end:B},[],[],RAIN_STATIONS,NOW,[{sensor:1,checked_at:B+1,pct:47}]);
 const episode=events.find(e=>e.start===A&&!e.ref);
 assert.equal(episode.before[24].mm,0);assert.equal(episode.before[24].partial,true);
 assert.equal(episode.before[24].timing,true);
 assert.equal(episode.before[48].mm,4);assert.equal(episode.before[48].partial,true);
 assert.equal(episode.soil.length,0);
 const html=await eventPage([events[0]],true,null,NOW).text();
 assert.match(html,/Referenz 02/);assert.match(html,/Archiv konnte nicht aktualisiert/);
 assert.equal(analyse(empty,[],[],[],A-1).filter(e=>e.ref).length,1);
});
test('protected event page exposes status and records without changing warning endpoints',async()=>{
 const {db,DB}=setup();
 const env={DB,PUSH_SERVICE:{}};
 const request=new Request('https://unit.invalid/rain-events');
 assert.equal((await admin.fetch(request,env,{})).status,403);
 assert.equal((await soilStatus(DB,NOW)).sync,null);
 db.exec("CREATE TABLE local_soil_sync (id INTEGER,checked_at INTEGER,status TEXT); CREATE TABLE local_soil_readings (seq INTEGER,sensor INTEGER,checked_at INTEGER,offline INTEGER,pct REAL,raw REAL)");
 db.prepare("INSERT INTO local_soil_sync VALUES(1,?,'ok')").run(NOW);
 db.prepare("INSERT INTO local_soil_readings VALUES(1,1,?,0,42.5,3475)").run(NOW);
 const status=await soilStatus(DB,NOW);
 const rendered=await eventPage(await refresh(DB,RAIN_STATIONS,NOW),false,status,NOW).text();
 assert.match(rendered,/42,5 % · Rohwert 3475/);assert.match(rendered,/Noch nicht gemessen/);
 const headers={'Cf-Access-Jwt-Assertion':'unit-test'};
 const response=await admin.fetch(new Request('https://unit.invalid/rain-events',{headers}),env,{});
 assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');
 assert.match(await response.text(),/Bodenfeuchte am Haus/);
 const local=await admin.fetch(new Request('https://unit.invalid/local-rain',{headers}),env,{});
 assert.match(await local.text(),/rain-events#boden/);
 db.close();
});

test('old rain bookmarks and Analyse render one dashboard with totals, hourly changes, archive and measurement status',async()=>{
 const {db,DB}=setup();
 try{
  const path='https://unit.invalid/local-rain',env={DB,PUSH_SERVICE:{}};
  const headers={'Cf-Access-Jwt-Assertion':'unit-test'};
  assert.equal((await admin.fetch(new Request(path),env,{})).status,403);
  const local=async (h,legacy=true)=>{
   const route=legacy?path+'?hours='+h:'https://unit.invalid/analyse?stunden='+h;
   const res=await admin.fetch(new Request(route,{headers}),env,{});
   assert.equal(res.status,200);
   assert.equal(res.headers.get('Cache-Control'),'no-store');
   return res.text();
  };
  const blank=await local('100');
  assert.match(blank,/Keine Regenmessung vorhanden/);
  assert.match(blank,/href="\/analyse\?stunden=24#stundenwerte" aria-current="page"/);
  assert.doesNotMatch(blank,/NaN|undefined|class="event-summary"/);
  db.exec('CREATE TABLE local_rain_history(checked_at INTEGER, today_mm REAL,yesterday_mm REAL);CREATE TABLE local_rain_sync (id INTEGER,checked_at INTEGER,status TEXT);');
  const now=Date.now();
  db.prepare("INSERT INTO local_rain_sync VALUES (1,?,'ok')").run(now);
  for(const [min,mm] of [[10,2],[5,4],[0,6]])db.prepare('INSERT INTO local_rain_history VALUES (?,?,?)').run(now-min*60000,mm,0);
  for(const h of [24,48,72])for(const legacy of [true,false]){
   const html=await local(h,legacy);
   assert.match(html,/<h1>Analyse!<\/h1>/);
   // A sticky nav inside the short title header would scroll away with the title.
   const nav=html.match(/<\/header>\s*<nav aria-label="Analyse">(.*?)<\/nav>\s*<main>/s)[1];
   for(const link of ['#stundenwerte','#verlauf','#archiv'])assert.ok(nav.includes('href="'+link+'"'));
   assert.doesNotMatch(nav,/regen-und-pegel|Auswertung/);
   for(const link of ['/forecast-models','/rain-events#boden'])assert.ok(html.includes('href="'+link+'"'));
   for(const id of ['regen','jetzt','verlauf','stundenwerte','archiv','prognosen']){
    assert.equal(html.split('id="'+id+'"').length,2);
   }
   assert.doesNotMatch(html,/href="\/local-rain/);
   for(const n of [24,48,72])assert.equal(html.split('href="/analyse?stunden='+n+'#').length,2);
   assert.equal(html.split('class="switch"').length,2);
   assert.ok(html.includes('href="/analyse?stunden='+h+'#stundenwerte" aria-current="page"'));
   assert.equal(html.match(/scope="row"/g).length,h);
   assert.equal(html.match(/class="hot"/g).length,h);
   assert.ok(html.includes('Letzte '+h+' Std.'));
   assert.ok(html.indexOf('class="local-values"')<html.indexOf('<summary>Messprotokoll'));
   assert.match(html,/<details id="messprotokoll"><summary>Messprotokoll<\/summary>/);
   for(const text of ['Heute','Gestern','Datenlücke','Direktmessungen','5-Minuten-Abfrage','Historischer Import','id="stunden"','id="archiv"'])assert.ok(html.includes(text),text);
  }
  db.exec("UPDATE local_rain_sync SET status='error';UPDATE local_rain_history SET checked_at=checked_at-3600000");
  const old=await local(24);
  assert.match(old,/Letzte Messung veraltet/);
  assert.match(old,/<details id="messprotokoll" open><summary>Messprotokoll<\/summary>/);
  assert.match(old,/Abgleich fehlgeschlagen/);
 }finally{db.close();}
});
