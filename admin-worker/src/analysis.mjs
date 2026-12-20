import {collectOutlook,verifyOutlook} from '../../river-outlook.mjs';
import {outlookCheck} from '../../river-outlook-data.mjs';
import {horizons} from '../../river-outlook-model.mjs';
import {distinctEpisodes,reasonsFor,references,riverTiming} from '../../rain-event-analysis.mjs';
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
const change=d=>finite(d)?(d>0?'+':'')+num(d/10,' cm'):'–';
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
async function lastEvent(db,now){
 const saved=(await db.prepare(`SELECT payload FROM garden_river_events
   WHERE start_ms<=? AND updated_ms<=? AND id NOT LIKE 'ref-%' ORDER BY start_ms DESC LIMIT 80`)
  .bind(now,now).all()).results.map(r=>JSON.parse(r.payload));
 return distinctEpisodes(saved).find(e=>e.stop<=now&&reasonsFor(e).length);
}

function chart(o){
 const points=o.series.filter(p=>p.observed_at>=o.at-3*H);
 if(!o.steps.length||points.length<2)return '';
 const values=[...points.map(p=>p.level_mm),...o.steps.map(p=>p.level)];
 const high=Math.max(...values),low=Math.min(...values),middle=(high+low)/2;
 const range=Math.ceil(Math.max(100,high-low+40)/20)*20;
 const x=t=>+(210+(t-o.at)/H*50).toFixed(1);
 const y=mm=>+(69-(mm-middle)*100/range).toFixed(1);
 const labels=[-3,0,1,3].map(h=>`<text x="${x(o.at+h*H)}" y="146" text-anchor="middle">${time(o.at+h*H)}</text>`).join('');
 const grid=[1,0,-1].map(k=>{
  const v=middle+k*range/2;
  return `<path d="M56 ${y(v)}h315" stroke="#d4e4e6"/><text x="48" y="${y(v)+4}" text-anchor="end">${metres.format(v/1000)}</text>`;
 }).join('');
 const lines=points.map((p,i)=>{
  const prior=points[i-1];
  const join=prior&&p.observed_at-prior.observed_at<=900000;
  return `<path d="M${x(p.observed_at)} ${y(p.level_mm)}${join?' L'+x(prior.observed_at)+' '+y(prior.level_mm):'h0'}" stroke="#00746e" stroke-width="2.7" stroke-linecap="round"/>`;
 }).join('');
 const dots=o.steps.map(p=>`<circle cx="${x(o.at+p.h*H)}" cy="${y(p.level)}" r="5" fill="#b15313"/>`).join('');
 return `<figure><svg viewBox="0 0 386 156" role="img" aria-label="Pegel in Metern in den letzten drei Stunden und geschätzte Einzelwerte. Lücken über 15 Minuten bleiben offen.">
  <rect x="210" y="8" width="161" height="120" rx="6" fill="#fff5e7"/>${grid}${labels}${lines}
  <circle cx="210" cy="${y(o.mm)}" r="4" fill="#00746e"/>${dots}</svg>
  <figcaption><span>Messungen in m</span><span>Geschätzte Werte</span></figcaption></figure>`;
}

