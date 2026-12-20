import {analyse,references} from '../../rain-event-analysis.mjs';
import {renderEvents} from './rain-event-page.mjs';
export {analyse,refresh} from '../../rain-event-analysis.mjs';

export async function soilStatus(db,now=Date.now()){
 try{
  const sync=await db.prepare('SELECT * FROM local_soil_sync WHERE id=1').first();
  const recent=(await db.prepare('SELECT * FROM local_soil_readings WHERE seq IN (SELECT MAX(seq) FROM local_soil_readings GROUP BY sensor) ORDER BY sensor').all()).results;
  return {sync,recent,now};
 }catch{return {sync:null,recent:[],now};}
}
export function eventPage(events,offline=false,soil=null,now=Date.now(),archive={}){
 const visible=[...events];
 for(const ref of references){
  if(ref.start>now)continue;
  const saved=visible.find(e=>e.id===ref.id);
  if(saved)Object.assign(saved,{number:ref.number,original:ref.original});
  else if(offline)visible.push(analyse({spans:[],bins:new Map()},[],[],[],now).find(e=>e.id===ref.id));
 }
 return renderEvents(visible,offline,soil,now,archive);
}
