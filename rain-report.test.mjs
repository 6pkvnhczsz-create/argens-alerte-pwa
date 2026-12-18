import assert from 'node:assert/strict';
import {rainReport} from './rain-report.mjs';
const m=60000,base=Date.parse('2026-12-18T00:00:00+01:00');
const row=([t,today_mm,yesterday_mm=0])=>({checked_at:base+t*m,today_mm,yesterday_mm,status:'ok'});
const run=(a,now=a.at(-1)[0])=>rainReport([],a.map(row),base+now*m);
let r=run([[0,1],[410,24],[425,1,24.9],[1290,26.9,24.9]]);
assert.deepEqual(r.summary.today,{mm:50.8,partial:false});
assert.equal(r.bins.get(base+6*60*m)?.mm,0.9);
assert.equal(run([[0,0],[415,5],[421,1,6],[430,2,6]]).summary.today.mm,8);
assert.equal(run([[0,0],[415,5],[420,5],[425,1,6],[430,2,6]]).summary.today.mm,8);
assert.equal(run([[0,3],[120,3]]).bins.get(base).n,12);
assert.equal(run([[0,1],[60,5]]).bins.get(base).mm,4);
assert.equal(run([[0,1],[50,3],[70,5],[120,6]]).summary.today.mm,5);
assert.equal(run([[0,1],[50,3],[70,5],[120,6]]).bins.get(base).n,10);
assert.equal(run([[0,3],[5,4],[10,0],[15,1]]).summary.today.partial,true);
assert.equal(run([[0,3],[5,4]],40).summary.today.partial,true);
assert.equal(run([[-5,1],[5,2],[10,3]]).summary.today.partial,true);
assert.equal(run([[-5,1],[5,1],[10,3]]).summary.today.partial,false);
assert.equal(run([] ,10).summary.today.mm,null);
for(const [date,h] of [['2026-03-29T00:00:00+01:00',23],['2026-10-25T00:00:00+02:00',25]]){
 const start=Date.parse(date),now=start+h*3600000;
 const a=Array.from({length:27},(_,i)=>({...row([0,0]),checked_at:now-(26-i)*3600000}));
 const x=rainReport(a,a,now);
 assert.equal(x.summary.yesterday.partial,false);
 assert.equal(x.summary.last24.partial,false);
}