function outlook(o,now){
 const fresh=finite(o.at)&&now-o.at<=900000;
 const measured=`<div><span>${fresh?'Gemessen':'Letzter Pegel'}</span><b>${level(o.mm)}</b><small>${fresh?time(o.at)+' Uhr':date(o.at)}</small></div>`;
 const forecasts=horizons.map(h=>{
  const p=o.steps.find(p=>p.h===h);
  const target=o.at+h*H;
  const when=day(target)===day(o.at)?time(target)+' Uhr':date(target);
  return `<div><span>+${h} Std.</span><b>${p?'≈ '+level(p.level):'–'}</b><small>${p?when:'keine Schätzung'}</small></div>`;
 }).join('');
 // Use the same centimetre rounding as the two displayed levels.
 const first=o.steps[0],diff=first&&Math.round(first.level/10)-Math.round(o.mm/10);
 const heading=!first?'Prognose pausiert':diff===0?'Voraussichtlich wenig Änderung':diff>0?'Tendenz steigend':'Tendenz fallend';
 const observed=o.mm-o.series.find(r=>r.observed_at===o.prior)?.level_mm;
 const trend=finite(observed)?`Seit ${time(o.prior)} Uhr ${!observed?'blieb der Pegel gleich':(observed>0?'stieg':'fiel')+' der Pegel um '+num(Math.abs(observed)/10,' cm')}.`:'';
 const note=first?`${trend} Bis ${time(o.at+H)} Uhr erwartet das Modell ${diff===0?'etwa denselben Stand':(diff>0?'einen Anstieg':'einen Rückgang')+' um etwa '+num(Math.abs(diff),' cm')}.`:'';
 const uses=o.steps.filter(p=>p.wetDays);
 const mode=!first?'':uses.length?`Regionalregen berücksichtigt für ${uses.map(p=>'+'+p.h+' Std.').join(' und ')}`:
  o.rain?'Nur Pegeltrend. Es gibt zu wenige Vergleiche mit ähnlichem Regen.':'Nur Pegeltrend. Die regionale Regenreihe ist unvollständig.';
 const caution=o.rate>=50?`<p class="notice">Bei so schnellem Anstieg lag der Fehler im Rückblick im Mittel bei ${num(outlookCheck[1].rapid.mae,' cm')} nach einer und ${num(outlookCheck[3].rapid.mae,' cm')} nach drei Stunden. Einzelne Abweichungen waren deutlich größer.</p>`:'';
 return `<section class="lead">
  <div class="top"><span class="tag">Testprognose</span><small>Argens · Roquebrune</small></div>
  <h2>${heading}</h2>${note?'<p>'+note+'</p>':''}
  <div class="metrics">${measured}${forecasts}</div>
  ${o.reason?'<p class="notice">'+escape(o.reason)+'</p>':''}
  ${first?`<small>Berechnet um ${time(o.issued)} Uhr · ${mode}</small>`:''}
  ${o.unsaved?'<p>Die Prognose konnte nicht für den späteren Vergleich gespeichert werden.</p>':''}
  ${caution}${chart(o)}
  <p class="safety">Der Pegel kann zwischen den Zeitpunkten höher liegen. Die Schätzung gibt keine Entwarnung. <a href="https://www.vigicrues.gouv.fr/" rel="noreferrer">Amtliche Warnungen bei Vigicrues</a></p>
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
 return `<section><h2>Wie nass ist es?</h2>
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
 </section>`;
}

function episode(e,now){
 const ref=references.filter(r=>r.original.asOf<=now).at(-1);
 const fallback=!e&&ref;
 const item=e||ref;
 const timing=item&&riverTiming(item,!!fallback);
 const t=timing?.period;
 const peak=fallback?ref.original.peak*1000:e?.peak;
 const comparison=e?.comparison;
 const ongoing=e&&e.until>now;
 const elapsed=e&&now-e.stop>900000&&ongoing;
 const incomplete=fallback||elapsed||e?.rain?.partial||e?.gap||e?.uncertainTime||e?.rainStale;
 const headline=fallback?'Letzte feste Referenz':ongoing?'Laufendes Regenereignis':'Letztes relevantes Regenereignis';
 const best=comparison?.best;
 const match=best?`<p>Ähnlichster lokaler Verlauf am ${day(best.start)}. ${comparison.minutes?'Nach jeweils '+num(comparison.minutes)+' Minuten':'Über das gesamte Ereignis'} lag der größte gemessene Anstieg damals bei ${num(best.then.delta,' cm')}, diesmal bei ${num(best.now.delta,' cm')}.</p>`:'';
 return `<section><h2>${headline}</h2>
  ${item?`<p>${date(item.start)} bis ${date(fallback?Math.min(ref.stop,ref.original.asOf):e.to)} · ${fallback?num(ref.original.rain,' mm'):num(e.rain?.mm,' mm')} am Haus.${incomplete?' Die Daten sind lückenhaft.':''}</p>
   ${t?`<p>Die stärkste erfasste Regenphase brachte <strong>${num(t.mm,' mm')}</strong>. Sie endete am ${date(t.end)}.</p>
   <div class="line"><span>Erstmals mindestens 5 cm höher</span><strong>${timing.rise?delay(timing.rise.delayMs):'nicht belegt'}</strong></div>
   <div class="line"><span>Höchster Messwert${ongoing?' bisher':''} · ${level(peak)}</span><strong>${timing.peak?delay(timing.peak.delayMs):'Zeit offen'}</strong></div>
   <small>Beide Zeiten zählen ab Ende dieser Regenphase. ${elapsed?'Letzter Stand vom '+date(e.stop)+'. ':ongoing?'Die Beobachtung läuft noch. ':''}${incomplete?'Der tatsächliche Anstieg oder Höchststand kann zwischen den Messungen liegen.':''}</small>`:'<p>Das Zeitfenster des stärksten Regens ist noch unklar.</p>'}
   ${match}${e?`<p><a href="/rain-events#vergleich">${comparison?.matched?'Ähnliche lokale Verläufe ansehen ('+num(comparison.matched)+')':'Referenzen und Datenlage ansehen'}</a></p>`:''}`:
  '<p>Es liegt noch kein auswertbares lokales Ereignis vor.</p>'}
  <div class="links"><a href="/rain-events#referenzen">Feste Referenzen</a><a href="/rain-events#historie">${regionalCases.length} regionale Fälle</a></div>
 </section>`;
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
 return `<section><h2>Wie gut waren die Prognosen?</h2>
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
  <a href="/forecast-models">Weitere Testmodelle</a></details>
 </section>`;
}

const css=`
*{box-sizing:border-box}body{margin:auto;padding:20px;max-width:900px;color:#143548;background:#f3f8fa;font:16px/1.48 system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:#006963;font-weight:650;text-underline-offset:3px}nav,.links,.top,.line,header,figcaption{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,.links{justify-content:flex-start;gap:12px 22px}nav a{text-decoration:none}header{padding:21px 0 17px}h1,h2,h3,p,figure{margin:0}h1{font-size:2rem;letter-spacing:-.05em}h2{font-size:1.35rem;line-height:1.25;letter-spacing:-.025em}h3{margin-top:16px;font-size:1.08rem}
p,.sources,.links,details{margin-top:13px}section{border:1px solid #d6e5ea;background:white;padding:23px;border-radius:17px;margin-bottom:16px}small{display:block}small,figcaption,footer{color:#486270;font-size:.885rem}small{margin-top:5px}
.lead{border-top:4px solid #087c78}.lead h2{margin-top:15px;font-size:1.65rem}.tag{border-radius:8px;color:#854108;background:#fff0d9;font-weight:700;font-size:.88rem;padding:4px 10px}.top small{margin:0}
.metrics,.sources{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.metrics{margin:18px 0 10px;color:#81400a}.metrics>div,.sources>div{border-radius:11px;background:#fff6e8;padding:14px}.metrics>div:first-child,.sources>div{background:#edf7f6;color:#075e5a}.metrics b,.sources b{display:block;font-size:1.7rem;letter-spacing:-.035em}.metrics span{font-weight:650}.sources b{font-size:1.16rem;margin-top:6px}
figure{max-width:570px;margin:12px auto}svg{display:block;width:100%;font:12px system-ui;fill:#3e5565}figcaption{justify-content:center;gap:8px 20px;font-size:.85rem}figcaption span:before{content:"";display:inline-block;width:17px;height:3px;background:#00746e;vertical-align:middle;margin-right:6px}figcaption span+span:before{background:#b15313;width:9px;height:9px;border-radius:50%}
.safety,.notice{font-size:.94rem;padding:11px 14px;background:#f2f6fa;border-radius:9px}.notice{background:#fff3dc;color:#73400a}
.line,details{padding:11px 0 5px;border-top:1px solid #dbe6ea;margin-top:13px}.line{flex-wrap:nowrap;align-items:baseline}.line strong{text-align:right;flex-shrink:0;max-width:46%}summary{cursor:pointer;color:#006963;font-weight:650}footer{margin:12px 0 24px}
@media(max-width:620px){body{padding:12px;font-size:15px}section{padding:15px}.lead h2{font-size:1.35rem}.sources{grid-template-columns:1fr;gap:7px}.sources>div{padding:11px}.sources b{display:inline;margin-left:10px}.metrics{gap:4px}.metrics>div{padding:9px 5px;text-align:center}.metrics span,.metrics small{font-size:.8rem}.metrics b{font-size:clamp(.94rem,4.6vw,1.3rem);white-space:nowrap}nav{gap:9px 16px}header{padding:10px 0}h1{font-size:1.75rem}.links{gap:8px 13px}small{font-size:.84rem}}
@media(max-width:359px){body{padding:8px}section{padding:10px}.metrics>div{padding:8px 2px}.metrics b{font-size:4.4vw}.metrics span{font-size:.74rem}.sources b{display:block;margin-left:0}}
`;

export async function analysisPage(db,now=Date.now()){
 const [projection,local,soil,selected]=await Promise.allSettled([
  collectOutlook(db,now),homeReport(db,now),soilStatus(db,now),lastEvent(db,now)
 ]);
 const o=projection.value??{series:[],steps:[],reason:'Pegelarchiv vorübergehend nicht erreichbar.'};
 let stats=null;
 try{stats=await verifyOutlook(db,now);}catch{/* first run without an outlook archive */}
 const html=`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="refresh" content="300"><title>Analyse! · Argens</title><style>${css}</style></head>
  <body><nav><a href="/">← Admin</a><a href="/local-rain">Regen</a><a href="/rain-events">Ereignisse</a><a href="/analyse">Aktualisieren</a></nav>
  <main><header><h1>Analyse!</h1><small>${date(now)} · Ortszeit</small></header>
   ${outlook(o,now)}${conditions(o,local.value,soil.value,now)}${episode(selected.value,now)}${checks(stats,o)}
  </main><footer>Aktualisierung alle fünf Minuten · Die Testprognose löst keine Warnungen aus.</footer></body></html>`;
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
}
