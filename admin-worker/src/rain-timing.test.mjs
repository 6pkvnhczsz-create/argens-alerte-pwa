import test from 'node:test';
import assert from 'node:assert/strict';
import {analyse,riverTiming} from '../../rain-event-analysis.mjs';
import {eventPage} from './rain-events.mjs';
import {rainTeaser} from './rain-event-page.mjs';

const M=60000,H=60*M,start=Date.parse('2026-12-19T21:00:00+01:00');
const at=m=>start+m*M;
const initial=[[0,5,0.3],[5,140,0],[140,160,6],[160,180,4],[180,240,0],[240,245,0.3]];
function getEvents(readings,minutes=720,points=initial){
 const spans=points.filter(([,b])=>b<=minutes).map(([a,b,mm])=>({a:at(a),b:at(b),mm}));
 const river=readings.map(([minute,level_mm])=>({level_mm,observed_at:at(minute)}));
 return analyse({spans,bins:new Map(),end:at(minutes)},river,[],[],at(minutes));
}
const auto=events=>events.find(e=>!e.ref);

test('the original night uses only its dated snapshot and reports measurement delays across midnight',async()=>{
 const events=getEvents([[0,1610],[145,1685],[182,1980],[666,2350]]);
 const [day,night]=events;
 const t=riverTiming(night,true);
 assert.equal(t.period.end,at(180));assert.equal(t.period.mm,16.5);
 assert.equal(t.rise.at,at(200));assert.equal(t.rise.delayMs,20*M);
 assert.equal(t.change,11.3);
 assert.deepEqual(t.preceding,{at:at(140),change:1.4});
 assert.equal(t.peak.delayMs,8*H);assert.equal(t.riseToPeakMs,460*M);
 assert.equal(riverTiming(day,true).rise,null);
 assert.equal(riverTiming(day,true).peak.delayMs,14*H);
 assert.equal(riverTiming(day,true).approx,true);
 assert.equal(night.peak,2350);
 const html=await eventPage(events,false,null,at(720)).text();
 const panel=html.split('id="zeiten-02"')[1].split('</div>')[0];
 for(const s of ['23:00–00:00','00:20 Uhr','20 min danach','08:00 Uhr','8 h danach','7 h 40 min','23:20 Uhr (+1,4 cm)','00:20 Uhr (+11,3 cm)','fehlen Messungen'])assert.ok(panel.includes(s),s);
 assert.match(html,/ca\. 14 h danach/);
 assert.equal(html.split('id="zeiten-02"').length,2);
});
test('both lags use the end of the strongest moving interval, independent of drizzle before and after it',async()=>{
 const e=auto(getEvents([[0,1600],[175,1610],[185,1649],[195,1650],[345,1800],[365,1800]]));
 const t=riverTiming(e);
 assert.equal(e.to,at(245));assert.equal(t.period.start,at(140));assert.equal(t.period.end,at(180));
 assert.equal(t.rise.delayMs,15*M);assert.equal(t.peak.delayMs,165*M);assert.equal(t.riseToPeakMs,150*M);
 assert.equal(t.preceding,null);assert.equal(t.pending,true);
 const db={prepare:()=>({bind:()=>({all:()=>({results:[{payload:JSON.stringify(e)}]})})})};
 const teaser=await rainTeaser(db,at(720));
 assert.match(teaser,/15 min danach/);assert.match(teaser,/2 h 45 min danach/);
 const revised=auto(getEvents([[0,1600],[175,1610],[185,1649],[195,1650],[345,1800],[365,1800],[390,1900]],1000));
 assert.equal(riverTiming(revised).peak.delayMs,210*M);assert.equal(riverTiming(revised).pending,false);
});
test('a later heavier burst moves the anchor and never turns an earlier rise into a positive delay',async()=>{
 const readings=[[0,1600],[158,1650],[170,1730],[180,1740],[270,1650]];
 const first=auto(getEvents(readings,180));
 assert.equal(riverTiming(first).rise.delayMs,-22*M);
 assert.equal(riverTiming(first).peak.delayMs,0);
 const changed=auto(getEvents(readings,270,[...initial,[245,260,11]]));
 const t=riverTiming(changed);
 assert.equal(t.rise.delayMs,-102*M);assert.equal(t.peak.delayMs,-80*M);
 const html=await eventPage([changed],false,null,at(270)).text();
 assert.match(html,/1 h 42 min vor Ende/);assert.match(html,/1 h 20 min vor Ende/);
 const even=await eventPage([first],false,null,at(180)).text();
 assert.match(even,/Zum Ende/);
});
test('unknown start or missing observations never create a zero delay or an invented rise',async()=>{
 for(const data of [[],[[0,1600]],[[45,1600],[195,1750]],[[0,1600],[210,1600]]]){
  const e=auto(getEvents(data));
  const result=riverTiming(e);
  assert.equal(result.rise,null);assert.equal(result.riseToPeakMs,null);
  if(data.length<2||data[0][0]===0)assert.equal(result.peak,null);
  const html=await eventPage([e],false,null,at(720)).text();
  assert.doesNotMatch(html,/NaN|undefined|Infinity|\b0 min danach/);
 }
});
test('old records use a complete clock hour when available and leave unknown rain timing open',()=>{
 const e=auto(getEvents([[0,1600],[195,1650],[210,1700]],720,[[0,180,15]]));
 assert.equal(riverTiming(e),null);
 const t=riverTiming({...e,hourAt:at(120),maxHour:13});
 assert.equal(t.source,'hour');assert.equal(t.rise.delayMs,15*M);assert.equal(t.peak.delayMs,30*M);
 assert.equal(riverTiming({...e,hourAt:at(120),maxHour:0}),null);
});
