// The same five-minute job imports an independent, strictly read-only feed.
// No failure here affects alerts, weather collection or irrigation.
export async function archiveSoil(env){
 const db=env.DB;
 await db.prepare('CREATE TABLE IF NOT EXISTS local_soil_sync (id INTEGER PRIMARY KEY, checked_at INTEGER, status TEXT)').run();
 let status='error';
 try{
  await db.prepare('CREATE TABLE IF NOT EXISTS local_soil_readings (seq INTEGER PRIMARY KEY,sensor INTEGER NOT NULL,checked_at INTEGER NOT NULL,pct REAL,raw REAL,offline INTEGER NOT NULL)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS local_soil_by_time ON local_soil_readings(checked_at)').run();
  let after=(await db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM local_soil_readings').first()).n;
  const {entries,more}=await env.SMART_GARDEN_MONITOR.readFloodSoilPage(after);
  if(!Array.isArray(entries)||entries.length>200||typeof more!=='boolean'||(!entries.length&&more))throw Error('Invalid soil page');
  for(const p of entries){
   if(!Number.isSafeInteger(p.seq)||p.seq<=after||!Number.isSafeInteger(p.sensor)||p.sensor<=0||
      !Number.isSafeInteger(p.checked_at)||p.checked_at<=0||![0,1].includes(p.offline)||
      !(p.pct===null||(Number.isFinite(p.pct)&&p.pct>=0&&p.pct<=100))||
      !(p.raw===null||(Number.isFinite(p.raw)&&p.raw>=0&&p.raw<=65535)))throw Error('Invalid soil reading');
   after=p.seq;
  }
  if(entries.length)await db.prepare(`INSERT INTO local_soil_readings(seq,sensor,checked_at,pct,raw,offline)
    SELECT json_extract(value,'$.seq'),json_extract(value,'$.sensor'),json_extract(value,'$.checked_at'),
           json_extract(value,'$.pct'),json_extract(value,'$.raw'),json_extract(value,'$.offline')
    FROM json_each(?) WHERE true ON CONFLICT(seq) DO NOTHING`).bind(JSON.stringify(entries)).run();
  status=more?'catching_up':'ok';
 }finally{
  await db.prepare('INSERT OR REPLACE INTO local_soil_sync VALUES(1,?,?)').bind(Date.now(),status).run();
 }
}
