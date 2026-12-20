import {amount,sources} from './rain-display.mjs';
const H=3600000;

export const localRainStyle=`
.metrics.live{grid-template-columns:repeat(3,minmax(0,1fr))}
.metrics.live b{white-space:nowrap}
.eventline{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}
.eventline b{background:#eaf4fe;color:#175d98;border-radius:8px;padding:5px 9px}
.eventline b+b{background:#e7f6f2;color:#045f58}
.eventline span{font-size:.87rem;color:var(--soft)}
#regen .local-values a{text-decoration:none;display:block}
#regen .local-values a:hover b{text-decoration:underline}
#regen .local-values a:first-child{color:#175d98}
#regen .local-values a:last-child{color:#035f57}
#regen .status-row a{font-size:.86rem}
#regen .status-row{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 14px}
.gauge-status{display:flex;gap:7px;align-items:center;font-size:.86rem;color:var(--soft)}
.gauge-status:before{content:"";width:8px;height:8px;border-radius:50%;background:#13815f;flex:none}
.gauge-status.delayed,.caution,.incomplete{color:#8e4908}
.gauge-status.delayed:before{background:#c66c1a}
.local-values{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:17px 0 15px}
.local-values>a{border-radius:12px;padding:14px 16px;background:#eff5f7;color:var(--ink)}
.local-values>a:first-child{background:#eaf4fe;color:#175d98}
.local-values>a:last-child{background:#e7f6f2;color:#035f57}
.local-values span{font-size:.92rem;font-weight:600}
.local-values b{display:block;font-size:1.75rem;letter-spacing:-.04em;margin-top:3px}
.local-values small{margin-top:0;font-size:.82rem}
.local-more{display:grid;grid-template-columns:1fr 1fr;gap:0 12px;border-top:1px solid var(--line);margin-top:14px}
.local-more details{border:0;padding:13px 0 0;margin:0;font-size:.93rem}
.local-more details[open]{grid-column:1/-1}
.local-more summary{width:fit-content}
.local-more details:nth-child(2):not([open]) summary{margin-left:auto}
.local-more p{font-size:.91rem;line-height:1.55;color:var(--soft);margin-top:6px}
.local-more strong{color:var(--ink)}
.periods{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.periods div{background:#f1f6f8;padding:10px 12px;border-radius:9px}
.periods b{display:block;margin-top:3px}
.event-summary .event-date{font-size:.93rem;color:var(--soft);margin:5px 0 12px}
.event-summary .event-facts{display:flex;gap:6px 10px;flex-wrap:wrap}
.event-summary .event-facts b{border-radius:8px;background:#eaf4fe;color:#175d98;padding:6px 11px}
.event-summary .event-facts b+b{background:#e7f6f2;color:#045f58}
.event-summary .event-end{font-size:.92rem;border-top:1px solid var(--line);margin-top:16px;padding-top:12px}
.event-summary .event-end strong{white-space:nowrap}
.event-summary .event-delay{display:grid;grid-template-columns:1fr 1fr;gap:10px 20px;margin-top:9px}
.event-delay span{display:block;color:var(--soft);font-size:.88rem}
.event-delay b{font-size:1.13rem}
.event-summary .open-event{display:inline-block;text-decoration:none;background:#e7f6f2;padding:8px 13px;border-radius:9px}
.open-event:hover{background:#d6efeb;text-decoration:underline}
.event-summary .caution{font-size:.88rem}
@media(max-width:720px){
 .local-values{gap:7px}.local-values>a{padding:10px}
 .local-values b{font-size:1.45rem}.local-values span{font-size:.86rem}
 .periods{grid-template-columns:1fr 1fr}
 .metrics.live>div{padding:10px}
 .metrics.live b{font-size:1.23rem}
 .event-summary .event-delay{gap:8px}.event-delay span{font-size:.81rem}.event-delay b{font-size:1rem}
}
@media(max-width:590px){
 .local-values{margin:12px 0;gap:5px}.metrics.live{gap:5px;margin-top:12px}
 .local-values>a,.metrics.live>div{padding:9px 7px}
 .local-values span,.metrics.live span{display:block;font-size:.77rem}
 .local-values b,.metrics.live b{font-size:1.18rem}
 .local-values small,.metrics.live small{font-size:.73rem}
 .local-more details,.gauge-status,.local-more p,#regen .status-row a{font-size:.83rem}
 .eventline{font-size:.9rem}.eventline span{font-size:.8rem}
}
@media(max-width:380px){
 .local-values b,.metrics.live b{font-size:1.04rem}
 .local-values span,.metrics.live span{font-size:.72rem}
 .local-values>a,.metrics.live>div{padding:9px 5px}
 .local-more{column-gap:4px}.local-more summary{font-size:.79rem}
}
`;

