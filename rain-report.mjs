// Shared by the archive and the private Smart Garden feed. Times are UTC ms.
const H=3600000, step=300000;
const dateFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
const hourFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',hourCycle:'h23'});
const day=t=>dateFmt.format(t);
const hour=t=>Math.floor(t/H)*H;
const valid=n=>Number.isFinite(n)&&n>=0&&n<=500;
const round=n=>Math.round(n*1000)/1000;

export function rainReport(history,live,now){
 const spans=[];
 const points=new Map(),bins=new Map(),daily=new Map();
 function add(p,priority){
  const at=p.checked_at;
  if(!Number.isFinite(at)||at<=0||at>now||!valid(p.today_mm))return;
  // Keep the 07:00 reset on its actual side of the boundary.
  let t=Math.round(at/step)*step;
  if(t>at&&t===hour(t)&&hourFmt.format(t)==='07')t-=step;
  if(t>now)t-=step;
  const old=points.get(t);
  if(!old||priority>old.priority||(priority===old.priority&&Math.abs(t-at)<Math.abs(t-old.at)))
   points.set(t,{t,at,priority,mm:p.today_mm,y:p.yesterday_mm});
 }
 for(const r of history)add(r,0);
 for(const r of live)if(r.status==='ok')add(r,1);
 const rows=[...points.values()].sort((a,b)=>a.t-b.t);
 const first=rows[0]?.t,end=rows.at(-1)?.t,stamp=rows.at(-1)?.at;
 const stale=!(now-stamp<=15*60000);
 const windows=[6,12,24,48,72].map(h=>({h,start:end-h*H,mm:0,n:0}));
 function credit(map,key,ms,mm){
  const v=map.get(key)||{t:key,n:0,mm:0};
  v.mm=round(v.mm+mm);v.n+=ms/step;map.set(key,v);
 }
 function span(a,b,mm){
  if(b<=a||mm<-.001)return;
  mm=Math.max(0,round(mm));
  spans.push({a,b,mm});
  // Across a boundary only zero rain can be split without estimating.
  if(hour(a)===hour(b-1))credit(bins,hour(a),b-a,mm);
  else if(!mm)for(let t=a;t<b;t=hour(t)+H)credit(bins,hour(t),Math.min(b,hour(t)+H)-t,0);
  if(day(a)===day(b-1))credit(daily,day(a),b-a,mm);
  else if(!mm)for(let t=a;t<b;t=hour(t)+H)credit(daily,day(t),Math.min(b,hour(t)+H)-t,0);
  for(const w of windows)if(b>w.start&&(a>=w.start||!mm)){
   w.mm=round(w.mm+mm);w.n+=(b-Math.max(w.start,a))/step;
  }
 }
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i];
  if(b.t-a.t>26*H)continue;
  const resets=[];
  for(let t=hour(a.t)+H;t<=b.t;t+=H)if(hourFmt.format(t)==='07')resets.push(t);
  // A pre-reset reading can arrive just after 07:00. Use the first
  // confirmed new counter instead of counting the old value twice.
  if(resets.length===1&&b.t===resets[0]&&rows[i+1]?.t-b.t<=step*3&&
     (rows[i+1].mm<b.mm || (valid(b.y)&&valid(rows[i+1].y)&&rows[i+1].y!==b.y))){
   rows[i]=a;continue;
  }
  const changed=valid(a.y)&&valid(b.y)&&Math.abs(b.y-a.y)>.001;
  if(!resets.length){
   if(!changed)span(a.t,b.t,b.mm-a.mm);
  }else if(resets.length===1){
   const reset=resets[0];
   if(valid(b.y)&&b.y>=a.mm-.001&&(changed||b.mm<a.mm||!a.mm||!valid(a.y))){
    span(a.t,reset,b.y-a.mm);
    if(reset===b.t)b.mm=0;else span(reset,b.t,b.mm);
   }else if(b.mm<a.mm){if(reset===b.t)b.mm=0;else span(reset,b.t,b.mm);}
  }
 }
 const current=hour(now);
 let midnight=current;
 while(day(midnight-H)===day(now))midnight-=H;
 const yesterday=day(midnight-H);
 function total(v,expected,late=false){
  return {mm:v?.n?v.mm:null,partial:late||!v?.n||v.n!==expected};
 }
 for(const [d,v] of daily){
  let start=hour(Date.parse(d+'T12:00:00Z'));
  while(day(start-H)===d)start-=H;
  let stop=start+H;
  while(day(stop)===d)stop+=H;
  if(d===day(now))stop=end;
  v.partial=total(v,(stop-start)/step,d===day(now)&&stale).partial;
 }
 const get=d=>({mm:daily.get(d)?.mm??null,partial:daily.get(d)?.partial??true});
 const rolling=Object.fromEntries(windows.map(w=>[w.h,total(w,w.h*12,stale)]));
 const summary={date:day(now),stamp:stamp??null,today:get(day(now)),yesterday:get(yesterday),last24:rolling[24]};
 return {spans,first,end,bins,daily,rolling,summary,stale};
}
