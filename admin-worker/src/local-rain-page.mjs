import {analysisStyle} from './analysis-style.mjs';
import {amount,sources,timingNote} from './rain-display.mjs';

const style=`
header .spread:nth-child(2){row-gap:2px}
.gauge-status{display:flex;gap:7px;align-items:center;font-size:.86rem;color:var(--soft)}
.gauge-status:before{content:"";width:8px;height:8px;border-radius:50%;background:#13815f;flex:none}
.gauge-status.delayed,.caution,.incomplete{color:#8e4908}
.gauge-status.delayed:before{background:#c66c1a}
.local-values{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:17px 0 15px}
.local-values>div{border-radius:12px;padding:14px 16px;background:#eff5f7}
.local-values>div:first-child{background:#eaf4fe;color:#175d98}
.local-values>div:last-child{background:#e7f6f2;color:#035f57}
.local-values span{font-size:.92rem;font-weight:600}
.local-values b{display:block;font-size:1.75rem;letter-spacing:-.04em;margin-top:3px}
.local-values small{margin-top:0;font-size:.82rem}
.source-row{display:flex;align-items:baseline;justify-content:space-between;gap:5px 16px;flex-wrap:wrap}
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
.local-plot svg{display:block;width:100%;height:auto;fill:var(--ink);margin:13px 0 5px}
.local-plot .peak{font-size:.95rem;background:#f0f6f8;padding:10px 12px;border-radius:9px}
.local-plot .peak b{display:block}
.local-plot .peak small{margin-top:3px}
.local-plot .spread a{font-size:.92rem}
.rain-table{overflow-x:auto;margin-top:14px}
.rain-table th,.rain-table td{padding:10px 9px;border-color:var(--line)}
.rain-table th{color:#345769;background:#eff5f7}
.rain-table th:first-child,.rain-table td:first-child{text-align:left}
.rain-table tr:first-child th:first-child{border-radius:9px 0 0 0}
.rain-table tr:first-child th:last-child{border-radius:0 9px 0 0}
.rain-table .date-line th{background:#e7f3f2;color:#0b5754}
.rain-table details{border:0;margin:0;padding:0}
.rain-table td,.rain-table th{vertical-align:top}
.rain-table table table td{font-size:.83rem;padding:6px 3px}
#stunden td:first-child{white-space:nowrap}
@media(max-width:720px){
 .local-values{gap:7px}.local-values>div{padding:10px}
 .local-values b{font-size:1.45rem}.local-values span{font-size:.86rem}
 .periods{grid-template-columns:1fr 1fr}
 .event-summary .event-date{font-size:.84rem}
 .event-summary{display:flex;flex-direction:column}
 .event-summary .spread{display:contents}
 .event-summary .open-event{order:1;margin-top:14px;text-align:center;padding:11px}
 .local-plot .axis-title{font-size:23px}
 .local-plot .scale,.local-plot .tick{font-size:18px}
 .local-plot .minor{display:none}
}
@media(max-width:590px){
 .local-plot .axis-title{font-size:29px;font-weight:600}
 .local-plot .scale,.local-plot .tick{font-size:24px}
 .local-values{margin:12px 0;gap:5px}
 .local-values>div{padding:9px 7px}.local-values span{display:block;font-size:.77rem}
 .local-values b{font-size:1.24rem}.local-values small{font-size:.73rem}
 .local-more details,.gauge-status,.local-more p{font-size:.83rem}
 .event-summary .event-delay{gap:8px}.event-delay span{font-size:.81rem}.event-delay b{font-size:1rem}
 .event-summary .event-facts{gap:7px}.event-summary .event-facts b{font-size:.92rem;padding:6px 9px}
 .rain-table th,.rain-table td{padding:9px 5px}
 .local-plot .spread{gap:4px 12px}
}
@media(max-width:380px){
 .source-row{gap:4px}.source-row a,.gauge-status{font-size:.77rem}
 .local-values b{font-size:1.11rem}.local-values span{font-size:.72rem}
 .local-values>div{padding:9px 5px}.local-more{column-gap:4px}
 .local-more summary{font-size:.79rem}
}
`;

const num=n=>n.toLocaleString('de-DE',{maximumFractionDigits:2});
const stamp=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const date=t=>stamp.format(t);
function metric(label,v){
 const known=Number.isFinite(v?.mm);
 const note=!known?'Keine Messung':v.timing?'Aufteilung offen':v.partial?'Datenlücke':'';
 return `<div><span>${label}</span><b>${known?num(v.mm)+' mm':'–'}</b>${note?'<small class="incomplete">'+note+'</small>':''}</div>`;
}
function importDetails(info){
 if(!info)return 'Noch kein protokollierter Importlauf';
 const state=info.status==='ok'?'Erfolgreich':info.status==='empty'?'Keine gültigen Quelldaten':
  info.status==='error'?'Fehler beim Abruf oder Speichern':'Unbekannt';
 return state+' · '+date(info.checked_at)+' Uhr · '+Number(info.received||0)+' empfangene Messwerte';
}

