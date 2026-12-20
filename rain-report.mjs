// Inputs are cumulative readings with the original reception time in UTC ms.
const H=3600000, step=300000;
const dateFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
const hourFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',hourCycle:'h23'});
const hour=t=>Math.floor(t/H)*H;
const valid=n=>Number.isFinite(n)&&n>=0&&n<=966;
const round=n=>Math.round(n*1000)/1000;

export function rainReport(history,live,now,stream=[]){
 const dates=new Map();
 function day(t){
  const key=hour(t);
  if(!dates.has(key))dates.set(key,dateFmt.format(key));
  return dates.get(key);
 }
 const spans=[],unassigned=[];
 const points=new Map(),bins=new Map(),daily=new Map();
 function add(p,priority){
  const t=p.checked_at;
  if(!Number.isSafeInteger(t)||t<=0||t>now||!valid(p.today_mm))return;
  // Same physical reading via more than one channel: keep the original
  // counter once. Never collapse distinct messages to a five-minute slot.
  const old=points.get(t),seq=p.seq??0;
  if(old&&(old.priority>priority||(old.priority===priority&&old.seq>seq)))return;
  points.set(t,{t,priority,seq,mm:p.today_mm,y:valid(p.yesterday_mm)?p.yesterday_mm:old?.y});
 }
 for(const r of history)add(r,0);
 for(const r of live)if(r.status==='ok')add(r,1);
 for(const r of stream)add(r,2);
 const rows=[...points.values()].sort((a,b)=>a.t-b.t);
 const first=rows[0]?.t,end=rows.at(-1)?.t;
 const stale=!(now-end<=15*60000);
 const windows=[6,12,24,48,72].map(h=>({h,start:end-h*H,mm:0,ms:0,uncertainMs:0}));
 function credit(map,key,ms,mm){
  const v=map.get(key)||{t:key,n:0,ms:0,mm:0,uncertainMs:0};
  if(mm===null)v.uncertainMs+=ms;
  else{v.mm=round(v.mm+mm);v.ms+=ms;}
  // n is a duration in five-minute units, never a count of received packets.
  v.n=v.ms/step;
  map.set(key,v);
 }
 function span(a,b,mm){
  if(b<=a||!Number.isFinite(mm)||mm<-.001)return;
  mm=Math.max(0,round(mm));
  const segment={a,b,mm};
  spans.push(segment);
  const sameHour=hour(a)===hour(b-1),sameDay=day(a)===day(b-1);
  if(sameHour)credit(bins,hour(a),b-a,mm);
  if(sameDay)credit(daily,day(a),b-a,mm);
  if(!sameHour){
   // A positive increment is known, but its split is not. Keep it once
   // in enclosing totals and make the unassigned amount visible separately.
   if(mm)unassigned.push({...segment,midnight:!sameDay});
   for(let t=a;t<b;t=hour(t)+H){
    const ms=Math.min(b,hour(t)+H)-t;
    credit(bins,hour(t),ms,mm?null:0);
    // Calendar-day fallback: credit the entire measured increment to the
    // last day of the interval when the exact midnight split is unknown.
    // Keep spans and hourly uncertainty unchanged for river-timing analysis.
    if(!sameDay)credit(daily,day(t),ms,day(t)===day(b-1)&&Math.min(b,hour(t)+H)===b?mm:0);
   }
  }
  for(const w of windows)if(b>w.start){
   const ms=b-Math.max(w.start,a);
   if(a<w.start&&mm)w.uncertainMs+=ms;
   else{w.mm=round(w.mm+mm);w.ms+=ms;}
  }
 }
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i];
  if(b.t-a.t>26*H)continue;
  const resets=[];
  for(let t=hour(a.t)+H;t<=b.t;t+=H)if(hourFmt.format(t)==='07')resets.push(t);
  const changed=valid(a.y)&&valid(b.y)&&Math.abs(b.y-a.y)>.001;
  if(!resets.length){
   if(!changed)span(a.t,b.t,b.mm-a.mm);
  }else if(resets.length===1){
   const reset=resets[0];
   // The previous period can still be broadcast briefly after 07:00.
   // Defer those packets only when the next readings confirm the rollover.
   if(!changed&&b.mm>=a.mm&&b.t-reset<15*60000){
    let j=i+1;
    while(j<rows.length&&rows[j].t-reset<=15*60000){
     const n=rows[j];
     if(n.mm<b.mm||(valid(b.y)&&valid(n.y)&&n.y!==b.y))break;
     j++;
    }
    if(j<rows.length&&rows[j].t-reset<=15*60000){rows[i]=a;continue;}
   }
   if(valid(b.y)&&b.y>=a.mm-.001&&(changed||b.mm<a.mm||!a.mm||!valid(a.y))){
    span(a.t,reset,b.y-a.mm);
    if(b.t>reset)span(reset,b.t,b.mm);
    else if(b.mm>0){
     // A new-period increment exactly at 07:00 belongs after the reset.
     // Carry it into the first measured interval without mutating input.
     b.mm=0;
    }
   }else if(b.mm<a.mm&&b.t>reset)span(reset,b.t,b.mm);
  }
 }
 const current=hour(now);
 let midnight=current;
 while(day(midnight-H)===day(now))midnight-=H;
 const yesterday=day(midnight-H);
 function total(v,expected,late=false){
  const partial=late||!v?.ms||v.ms!==expected;
  const result={mm:v?.ms?v.mm:null,partial};
  if(!late&&v?.uncertainMs&&v.ms+v.uncertainMs===expected)result.timing=true;
  return result;
 }
 for(const [d,v] of daily){
  let start=hour(Date.parse(d+'T12:00:00Z'));
  while(day(start-H)===d)start-=H;
  let stop=start+H;
  while(day(stop)===d)stop+=H;
  if(d===day(now))stop=end;
  Object.assign(v,total(v,stop-start,d===day(now)&&stale));
 }
 const get=d=>{
  const v=daily.get(d);
  return {mm:v?.mm??null,partial:v?.partial??true,...(v?.timing?{timing:true}:{})};
 };
 const rolling=Object.fromEntries(windows.map(w=>[w.h,total(w,w.h*H,stale)]));
 const summary={date:day(now),stamp:end??null,today:get(day(now)),yesterday:get(yesterday),last24:rolling[24]};
 return {spans,unassigned,first,end,bins,daily,rolling,summary,stale};
}
