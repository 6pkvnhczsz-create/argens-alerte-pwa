// Descriptive comparisons only. No alert, forecast or push logic depends on this file.
const H=3600000,finite=Number.isFinite;
const round=n=>Math.round(n*1000)/1000;
const value=n=>finite(n)?n:null;
const relative=(a,b)=>Math.abs(a-b)/Math.max(a,b,0.001);
const difference=(a,b)=>finite(a)&&finite(b)?round(a-b):null;
export const matchLimits=Object.freeze({rainFactor:1.5,baseMm:500,minimum:3});

// Fixed examples have different durations. For these columns only, time both
// delays from a clock hour, never from a shorter rolling burst.
function clockSummary(e,timing,original=false){
 const s=original?e.original:null;
 const stamp=timing({...e,burst:null},original);
 return {
  number:e.number||null,source:original?'snapshot':'archive',
  start:e.start,end:original?Math.min(e.stop,s.asOf):e.to,
  mm:value(original?s.rain:e.rain?.mm),hour:stamp?.period.mm??null,
  base:original&&finite(s.base)?Math.round(s.base*1000):value(e.base),delta:value(original?s.delta:e.delta),
  rise:value(stamp?.rise?.delayMs),peak:value(stamp?.peak?.delayMs),
  partial:original?!!s.partial:!!(e.gap||e.rain?.partial||e.uncertainTime),
  approx:!!s?.approx
 };
}
function soilPairs(a,b){
 const pairs=[];
 for(const r of a.soil||[]){
  if(!finite(r.pct)||r.pct<0||r.pct>100)continue;
  const old=b.soil?.find(s=>s.sensor===r.sensor&&finite(s.pct)&&s.pct>=0&&s.pct<=100);
  if(old)pairs.push({sensor:r.sensor,current:r.pct,previous:old.pct});
 }
 return pairs;
}
function previousRain(e){
 const p=e.before?.[24];
 return p&&!p.partial?value(p.mm):null;
}
function usable(e){
 return !e.rain?.partial&&!e.uncertainTime&&!e.rainStale&&!e.gap&&
  finite(e.base)&&finite(e.rain?.mm)&&e.rain.mm>0&&finite(e.burst?.mm)&&e.burst.mm>0&&finite(e.delta);
}
function full(e,followHours){
 return !!e.complete&&usable(e)&&e.stop>=e.to+followHours*H&&e.stop>=(e.until??e.stop);
}
function metrics(e,minutes){
 if(!minutes)return {mm:e.rain.mm,burst:e.burst.mm,delta:e.delta};
 return e.steps?.[minutes]||null;
}
function distance(e,x,p,y){
 if(!y||!(x.mm>0&&x.burst>0&&y.mm>0&&y.burst>0)||!finite(y.delta))return null;
 const similar=(a,b)=>Math.max(a,b)<=matchLimits.rainFactor*Math.min(a,b);
 if(!similar(x.mm,y.mm)||!similar(x.burst,y.burst)||Math.abs(e.base-p.base)>matchLimits.baseMm)return null;
 // Only rain and starting conditions enter the ranking. The gauge response
 // is the observation we want to compare, never a feature for picking a match.
 const scores=[relative(x.mm,y.mm),relative(x.burst,y.burst),Math.abs(e.base-p.base)/matchLimits.baseMm];
 const a=previousRain(e),b=previousRain(p),soil=soilPairs(e,p);
 if(finite(a)&&finite(b))scores.push(Math.abs(a-b)/Math.max(10,a,b));
 if(soil.length)scores.push(soil.reduce((sum,r)=>sum+Math.abs(r.current-r.previous)/100,0)/soil.length);
 return {score:scores.reduce((a,b)=>a+b,0)/scores.length,soil};
}
function distribution(values){
 const data=values.filter(finite).sort((a,b)=>a-b),n=data.length;
 if(n<matchLimits.minimum)return null;
 const middle=Math.floor(n/2);
 return {n,median:round(n%2?data[middle]:(data[middle-1]+data[middle])/2),min:data[0],max:data[n-1]};
}

// The caller supplies distinct, relevant automatic episodes, plus the two
// fixed records, even before the next admin reconciliation has run.
export function compareRain(e,history,refs,timing,followHours){
 const earlier=refs.filter(r=>r.stop<=e.start);
 const overlaps=refs.filter(r=>r.start<e.to&&r.stop>e.start).map(r=>r.number);
 const current=clockSummary(e,timing);
 const fixed=earlier.map(r=>{
  const original=!(r.complete&&!r.gap&&!r.rain?.partial&&r.maxHour>0&&finite(r.hourAt));
  const row=clockSummary(r,timing,original);
  return {...row,hourDifference:difference(current.hour,row.hour)};
 });
 const learned=full(e,followHours);
 // The index is newest first. Even a partially overlapping, superseded
 // observation must not supply a second sample of the same gauge response.
 const prior=[];
 let boundary=e.start;
 for(const p of history){
  if(p.id===e.id||p.stop>boundary||!full(p,followHours))continue;
  prior.push(p);
  boundary=p.start;
 }
 const result={current,fixed,overlaps,learned,eligible:prior.length,minutes:null,matched:0,best:null,stats:null};
 if(!usable(e))return result;
 // While monitoring, use only observations made within the same elapsed
 // time. Never use a previous final peak to stand for a partial observation.
 const windows=Object.keys(e.steps||{}).map(Number)
  .filter(m=>m>0&&e.start+m*60000<=e.stop).sort((a,b)=>b-a);
 const minutes=learned?0:windows.find(m=>prior.some(p=>p.steps?.[m]));
 if(!learned&&!minutes)return result;
 const x=metrics(e,minutes);
 if(!x||!finite(x.delta)||!finite(x.mm)||!finite(x.burst))return result;
 result.minutes=minutes;
 const matches=[];
 for(const p of prior){
  const y=metrics(p,minutes);
  const match=distance(e,x,p,y);
  if(match)matches.push({...match,p,y});
 }
 matches.sort((a,b)=>a.score-b.score||b.p.start-a.p.start);
 result.matched=matches.length;
 if(!matches.length)return result;
 const {p,y,soil}=matches[0];
 const lag=minutes?null:timing(p);
 result.best={start:p.start,now:x,then:y,base:p.base,priorMm:previousRain(p),currentPriorMm:previousRain(e),soil,
  rise:value(lag?.rise?.delayMs),peak:value(lag?.peak?.delayMs)};
 if(matches.length>=matchLimits.minimum){
  const times=minutes?[]:matches.map(m=>timing(m.p));
  result.stats={delta:distribution(matches.map(m=>m.y.delta)),
   rise:distribution(times.map(t=>t?.rise?.delayMs)),peak:distribution(times.map(t=>t?.peak?.delayMs))};
 }
 return result;
}