export function localRainPage({hours,now,start,end,stale,summary,totals,stream,sync,rain,importStatus,teaser,
 peak,clock,maxRain,maxRiver,bars,paths,labels,binCount,riverCount,unassigned,table,archiveTable}){
 const options=[24,48,72].map(h=>`<a href="/local-rain?hours=${h}"${h===hours?' aria-current="page"':''}>${h} Std.</a>`).join('');
 const other=[6,12,24,48,72].filter(h=>h!==hours).map(h=>
  `<div>${h} Std.<b>${amount(totals[h])}</b></div>`).join('');
 const last=!end?'Keine Regenmessung vorhanden':stale?'Letzte Messung veraltet · '+date(end)+' Uhr':'Letzte Messung um '+clock(end)+' Uhr';
 const fault=importStatus?.status==='error'||sync?.status==='error'||(sync&&now-sync.checked_at>900000)||
  (rain.length>0&&(rain.at(-1).status!=='ok'||now-rain.at(-1).slot>900000));
 const hourlyLink=hours===24?'/analyse#stundenwerte':'/analyse?stunden='+hours+'#stundenwerte';
 return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Lokaler Niederschlag · Argens</title><style>${analysisStyle}${style}</style></head>
 <body><header>
  <div class="spread"><a href="/analyse">‹ Analyse!</a><a href="/local-rain?hours=${hours}">Aktualisieren ↻</a></div>
  <div class="spread"><h1>Lokaler Niederschlag</h1><small>Roquebrune · Homematic IP</small></div>
  <nav aria-label="Messwerte und Auswertungen">
   <a href="${hourlyLink}">Stundenwerte</a><a href="/rain-events">Regen und Pegel</a>
   <a href="/forecast-models">Modellvergleich</a><a href="/rain-events#boden">Bodenfeuchte</a>
  </nav>
 </header>
 <main>
  <section class="lead">
   <div class="spread"><h2>Regen am Haus</h2><div class="switch" role="group" aria-label="Zeitraum">${options}</div></div>
   <div class="local-values">
    ${metric('Heute',summary.today)}${metric('Gestern',summary.yesterday)}${metric('Letzte '+hours+' Std.',totals[hours])}
   </div>
   <div class="source-row"><span class="gauge-status${stale||!end?' delayed':''}">${last}</span><a href="#archiv">Tagesarchiv ↓</a></div>
   <div class="local-more">
    <details><summary>Weitere Zeiträume</summary><div class="periods">${other}</div>
     <small>Heute zählt ab Mitternacht. Die Zeiträume in Stunden enden mit der letzten Messung.</small></details>
    <details${fault?' open':''}><summary>Messprotokoll</summary>
     <p>Letzter Regenzählerstand · ${end?new Date(end).toLocaleString('de-DE',{timeZone:'Europe/Paris'})+' Uhr':'–'}</p>
     ${sources(stream,sync,rain,start,now)}
     <p><strong>Historischer Import</strong> · ${importDetails(importStatus)}</p>
    </details>
   </div>
  </section>
  ${teaser}
  <section class="local-plot" id="grafik">
   <div class="spread"><h2>Regen und Pegel</h2><a href="#stunden">Stündliche Regenmengen ↓</a></div>
   <small>Letzte ${hours} Stunden · ${date(start)} bis ${date(now)} Uhr</small>
   <div class="chart"><svg viewBox="-30 -6 825 370" role="img" aria-label="Regen und Pegelverlauf">
    <text class="axis-title" x="50" y="25">Regen je Stunde (mm), Skala 0–${num(maxRain)}</text><path d="M50 50V150H750" fill="none" stroke="#aaa"/>${bars}
    <text class="axis-title" x="50" y="190">Pegel (m), Skala 0–${num(maxRiver)}</text><path d="M50 210V310H750" fill="none" stroke="#aaa"/>${paths}${labels}
   </svg></div>
   <div class="peak">Stärkste vollständig erfasste Stunde
    <b>${peak?num(peak.mm)+' mm · '+date(peak.t)+'–'+clock(peak.t+3600000)+' Uhr':'Noch keine vollständige Stunde'}</b>
    <small>Hellblaue Balken zeigen unvollständige Stunden. Sie zählen bei diesem Vergleich nicht mit.</small>
   </div>
   <small>${binCount} Stunden mit Regenmessungen · ${riverCount} Pegelwerte. Leere Bereiche stehen für fehlende Werte.</small>
  </section>
  <section id="stunden"><div class="spread"><h2>Stündliche Regenmengen</h2><a href="${hourlyLink}">Mit Pegel →</a></div>
   ${timingNote(unassigned,start)}
   <div class="rain-table"><table><tr><th>Uhrzeit</th><th>Regen</th></tr>${table}</table></div>
   <small>Ein Strich steht für fehlende Werte. „Aufteilung offen“ bedeutet, dass Regen über eine Stundengrenze fiel. Bei Mitternacht zählt die Menge zum neuen Tag. Bei „Datenlücke“ fehlt ein verlässlicher Zählerstand. Die Auswertung nutzt die tatsächlichen Empfangszeiten. Zählerresets werden nur bei eindeutigen Zählerständen rekonstruiert.</small>
  </section>
  <section id="archiv"><h2>Historisches Niederschlagsarchiv</h2>
   <small>Wähle ein Datum für die Stundenwerte. Das Archiv zeigt alle Tage unabhängig vom gewählten Zeitraum.</small>
   <div class="rain-table"><table><tr><th>Datum</th><th>Gesamt</th><th>Stärkste volle Stunde</th><th>Abdeckung</th></tr>${archiveTable}</table></div>
   <small>Die Abdeckung bezieht sich auf die Tagessumme bis zum letzten Messpunkt. Fehlende Werte bleiben offen.</small>
  </section>
 </main>
 <footer>Ortszeit in Roquebrune · Nur interne Beobachtung</footer>
 </body></html>`;
}
