import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {BACKUP_CRON,refreshVigicruesBackups,reserveBackupStations} from '../src/cloudflare-backup.mjs';
import {HOME_STATION as home,MANDATORY_BACKUP_STATIONS as fixed,storedVigicruesObservations,backupDeliveryStatus,ingestSnapshot} from '../src/vigicrues-snapshot.mjs';
const minute=60000,now=Date.UTC(2026,11,20,20,2),extra='A123456789';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE user_station_settings(user_id INTEGER,station_code TEXT);
 CREATE TABLE app_users(id INTEGER,status TEXT);
 INSERT INTO app_users VALUES(1,'active'),(2,'inactive');
 INSERT INTO user_station_settings VALUES(1,'${extra}'),(2,'B123456789'),(1,'${home}')`);
 const db={prepare(q){
  const stmt=sql.prepare(q);let params=[];
  return {bind(...args){params=args;return this},async all(){return {results:stmt.all(...params)}},
    async first(){return stmt.get(...params)},async run(){return {meta:stmt.run(...params)}}};
 }};
 const seen=[];
 const refresh=(at,override)=>refreshVigicruesBackups(db,at,{clock:()=>at,fetchImpl:async (url,options)=>{
  assert.equal(options.redirect,'manual'); // Workers supports manual or follow.
  const parsed=new URL(url);
  assert.equal(parsed.origin,'https://www.vigicrues.gouv.fr');
  const code=parsed.searchParams.get('CdStationHydro');
  seen.push(code);
  const Serie={CdStationHydro:code,GrdSerie:'H',ObssHydro:[
   {DtObsHydro:now-7*minute,ResObsHydro:1.829},{DtObsHydro:now-2*minute,ResObsHydro:1.805},
   {DtObsHydro:now-5*86400000,ResObsHydro:1.6}]};
  if(code===home&&override)return override(Serie,parsed);
  return Response.json({Serie});
 }});
 return {sql,db,seen,refresh};
}
test('Cloudflare runs its own five-minute schedule distinct from all alert checks',()=>{
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
 assert.deepEqual(config.triggers.crons,['*/5 * * * *',BACKUP_CRON]);
 assert.deepEqual(BACKUP_CRON.split(' ')[0].split(',').map(Number),Array.from({length:12},(_,i)=>2+5*i));
});
test('two independent deliveries with unchanged observations, including upstream and subscribed stations',async()=>{
 const {db,seen,refresh}=fixture();
 assert.deepEqual(await refresh(now),{stations:7,stored:7,failed:0,ignored:0});
 assert.deepEqual(seen,[...fixed,extra]);
 const then=now+5*minute;
 await refresh(then);
 const row=await backupDeliveryStatus(db,home,{now:then});
 assert.equal(row.transport,'cloudflare-cron');
 assert.equal(Date.parse(row.receivedAt),then);
 assert.equal(Date.parse(row.observedAt),now-2*minute);
 assert.equal(Date.parse(row.cloudflare.previousSuccessAt),now);
 assert.equal(Date.parse(row.cloudflare.lastSuccessAt),then);
 const result=await storedVigicruesObservations(db,home,{now:then});
 assert.equal(result.transport,'cloudflare-cron');
 assert.deepEqual(result.points.map(r=>r.mm),[1805,1829]);
});
test('a failed source cannot advance receipt time, mask a stale backup or block the other stations',async()=>{
 const {db,refresh}=fixture();
 await refresh(now);
 let time=now;
 for(const override of [
  ()=>new Response(null,{status:403}),()=>new Response('<html>Maintenance</html>'),
  s=>Response.json({Serie:{...s,CdStationHydro:extra}}),
  s=>Response.json({Serie:{...s,GrdSerie:'Q'}}),
  s=>Response.json({Serie:{...s,ObssHydro:[s.ObssHydro[0],s.ObssHydro[0]]}}),
  s=>Response.json({Serie:{...s,ObssHydro:[s.ObssHydro[0],{DtObsHydro:now,ResObsHydro:null}]}}),
  s=>Response.json({Serie:{...s,ObssHydro:s.ObssHydro.map(p=>({...p,DtObsHydro:p.DtObsHydro-4*3600000}))}})
 ]){
  time+=5*minute;
  assert.deepEqual(await refresh(time,override),{stations:7,stored:6,failed:1,ignored:0});
  assert.equal(Date.parse((await backupDeliveryStatus(db,home,{now})).receivedAt),now);
 }
 const late=now+80*minute;
 await refresh(late,()=>new Response(null,{status:403}));
 const status=await backupDeliveryStatus(db,home,{now:late});
 assert.equal(status.status,'stale');assert.equal(status.cloudflare.result,'http_403');
 assert.equal(Date.parse(status.cloudflare.lastSuccessAt),now);
 await assert.rejects(storedVigicruesObservations(db,home,{now:late}),/outdated/);
});
test('a newer observation is never replaced by an older scheduled one',async()=>{
 const {db,refresh}=fixture();
 await ingestSnapshot(db,{station:home,readings:[[now,1850],[now-minute,1821]],collectedAt:now},{runId:'12',now});
 assert.equal((await refresh(now+minute)).ignored,1);
 const latest=await storedVigicruesObservations(db,home,{now:now+minute});
 assert.equal(latest.points[0].mm,1850);assert.equal(latest.transport,'github-actions');
});

test('only follows secure Vigicrues redirects and checks the resulting station',async()=>{
 const {refresh,db}=fixture();
 const redirect=location=>new Response(null,{status:302,headers:{Location:location}});
 await refresh(now,(Serie,url)=>url.pathname==='/services/observations.json'?
   redirect('/series?'+url.searchParams):Response.json({Serie}));
 assert.equal((await backupDeliveryStatus(db,home,{now})).cloudflare.result,'stored');
 for(const [i,[url,expected]] of [
  ['https://vigicrues.gouv.fr.example.org/','external_redirect'],
  ['http://www.vigicrues.gouv.fr/','external_redirect'],
  ['/loop?CdStationHydro='+home,'redirect_limit']
 ].entries()){
  const time=now+(i+1)*5*minute;
  await refresh(time,()=>redirect(url));
  const status=await backupDeliveryStatus(db,home,{now:time});
  assert.equal(status.cloudflare.result,expected);
  assert.equal(Date.parse(status.receivedAt),now);
 }
});

test('external publisher only fills missing or delayed backups, without changing Cloudflare polling',async()=>{
 const {refresh,db}=fixture();
 const listing=at=>reserveBackupStations(db,{now:at});
 assert.equal((await listing(now)).stations.length,7);
 await refresh(now,()=>new Response(null,{status:503}));
 assert.deepEqual((await listing(now+minute)).stations,[home]);
 await refresh(now+5*minute);
 assert.deepEqual((await listing(now+6*minute)).stations,[]);
 assert.equal((await listing(now+16*minute)).stations.length,7);
 await refresh(now+60*minute);
 assert.equal((await listing(now+61*minute)).stations.length,7);
});
