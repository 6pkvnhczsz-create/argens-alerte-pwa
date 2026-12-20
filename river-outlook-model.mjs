// Experimental station-level estimates only. Never called by the alert logic.
// This function is also run unchanged in the historical replay.
export const outlookVersion='argens-analog-1';
export const horizons=[1,3];
export const rateBounds=[-151,-71,-31,-16,-6,5,15,30,70,150,300];
export function estimate(profiles,mm,rate,rain){
 if(!Number.isFinite(rate)||!Number.isFinite(mm)||rate < -660||rate>900||mm<850||mm>5100)return [];
 const k=rateBounds.filter(max=>rate>max).length;
 const band=Number.isFinite(rain)&&rain>=0&&rain<=170?Number(rain>=5)+Number(rain>=30):null;
 const result=[];
 for(const h of horizons){
  const cell=profiles[h][k];
  if(!cell?.all)break;
  // At low speeds centimetre rounding dominates. Above 3 cm/h use the
  // historical ratio of subsequent change to the measured hourly rate.
  const sample=band===null?null:cell[band];
  const typical=sample?(cell.all.value+sample.value)/2:cell.all.value;
  const level=Math.round(mm+typical*(Math.abs(rate)>30?rate:1));
  if(!Number.isFinite(level)||level<850||level>5100)break;
  result.push({h,level,days:cell.all.days,wetDays:sample?.days??null});
 }
 return result;
}
