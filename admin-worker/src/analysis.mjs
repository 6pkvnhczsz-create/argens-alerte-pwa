import {collectOutlook,verifyOutlook} from '../../river-outlook.mjs';
import {outlookCheck} from '../../river-outlook-data.mjs';
import {horizons} from '../../river-outlook-model.mjs';
import {historyView} from './analysis-history.mjs';
import {historyGraphic,dayArchive} from './analysis-graphics.mjs';
import {analysisStyle} from './analysis-style.mjs';
import {regionalCases,regionalMatch} from '../../rain-regional-history.mjs';
import {rainReport} from '../../rain-report.mjs';
import {soilStatus} from './rain-events.mjs';

const H=3600000,finite=Number.isFinite;
const zone={timeZone:'Europe/Paris'};
const dateFmt=new Intl.DateTimeFormat('de-DE',{...zone,day:'2-digit',month:'2-digit',year:'numeric'});
const timeFmt=new Intl.DateTimeFormat('de-DE',{...zone,hour:'2-digit',minute:'2-digit'});
const numFmt=new Intl.NumberFormat('de-DE',{maximumFractionDigits:1});
const metres=new Intl.NumberFormat('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
const time=t=>finite(t)?timeFmt.format(t):'–';
const day=t=>finite(t)?dateFmt.format(t):'–';
const date=t=>finite(t)?day(t)+' · '+time(t)+' Uhr':'–';
const num=(n,s='')=>finite(n)?numFmt.format(n)+s:'–';
const level=mm=>finite(mm)?metres.format(mm/1000)+' m':'–';
const rainText=v=>finite(v?.mm)?num(v.mm,' mm')+(v.partial?' · Lücken':''):'keine Messung';
const escape=s=>String(s).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
function delay(ms){
 if(!finite(ms))return 'offen';
 const n=Math.round(Math.abs(ms)/60000),h=Math.floor(n/60),m=n%60;
 if(!n)return 'zum Ende der Regenphase';
 return [h?h+' Std.':'',m?m+' Min.':'',ms<0?'vorher':'später'].filter(Boolean).join(' ');
}

async function homeReport(db,now){
 const series=await Promise.allSettled(['local_rain_history','local_rain_archive','local_rain_stream'].map(async table=>
  (await db.prepare('SELECT * FROM '+table+' WHERE checked_at BETWEEN ? AND ? ORDER BY checked_at')
   .bind(now-26*H,now).all()).results));
 const [past,live,stream]=series.map(s=>s.value??[]);
 return rainReport(past,live,now,stream);
}
function outlook(o,now,report){
 const fresh=finite(o.at)&&now-o.at<=900000;
 const measured=`<div><span>${fresh?'Pegel jetzt':'Letzter Pegel'}</span><b>${level(o.mm)}</b><small>${fresh?time(o.at)+' Uhr':date(o.at)}</small></div>`;
 const forecasts=horizons.map(h=>{
  const p=o.steps.find(p=>p.h===h);
  const target=o.at+h*H;
  const when=day(target)===day(o.at)?time(target)+' Uhr':date(target);
  return `<div class="prediction"><span>+${h} Std.</span><b>${p?'≈ '+level(p.level):'–'}</b><small>${p?when:'keine Schätzung'}</small></div>`;
 }).join('');
 // Use the same centimetre rounding as the two displayed levels.
 const first=o.steps[0],diff=first&&Math.round(first.level/10)-Math.round(o.mm/10);
 const heading=!first?'Prognose pausiert':diff===0?'Wenig Änderung erwartet':diff>0?'Tendenz steigend':'Tendenz fallend';
 const observed=o.mm-o.series.find(r=>r.observed_at===o.prior)?.level_mm;
 const trend=finite(observed)?`Seit ${time(o.prior)} Uhr ${!observed?'blieb der Pegel gleich':(observed>0?'stieg':'fiel')+' der Pegel um '+num(Math.abs(observed)/10,' cm')}.`:'';
 const note=first?`${trend} Bis ${time(o.at+H)} Uhr erwartet das Modell ${diff===0?'etwa denselben Stand':(diff>0?'einen Anstieg':'einen Rückgang')+' um etwa '+num(Math.abs(diff),' cm')}.`:'';
 const uses=o.steps.filter(p=>p.wetDays);
 const mode=!first?'':uses.length?`Regionalregen berücksichtigt für ${uses.map(p=>'+'+p.h+' Std.').join(' und ')}`:
  o.rain?'Nur Pegeltrend · wenige ähnliche Regenverläufe':'Nur Pegeltrend · regionale Regenwerte unvollständig';
 const caution=o.rate>=50?`<p class="notice">Bei so schnellem Anstieg lag der Fehler im Rückblick im Mittel bei ${num(outlookCheck[1].rapid.mae,' cm')} nach einer und ${num(outlookCheck[3].rapid.mae,' cm')} nach drei Stunden. Einzelne Abweichungen waren deutlich größer.</p>`:'';
 const rain=report?.summary?.today;
 const rainLabel=report?.stale?'veraltet':rain?.timing?'Aufteilung offen':rain?.partial?'Lücken':report?.end?'bis '+time(report.end)+' Uhr':'';
 return `<section class="lead" id="jetzt">
  <div class="spread"><h2>${heading}</h2><span class="tag">Testprognose</span></div>
  <div class="metrics">${measured}${forecasts}
  <div class="today"><span>Regen heute</span><b>${num(rain?.mm,' mm')}</b><small>${finite(rain?.mm)?rainLabel:'kein Messwert'}</small></div></div>
  ${note?'<p>'+note+'</p>':''}
  ${o.reason?'<p class="notice">'+escape(o.reason)+'</p>':''}
  ${first?`<small>${mode} · Stand ${time(o.issued)} Uhr</small>`:''}
  ${o.unsaved?'<p>Die Prognose konnte nicht für den späteren Vergleich gespeichert werden.</p>':''}
  ${caution}
  <small class="safety">Keine Entwarnung · amtliche Warnungen bei <a href="https://www.vigicrues.gouv.fr/" rel="noreferrer">Vigicrues</a></small>
 </section>`;
}

function conditions(o,report,soil,now){
 const recent=(soil?.recent||[]).filter(s=>s.checked_at<=now);
 const probes=recent.map(s=>{
  const status=s.offline?'offline':now-s.checked_at>H?'veraltet':finite(s.pct)?num(s.pct,' %'):finite(s.raw)?'Rohwert '+num(s.raw):'kein Wert';
  return `<b>${status}</b><small>Sonde ${Number(s.sensor)} · ${date(s.checked_at)}</small>`;
 }).join('');
 const local=report?.rolling?.[24];
 const day=o.rain;
 const regional=day?regionalMatch(day,day.end-24*H):null;
 const past=regional&&regionalCases.find(c=>c.end===regional.end);
 const lag=past?.hour?delay(past.peakAt-past.hourAt):null;
 const observe=finite(o.rate)&&Math.abs(o.rate)<16&&((report&&!report.stale&&report.rolling[6]?.mm>=5)||day?.mm>=20);
 return `<details><summary>Regen, Bodenfeuchte und regionale Vergleiche</summary>
  <div class="sources">
   <div><a href="/local-rain">Regen am Haus</a>
    <b>${rainText(local)}</b><small>24 Std.${report?.end?' bis '+date(report.end):''}${report?.stale&&report.end?' · veraltet':''}</small>
    ${report?.end?`<small>Letzte 6 Std. · ${rainText(report.rolling[6])}</small>`:''}</div>
   <div><a href="/rain-events#historie">Einzugsgebiet</a>
    <b>${day?num(day.mm,' mm'):'Zu wenig Daten'}</b>
    <small>${day?'24 Std. bis '+date(day.end)+' · Median aus '+day.count+' Stationen':'Mindestens 8 vollständige Stationen nötig'}</small></div>
   <div><a href="/rain-events#boden">Bodenfeuchte</a>
    ${probes||'<b>Kein Messwert</b><small>Warte auf die erste Sensormeldung</small>'}
    ${soil?.sync?.status==='error'?'<small>Abgleich fehlgeschlagen</small>':''}</div>
  </div>
  ${observe?'<p class="notice">Trotz geringer Pegeländerung kann sich der bereits gemessene Regen noch später bemerkbar machen.</p>':''}
  ${past?`<p>Am <a href="/rain-events#region-${new Date(regional.end).toISOString().slice(0,10)}">${dateFmt.format(regional.end)}</a> regnete es regional ähnlich viel. Auf ${regional.count} gemeinsamen Stationen lag der Median damals bei ${num(regional.prior,' mm')}, jetzt bei ${num(regional.current,' mm')}.</p>
   <small>Damals lag der höchste Messwert bei ${level(past.peak)}. ${lag?'Er wurde im Vergleich zur stärksten regionalen Regenstunde '+lag+' erfasst. ':''}Dieser einzelne Vergleich erlaubt keine Aussage zum heutigen Höchststand.</small>`:''}
  <small>Regen und Bodenfeuchte am Haus helfen beim Vergleich der Ereignisse. Für eine eigene Pegelprognose daraus fehlen noch genügend gemeinsame Messreihen.</small>
 <div class="links"><a href="/rain-events#historie">${regionalCases.length} regionale Fälle</a><a href="/rain-events">Regenereignisse im Detail</a><a href="/local-rain">Sensorprotokoll</a></div>
 </details>`;
}

function checks(live,o){
 const rows=horizons.map(h=>{
  const r=live?.[h];
  return `<div class="line"><span>+${h} Std. · ${r?.n?num(r.n)+' Vergleiche':'noch offen'}</span><strong>${r?.n?num(r.mae,' cm'):'–'}</strong></div>
   ${r?.n?`<small>Bei unverändertem Pegel läge der Fehler bei ${num(r.persistence,' cm')}.${r.rapid?' Bei schnellem Anstieg lag der Modellfehler bei '+num(r.rapidMae,' cm')+' ('+num(r.rapid)+' Vergleiche).':''}</small>`:''}`;
 }).join('');
 const replay=horizons.map(h=>{
  const r=outlookCheck[h];
  return `<h3>Nach ${h} ${h===1?'Stunde':'Stunden'}</h3>
  ${[['all','Alle Zeitpunkte'],['wet','Ab 5 mm regional in 24 Std.'],['rapid','Anstieg ab 5 cm pro Stunde']].map(([key,title])=>
   `<div class="line"><span>${title}<small>${num(r[key].n)} Zeitpunkte an ${r[key].days} Tagen</small></span><strong>${num(r[key].mae,' cm')}</strong></div>`).join('')}
   <p>Bei schnellem Anstieg lag jeder zehnte Fehler bei etwa ${num(r.rapid.p90,' cm')} oder darüber. Größte Abweichung in dieser Gruppe · ${num(r.rapid.worst,' cm')}.</p>`;
 }).join('');
 return `<details><summary>Wie gut waren die Prognosen?</summary>
  <p>Mittlerer absoluter Fehler der letzten 30 Tage. Kleinere Werte sind besser.</p>
  ${live?rows:'<p>Noch keine Auswertung verfügbar.</p>'}<small>30 Minuten nach dem Zielzeitpunkt prüfen wir die erste Schätzung je Messzeitpunkt. Dafür zählt der nächstgelegene Pegelwert innerhalb von fünf Minuten davor oder danach.</small>
  <details><summary>Rückblick von Januar 2025 bis Oktober 2026</summary>
   <p>Für diesen Test haben wir vergangene Situationen mit den damaligen Messwerten nachgerechnet. Die Zeitfenster überschneiden sich. Viele Messungen stammen vom selben Ereignis.</p>
   ${replay}
   <p>Der Rückblick half bei der Auswahl der Zeiträume. Die tatsächlichen Meldeverzögerungen können abweichen. Die Werte oben aus dem laufenden Betrieb prüfen das Ergebnis unabhängig.</p>
  </details>
  <details><summary>Wie entsteht die Schätzung?</summary>
  <p>Ausgangspunkt ist die jüngste Pegelmessung von Hub’Eau in Roquebrune-sur-Argens. Die App sucht einen Messwert 50 bis 70 Minuten davor und rechnet die Änderung auf eine Stunde um.</p>
  <p>Dann vergleicht sie die Geschwindigkeit mit Verläufen aus 2015 bis 2024. Bei einer Änderung bis 3 cm pro Stunde nutzt sie die mittlere Änderung (Median). Bei stärkerer Bewegung nutzt sie den Median des Verhältnisses von späterer Änderung zu bisheriger Geschwindigkeit.</p>
  <p>Jede Gruppe braucht mindestens 20 Messzeitpunkte an fünf Tagen. Wenn genug vergleichbare Tage vorliegen, zählt die Gruppe mit ähnlichem Regionalregen zur Hälfte. Dafür nutzt die App 24-Stunden-Summen von Météo-France in drei Gruppen unter 5 mm, von 5 bis unter 30 mm und ab 30 mm. Der letzte Stundenwert liegt wegen des Abrufplans mindestens 91 Minuten vor der Pegelmessung.</p>
  ${o.steps.map(p=>`<p>+${p.h} Std. · ${Number(p.days)} Vergleichstage nach Pegeltrend${p.wetDays?', davon '+Number(p.wetDays)+' mit ähnlichem Regen':''}.</p>`).join('')}
  <p>Das Modell berücksichtigt keinen künftigen Regen. Außerhalb des geprüften Pegelbereichs von 0,85 bis 5,10 m oder bei mehr als 15 Minuten alten Daten pausiert die Schätzung. Die Zeitpunkte beziehen sich auf die Messung. Ein genauer Scheitelzeitpunkt lässt sich daraus nicht ableiten.</p>
  <div class="links"><a href="/forecast-models">Modellvergleich</a><a href="/forecast-shadow">Prognose-Test</a></div></details>
 </details>`;
}

export async function analysisPage(db,now=Date.now(),params=new URLSearchParams()){
 const [projection,soil,archive]=await Promise.allSettled([
  collectOutlook(db,now),soilStatus(db,now),historyView(db,now,params)
 ]);
 const o=projection.value??{series:[],steps:[],reason:'Pegelarchiv vorübergehend nicht erreichbar.'};
 const v=archive.value;
 if(!v)console.error('Analysis history unavailable',archive.reason?.name);
 const local=v?.report??await homeReport(db,now);
 let stats=null;
 try{stats=await verifyOutlook(db,now);}catch{/* first run without an outlook archive */}
 const live=v?.mode==='recent'&&v.last===v.today;
 const html=`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="refresh" content="300"><title>Analyse! · Argens</title><style>${analysisStyle}</style></head>
  <body><header>
   <div class="spread"><a class="back" href="/">‹ Admin</a><a href="/analyse">Aktualisieren ↻</a></div>
   <div class="spread"><h1>Analyse!</h1><small>Roquebrune · ${date(now)}</small></div>
   <nav aria-label="Analyse"><a href="#jetzt">Ausblick</a><a href="#verlauf">Auswertung</a><a href="#archiv">Tagesarchiv</a></nav>
  </header>
  <main>${outlook(o,now,local)}${historyGraphic(v,o)}${dayArchive(v)}
  <section class="background"><h2>Mehr zur Analyse</h2>
   <p>Wir vergleichen den Pegeltrend und, soweit verfügbar, den Regen im Einzugsgebiet mit früheren Verläufen. Sobald neue Pegelwerte vorliegen, prüfen wir die Schätzungen.</p>
   ${conditions(o,local,soil.value,now)}
   <details><summary>Frühere Regenereignisse ansehen</summary>
   <div class="links">${(v?.fixed??[]).map(e=>`<a href="/analyse?fall=${e.number}#verlauf">${day(e.start)} · ${num(e.original.rain,' mm')}</a>`).join('')}<a href="/rain-events#referenzen">Alle Vergleiche</a></div>
   <small>Die ersten beiden Aufzeichnungen enthalten Messlücken.</small></details>
   ${checks(stats,o)}
  </section></main>
  <footer>${live?'Aktualisierung alle fünf Minuten':'Archivansicht · <a href="/analyse">Zum aktuellen Stand</a>'} · Die Testprognose löst keine Warnungen aus.</footer></body></html>`;
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
}
