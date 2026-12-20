import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localBounds,historyView,gaugeStats} from './analysis-history.mjs';
import {dayArchive,historyGraphic,hourTable,reactionSection} from './analysis-graphics.mjs';
import {analysisPage} from './analysis.mjs';

const H=3600000,M=60000,DAY=24*H;
const now=Date.parse('2026-12-20T10:25:00Z'),midnight=Date.parse('2026-12-19T23:00:00Z');
const params=q=>new URLSearchParams(q);
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE river_forecast_archive(station TEXT,model_version TEXT,observed_at INTEGER,level_mm INTEGER,
  archived_at INTEGER,PRIMARY KEY(station,observed_at,model_version));
  CREATE TABLE local_rain_history(checked_at INTEGER PRIMARY KEY,today_mm REAL,yesterday_mm REAL);
  CREATE TABLE local_rain_archive(checked_at INTEGER,today_mm REAL,yesterday_mm REAL,status TEXT);
  CREATE TABLE local_rain_stream(seq INTEGER PRIMARY KEY,checked_at INTEGER,today_mm REAL,yesterday_mm REAL);
  CREATE TABLE garden_river_events(id TEXT PRIMARY KEY,start_ms INTEGER,updated_ms INTEGER,payload TEXT);`);
 const db={prepare(q){
  const stmt=sql.prepare(q);let values=[];
  return {bind(...v){values=v;return this;},all(){return {results:stmt.all(...values)};},
   first(){return stmt.get(...values);},run(){return stmt.run(...values);}};
 }};
 const river=(t,v,model='station-v1',id='Y531201001')=>sql.prepare('INSERT INTO river_forecast_archive VALUES(?,?,?,?,?)').run(id,model,t,v,t);
 const rain=(t,n,y=0)=>sql.prepare('INSERT INTO local_rain_history VALUES(?,?,?)').run(t,n,y);
 const view=(q='')=>historyView(db,now,params(q));
 return {db,sql,river,rain,view};
}

test('Paris calendar days use the actual 23 or 25 hours and distinguish repeated hours',async()=>{
 const {river,view}=fixture();
 for(const [date,length] of [['2026-03-29',23],['2026-10-25',25],['2026-12-19',24]]){
  const {start,end}=localBounds(date);
  assert.equal((end-start)/H,length);
  river(start,1400);river(end-5*M,1410);river(end,2000);
  const v=await view('tag='+date);
  assert.equal(v.mode,'day');assert.equal(v.hourly.length,length);
  assert.equal(v.picked.gauge.high,1410);
  assert.equal(v.picked.gauge.count,2);
  if(length===25){
   assert.equal(new Set(v.hourly.map(h=>h.t)).size,25);
   const html=historyGraphic(v);
   assert.match(html,/02:00 (MESZ|GMT\+2)/);
   assert.match(html,/02:00 (MEZ|GMT\+1)/);
  }
 }
 assert.throws(()=>localBounds('2026-02-29'));
});

test('one local total despite duplicate sources and a 07:00 reset, station-v2 and other stations are excluded',async()=>{
 const {rain,river,sql,view}=fixture(),start=midnight-DAY;
 for(let h=0;h<=24;h++){
  const t=start+h*H;
  rain(t,h<7?2:h>=17?4:0,h<7?0:3);
  if(h<24)river(t,1700+h);
 }
 river(start+H,9900,'station-v2');
 river(start+2*H,7800,'station-v1','Y511201001');
 river(midnight,3100);
 sql.prepare("INSERT INTO local_rain_archive VALUES(?,?,?,'ok')").run(start+17*H,4,3);
 sql.prepare('INSERT INTO local_rain_stream VALUES(1,?,?,?)').run(start+17*H,4,3);
 const v=await view('tag=2026-12-19');
 assert.equal(v.picked.rain.mm,5);
 assert.equal(v.picked.rain.partial,false);
 assert.equal(v.picked.coverage,100);
 assert.ok(v.picked.peak&&v.picked.peak.ms===H);
 assert.match(historyGraphic(v),/Stärkste vollständig erfasste Stunde/);
 assert.equal(v.picked.gauge.low,1700);assert.equal(v.picked.gauge.high,1723);
 assert.equal(v.picked.gauge.peakAt,midnight-H);
 assert.equal(v.picked.gauge.count,24);
 assert.equal(v.picked.gauge.gap,true);
 assert.match(dayArchive(v),/Max. um 23:00/);
 assert.equal(v.days[0].gauge.high,3100);
});

test('midnight increments count once on the new day without inventing hourly splits',async()=>{
 const {rain,view}=fixture();
 rain(midnight-H,0);rain(midnight-5*M,3);rain(midnight+5*M,9);rain(midnight+H,10);
 const v=await view('tag=2026-12-19');
 assert.deepEqual(v.days.map(d=>d.rain.mm),[7,3]);
 assert.ok(v.days.every(d=>d.rain.timing||d.rain.partial));
 assert.equal(v.overlaps.length,1);assert.equal(v.overlaps[0].mm,6);
 assert.match(hourTable(v),/6 mm · gezählt am 20.12./);
 assert.match(hourTable(v),/zum neuen Tag/);
 assert.equal(v.hourly.at(-1).mm,3);
 assert.equal((await view('tag=2026-12-20')).hourly[0].mm,1);
});

test('weekly pagination and direct date lookup retain empty days and support histories older than 72 h',async()=>{
 const {rain,river,view}=fixture();
 rain(midnight-16*DAY,0);rain(midnight-16*DAY+H,8);river(midnight-14*DAY,1710);
 const current=await view();
 assert.equal(current.days.length,7);
 assert.equal(current.older,'2026-12-13');
 assert.equal(current.days[0].rain,undefined);
 const prev=await view('bis='+current.older);
 assert.equal(prev.newer,current.today);
 assert.equal(prev.older,'2026-12-06');
 const oldest=await view('bis='+prev.older);
 assert.equal(oldest.days.length,3);assert.equal(oldest.older,null);
 const d=await view('tag=2026-12-04');
 assert.equal(d.picked.rain.mm,8);assert.equal(d.picked.gauge,null);
 assert.equal(d.hourly[0].mm,8);
 assert.match(dayArchive(d),/aria-current="date"/);
 const invalid=await view('tag=2026-12-32&bis=<script>&fall=9999999999999');
 assert.equal(invalid.mode,'recent');assert.equal(invalid.last,current.today);
 assert.doesNotMatch(historyGraphic(invalid)+dayArchive(invalid),/<script|NaN|undefined/);
});

test('a late night storm stays one episode, with separate times for first rise and observed high next morning',async()=>{
 const {rain,river,view,sql}=fixture();
 for(let i=-48;i<=48;i++){
  const t=midnight+i*5*M;
  rain(t,i<0?0:12);
  river(t,i<4?1500:i<24?1560:i===24?1720:1700);
 }
 const first=await view('tag=2026-12-19');
 assert.equal(first.picked.gauge.high,1500);
 assert.equal(first.timing.rise.delayMs,20*M);assert.equal(first.timing.peak.delayMs,2*H);
 assert.equal(first.event.ref,false);
 assert.match(reactionSection(first),/Nur diese Regenphase anzeigen/);
 assert.doesNotMatch(historyGraphic(first),/Nur diese Regenphase anzeigen|class="timeline"/);
 const event=first.event;
 sql.prepare("INSERT INTO garden_river_events VALUES(?,?,?,?)").run(event.id,event.start,now,JSON.stringify(event));
 const next=await view('tag=2026-12-20');
 assert.equal(next.picked.gauge.high,1720);assert.equal(next.event.id,event.id);
 assert.ok(next.hourly.every(h=>h.t<=now));
 const full=await view('fall='+event.start);
 assert.equal(full.mode,'event');assert.ok(full.start<midnight&&full.end>midnight+2*H);
 const html=historyGraphic(full),evaluation=reactionSection(full);
 assert.match(evaluation,/20 Min. später/);assert.match(evaluation,/2 Std. später/);
 assert.doesNotMatch(evaluation,/<table|class="figure"|class="hourlist"/);
 assert.match(html,/class="mark peak"/);assert.match(html,/class="mark rise"/);
});

test('sparse observations remain points, and the 15 minute rule marks gaps',()=>{
 const points=[0,5,20,35].map(i=>({observed_at:midnight+i*M,level_mm:1650}));
 assert.equal(gaugeStats(points,midnight,midnight+50*M,now).gap,false);
 assert.equal(gaugeStats(points,midnight,midnight+51*M,now).gap,true);
 assert.equal(gaugeStats(points.slice(1,2),midnight+H,now,now),null);
});

test('fixed examples stay out of daily records and all projected markers disappear on an archived day',async()=>{
 const {river,rain,view,db}=fixture();
 const example=await view('fall=02');
 assert.equal(example.days.length,0);
 assert.equal(example.timing.peak.delayMs,8*H);
 assert.ok(example.hourly.some(h=>h.partial&&h.mm===16.5));
 assert.match(historyGraphic(example),/Feste Referenz/);
 assert.match(reactionSection(example),/19,2 mm Regen \(unvollständig\)/);
 rain(midnight-DAY,0);rain(midnight-DAY+H,3);
 river(now-H,2000);river(now,2040);river(now+M,4700);
 const live=await (await analysisPage(db,now)).text();
 assert.equal(live.match(/class="estimate"/g).length,2);
 const page=await (await analysisPage(db,now,params('tag=2026-12-19'))).text();
 assert.doesNotMatch(page,/class="estimate"|4,70 m/);
 assert.match(page,/name="tag"/);assert.match(dayArchive(await view('tag=2026-12-19')),/<b>3 mm<\/b>/);
 assert.equal((await view('tag=2026-12-20')).picked.gauge.high,2040);
});

test('hourly table opens directly in descending order, groups days and shares the selected 24/48/72 range with the chart',async()=>{
 const {db,rain,river,view}=fixture();
 for(let i=0;i<80;i++){
  const t=now-i*H;
  rain(t,0);river(t,1830-i);
 }
 for(const n of [24,48,72]){
  const v=await view('stunden='+n);
  assert.equal(v.hourly.length,n);
  assert.equal(v.slots.length,n);
  const chart=historyGraphic(v);
  assert.equal(chart.match(/class="hot"/g).length,n);
  assert.equal(chart.match(/class="midnight"/g).length,n/24);
  if(n>24)assert.match(chart,/class="guide g0"[^>]*><span>\d{2}\.\d{2}\.<br>/);
  const table=hourTable(v);
  assert.match(table,/id="stundenwerte"/);
  assert.equal(table.match(/scope="row"/g).length,n);
  assert.ok(table.indexOf('11:00–12:00')<table.indexOf('10:00–11:00'));
  assert.ok(table.indexOf('Heute')<table.indexOf('19.12.2026'));
  assert.match(table,/1,83 m/);assert.match(table,/0 mm/);
  assert.ok(table.indexOf('<table>')<table.indexOf('<details>')||!table.includes('<details>'));
 }
 assert.equal((await view('stunden=99999')).slots.length,24);
 const old=await view('tag=2026-12-19&stunden=72');
 assert.equal(old.slots.length,24);assert.equal(old.slots[0].t,midnight-DAY);
 const html=await (await analysisPage(db,now)).text();
 const nav=html.match(/<nav[^>]*>(.*?)<\/nav>/s)[1];
 assert.match(nav,/href="#stundenwerte">Stundenwerte/);assert.doesNotMatch(nav,/regen-und-pegel|Auswertung/);
 assert.equal(html.match(/id="stundenwerte"/g).length,1);
});

test('hourly table and chart follow the first and last readings while the day keeps its extrema',async()=>{
 const {river,view}=fixture();
 const t=midnight+8*H;
 // The peak and low are both inside a falling hour. The next hour starts exactly on the boundary.
 for(const [minutes,mm] of [[55,1760],[0,1800],[10,1890],[25,1710],[40,1770],
  [60,1750],[75,1790],[90,1800],[105,1810],[115,1830],[120,1830]]){
  river(t+minutes*M,mm);
 }
 for(const q of ['','stunden=72','tag=2026-12-20']){
  const v=await view(q),table=hourTable(v),chart=historyGraphic(v);
  for(const [slot,reading,direction,amount] of [
   ['08:00–09:00','1,80 → 1,76 m','down','−4 cm'],
   ['09:00–10:00','1,75 → 1,83 m','up','+8 cm'],
   ['10:00–11:00','1,83 m *',null,null]
  ]){
   const row=table.split(slot)[1].split('</tr>')[0];
   assert.ok(row.includes('<td>'+reading+'</td>'),row);
   const change=amount?`<b class="change ${direction}">${amount}</b>`:'–';
   assert.ok(row.includes('<td>'+change+'</td>'),row);
   assert.ok(chart.split('20.12. '+slot)[1].includes('Pegel '+reading+(amount?' · Änderung '+amount:'')+'"'));
   if(amount)assert.ok(chart.includes('Pegel '+reading+' '+change));
  }
  assert.doesNotMatch(table,/1,71–1,89|niedrigsten und höchsten/);
  assert.match(dayArchive(v),/1,71–1,89 m/);
 }
});

test('a running hour uses the latest observation so far, preserves gaps and ignores future values',async()=>{
 const {river,view}=fixture();
 river(now-25*M,1800);river(now,1760);river(now+M,1820);
 const v=await view();
 assert.match(hourTable(v),/1,80 → 1,76 m \*/);
 assert.match(historyGraphic(v),/Pegel 1,80 → 1,76 m \*/);
 assert.doesNotMatch(hourTable(v),/1,82 m/);
 const points=[20,0,10].map(i=>({observed_at:midnight+i*M,level_mm:1800-i*2}));
 const g=gaugeStats(points,midnight,midnight+H,now);
 assert.deepEqual([g.first,g.last],[1800,1760]);
});

test('hourly changes use the displayed centimetres for the difference and colour, leaving missing changes blank',async()=>{
 const {river,view}=fixture();
 const t=midnight+8*H;
 for(const [minute,value] of [[0,1802],[55,1804],[60,1804],[115,1805],[120,1804],[175,1761]]){
  river(t+minute*M,value);
 }
 const v=await view(),table=hourTable(v),chart=historyGraphic(v);
 for(const html of [table,chart]){
  assert.match(html,/1,80 → 1,80 m \*/);
  assert.match(html,/1,80 → 1,81 m \*/);
  assert.match(html,/1,80 → 1,76 m \*/);
  assert.doesNotMatch(html,/\d,\d{3}(?: → | m\b)/);
  assert.match(html,/<b class="change up">\+1 cm<\/b>/);
  assert.match(html,/<b class="change flat">0 cm<\/b>/);
  assert.match(html,/<b class="change down">−4 cm<\/b>/);
  assert.equal(html.match(/class="change /g).length,3);
  assert.doesNotMatch(html,/NaN|undefined/);
 }
 assert.match(table,/11:00–12:00.*?<td>–<\/td><td>–<\/td><\/tr>/s);
});

test('hourly readings round each endpoint before subtraction while retaining the original measurements',async()=>{
 const {river,view}=fixture();
 river(midnight+9*H,1805);
 river(midnight+9*H+55*M,1771);
 river(now,1749);
 const v=await view('tag=2026-12-20');
 assert.deepEqual([v.hourly[9].gauge.first,v.hourly[9].gauge.last],[1805,1771]);
 assert.match(historyGraphic(v),/Pegel 1,81 → 1,77 m \* · Änderung −4 cm/);
 for(const html of [hourTable(v),historyGraphic(v)]){
  assert.match(html,/1,81 → 1,77 m/);
  assert.match(html,/1,75 m/);
  assert.match(html,/<b class="change down">−4 cm<\/b>/);
  assert.doesNotMatch(html,/1,749|1,805|1,771|−3,4 cm/);
 }
});

test('three analysis shortcuts, with the river response inside the graph and a single hourly table',async()=>{
 const {db,rain,river}=fixture();
 const check=html=>{
  const nav=html.match(/<nav[^>]*>(.*?)<\/nav>/s)[1];
  const targets=Array.from(nav.matchAll(/href="([^"]+)"/g),m=>m[1]);
  assert.deepEqual(targets,['#stundenwerte','#verlauf','#archiv']);
  const labels=Array.from(nav.matchAll(/>([^<]+)<\/a>/g),m=>m[1]);
  assert.deepEqual(labels,['Stundenwerte','Grafik','Tagesarchiv']);
  const hrefs=Array.from(html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g),m=>m[1]);
  for(const [i,hash] of targets.entries()){
   assert.equal(html.split('id="'+hash.slice(1)+'"').length,2);
   assert.equal(hrefs.filter(href=>href===hash).length,1);
   assert.equal(html.split('<h2>'+labels[i]+'</h2>').length,2);
  }
  for(const path of ['/rain-events','/rain-events#boden','/rain-events#historie']){
   assert.equal(hrefs.filter(href=>href===path).length,1);
  }
  const links=hrefs.filter(href=>href.startsWith('/analyse?fall='));
  assert.equal(links.length,new Set(links).size);
  assert.doesNotMatch(html,/Zur Grafik|Stundenwerte anzeigen|Tag wählen|>Regen und Pegel</);
  assert.match(html,/<section id="verlauf">[^]*?<h2>Grafik<\/h2>/);
  const chart=html.split('<section id="verlauf">')[1].split('</section>')[0];
  const reaction=chart.split('<div id="regen-und-pegel"')[1];
  assert.ok(reaction,'Keep existing bookmarks pointing at the response below the chart');
  assert.match(reaction,/<h3>Wie reagierte der Pegel\?<\/h3>/);
  assert.equal(html.split('id="regen-und-pegel"').length,2);
  assert.equal(html.split('class="hourlist"').length,2);
  assert.ok(!hrefs.includes('#regen-und-pegel'));
  assert.doesNotMatch(chart,/class="hourlist"/);
  assert.match(reaction,/href="\/rain-events">Alle Regenereignisse/);
  assert.doesNotMatch(reaction,/class="hourlist"|<table/);
 };
 check(await (await analysisPage(db,now)).text());
 rain(now-2*H,0);rain(now-H,12);river(now-H,1600);river(now,1750);
 for(const q of ['stunden=72','tag=2026-12-20','fall=02']){
  check(await (await analysisPage(db,now,params(q))).text());
 }
 assert.match(reactionSection(null),/id="regen-und-pegel"/);
 assert.doesNotMatch(historyGraphic(null),/id="regen-und-pegel"/);
});
