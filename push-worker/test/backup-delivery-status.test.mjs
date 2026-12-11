import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyBackupDelivery} from '../src/vigicrues-snapshot.mjs';
const now=Date.UTC(2026,11,11,20,0);
const row=(delivery,observation)=>({received_ms:now-delivery*60000,latest_ms:now-observation*60000});
test('delivery and measurement age are separate',()=>{
 assert.equal(classifyBackupDelivery(row(5,20),now).status,'current');
 assert.equal(classifyBackupDelivery(row(31,20),now).status,'delayed');
 assert.equal(classifyBackupDelivery(row(5,61),now).status,'delayed');
 assert.equal(classifyBackupDelivery(row(76,20),now).status,'stale');
 assert.equal(classifyBackupDelivery(row(5,181),now).status,'stale');
});
test('missing or future timestamps never imply healthy backup',()=>{
 assert.equal(classifyBackupDelivery(null,now).status,'missing');
 assert.equal(classifyBackupDelivery(row(-16,10),now).status,'missing');
 assert.equal(classifyBackupDelivery({received_ms:null,latest_ms:now},now).receivedAt,null);
 assert.equal(classifyBackupDelivery(row(10,20),now).receivedAt,new Date(now-600000).toISOString());
});
