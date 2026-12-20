import {regionalArchive as archive} from './rain-regional-data.mjs';
import {matchLimits} from './rain-event-comparison.mjs';

const H=3600000,DAY=24*H,finite=Number.isFinite;
export const regionalCases=archive.cases.filter(c=>c.gap<=archive.maxGap);
function median(values){
 const v=values.filter(finite).sort((a,b)=>a-b);
 if(v.length<archive.minSites)return null;
 return Math.round((v[Math.floor(v.length/2)]+v[Math.floor((v.length-1)/2)])*50)/100;
}

// Capture the strongest available regional 24-hour total while an automatic
// local episode is under observation. A missing station-hour stays missing.
export function regionalDay(byStation,start,stop){
 const first=Math.ceil(start/H)*H;
 if(first>stop||byStation.size<archive.minSites)return null;
 const hours=archive.stationIds.map(id=>{
  const series=new Map();
  for(const row of byStation.get(id)||[]){
   if(row.t>first-DAY&&row.t<=stop&&finite(row.rain_mm)&&row.rain_mm>=0)
    series.set(row.t,row.rain_mm);
  }
  return series;
 });
 let best=null;
 for(let end=first;end<=stop;end+=H){
  const amounts=hours.map(series=>{
   let mm=0;
   for(let i=0;i<24;i++){
    const value=series.get(end-i*H);
    if(!finite(value))return null;
    mm+=value;
   }
   return Math.round(mm*100)/100;
  });
  const mm=median(amounts);
  if(mm!==null&&(!best||mm>best.mm))best={end,amounts,mm};
 }
 return best;
}

// Regional examples are independent of the home sensor archive. Select using
// rainfall on the SAME stations and no river outcome, and return no forecast.
export function regionalMatch(day,cutoff){
 if(!day||day.mm<archive.minMm)return null;
 let best=null;
 for(const past of regionalCases){
  if(past.end+DAY>cutoff)continue;
  const common=past.amounts.map((n,i)=>finite(n)&&finite(day.amounts[i])?i:null).filter(finite);
  if(common.length<archive.minSites)continue;
  const current=median(common.map(i=>day.amounts[i])),prior=median(common.map(i=>past.amounts[i]));
  if(Math.min(current,prior)<archive.minMm||Math.max(current,prior)>Math.min(current,prior)*matchLimits.rainFactor)continue;
  const diff=Math.abs(current-prior);
  if(!best||diff<best.diff||(diff===best.diff&&common.length>best.count))
   best={end:past.end,count:common.length,current,prior,diff};
 }
 return best;
}
