import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {archiveSoil} from '../src/soil-archive.mjs';
test('retry does not duplicate soil and missing connectivity is explicit',async()=>{
 const sql=new DatabaseSync(':memory:');
 const DB={prepare(q){
  const stmt=sql.prepare(q);let params=[];
  return {bind(...values){params=values;return this;},first:()=>stmt.get(...params),run:()=>stmt.run(...params)};
 }};
 const env={DB,SMART_GARDEN_MONITOR:{readFloodSoilPage:async after=>({more:false,
  entries:after?[]:[{seq:1,checked_at:Date.now(),pct:0,raw:3888,sensor:1,offline:0}]})}};
 await archiveSoil(env);await archiveSoil(env);
 assert.equal(DB.prepare('SELECT COUNT(*) AS n FROM local_soil_readings').first().n,1);
 assert.equal(DB.prepare('SELECT pct FROM local_soil_readings').first().pct,0);
 assert.equal(DB.prepare('SELECT status FROM local_soil_sync').first().status,'ok');
 await assert.rejects(archiveSoil({DB,SMART_GARDEN_MONITOR:{}}));
 assert.equal(DB.prepare('SELECT status FROM local_soil_sync').first().status,'error');
 sql.close();
});