const num=n=>n.toLocaleString('de-DE',{maximumFractionDigits:2});
const stamp=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const date=t=>stamp.format(t);
function metric(label,v,href){
 const known=Number.isFinite(v?.mm);
 const note=!known?'Keine Messung':v.timing?'Aufteilung offen':v.partial?'Datenlücke':'';
 return `<a href="${href}"><span>${label}</span><b>${known?num(v.mm)+' mm':'–'}</b>${note?'<small class="incomplete">'+note+'</small>':''}</a>`;
}
function importDetails(info){
 if(!info)return 'Noch kein protokollierter Importlauf';
 const state=info.status==='ok'?'Erfolgreich':info.status==='empty'?'Keine gültigen Quelldaten':
  info.status==='error'?'Fehler beim Abruf oder Speichern':'Unbekannt';
 return state+' · '+date(info.checked_at)+' Uhr · '+Number(info.received||0)+' empfangene Messwerte';
}

// Read diagnostic status separately. A failed transfer must not hide an archived measurement.
export async function rainDiagnostics(db,now,hours){
 const start=now-hours*H;
 const [stream,sync,backup,importStatus]=await Promise.allSettled([
  async()=>{const {results}=await db.prepare('SELECT checked_at,today_mm FROM local_rain_stream WHERE today_mm IS NOT NULL AND checked_at BETWEEN ? AND ? ORDER BY checked_at').bind(start,now).all();
   if(results.length)return results;
   const last=await db.prepare('SELECT checked_at,today_mm FROM local_rain_stream WHERE today_mm IS NOT NULL AND checked_at<? ORDER BY checked_at DESC LIMIT 1').bind(start).first();
   return last?[last]:[];},
  async()=>db.prepare('SELECT * FROM local_rain_sync WHERE id=1').first(),
  async()=>db.prepare('SELECT slot,status FROM local_rain_archive ORDER BY slot DESC LIMIT 1').first(),
  async()=>db.prepare('SELECT * FROM local_rain_import_status WHERE id=1').first()
 ].map(read=>read()));
 return {stream:stream.value??[],sync:sync.value,rain:backup.value?[backup.value]:[],importStatus:importStatus.value};
}

export function rainPanel(report,{stream,sync,rain,importStatus},now,hours,live){
 const {end,stale,summary,rolling:totals}=report;
 const start=now-hours*H;
 const stampHours=live?'#stundenwerte':'/analyse?stunden='+hours+'#stundenwerte';
 const yesterday=new Date(summary.date+'T12:00:00Z');
 yesterday.setUTCDate(yesterday.getUTCDate()-1);
 const clock=t=>new Date(t).toLocaleTimeString('de-DE',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'});
 const options=[24,48,72].map(h=>`<a href="/analyse?stunden=${h}#regen"${h===hours&&live?' aria-current="page"':''}>${h} Std.</a>`).join('');
 const other=[6,12,24,48,72].filter(h=>h!==hours).map(h=>
  `<div>${h} Std.<b>${amount(totals[h])}</b></div>`).join('');
 const peak=[...report.bins.values()].filter(b=>b.t>=start&&b.t+H<=now&&b.ms===H)
  .reduce((max,b)=>!max||b.mm>max.mm?b:max,null);
 const last=!end?'Keine Regenmessung vorhanden':stale?'Letzte Messung veraltet · '+date(end)+' Uhr':'Letzte Messung um '+clock(end)+' Uhr';
 const fault=importStatus?.status==='error'||sync?.status==='error'||(sync&&now-sync.checked_at>900000)||
  (rain.length>0&&(rain.at(-1).status!=='ok'||now-rain.at(-1).slot>900000));
 return `<section id="regen">
   <div class="spread"><h2>Regen am Haus</h2><div class="switch" role="group" aria-label="Zeitraum für Regen, Grafik und Stundenwerte">${options}</div></div>
   <div class="local-values">
    ${metric('Heute',summary.today,live?'#stundenwerte':'/analyse#stundenwerte')}
    ${metric('Gestern',summary.yesterday,'/analyse?tag='+yesterday.toISOString().slice(0,10)+'#verlauf')}
    ${metric('Letzte '+hours+' Std.',totals[hours],stampHours)}
   </div>
   <div class="status-row"><span class="gauge-status${stale||!end?' delayed':''}">${last}</span><a href="/rain-events#boden">Bodenfeuchte →</a></div>
   <div class="local-more">
    <details><summary>Weitere Zeiträume</summary><div class="periods">${other}</div>
     <small>Heute zählt ab Mitternacht. Die Summen für die letzten Stunden enden mit der letzten Regenmessung. Die Tabelle zeigt Uhrstunden inklusive der laufenden Stunde.</small>
     <p>Stärkste vollständig erfasste Stunde in den letzten ${hours} Stunden<br><strong>${peak?num(peak.mm)+' mm · '+date(peak.t)+'–'+clock(peak.t+H)+' Uhr':'Noch keine vollständige Stunde'}</strong></p>
    </details>
    <details id="messprotokoll"${fault?' open':''}><summary>Messprotokoll</summary>
     <p>Homematic IP · Letzter Regenzählerstand · ${end?new Date(end).toLocaleString('de-DE',{timeZone:'Europe/Paris'})+' Uhr':'–'}</p>
     ${sources(stream,sync,rain,start,now)}
     <p><strong>Historischer Import</strong> · ${importDetails(importStatus)}</p>
    </details>
   </div>
  </section>`;
}
