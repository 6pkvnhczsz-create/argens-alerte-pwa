const H=3600000, finite=Number.isFinite;
const options={timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'};
const time=new Intl.DateTimeFormat('de-DE',{...options,day:'2-digit',month:'2-digit',year:'numeric'});
const short=new Intl.DateTimeFormat('de-DE',options);
const decimals=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
const metres=new Intl.NumberFormat('de-DE',{minimumFractionDigits:3,maximumFractionDigits:3});
const esc=s=>String(s).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const stamp=t=>finite(t)?time.format(t):'–';
const clock=t=>finite(t)?short.format(t):'–';
const num=(n,u='')=>finite(n)?decimals.format(n)+u:'–';
const level=n=>finite(n)?metres.format(n/1000)+' m':'–';
const plus=n=>finite(n)?(n>0?'+':'')+num(n,' cm'):'–';
const duration=h=>finite(h)?(Math.floor(Math.round(h*60)/60)+' h'+(Math.round(h*60)%60?' '+Math.round(h*60)%60+' min':'')):'–';
const windowLabel=t=>finite(t)?clock(t)+'–'+clock(t+H)+' Uhr':'–';
const interval=e=>stamp(e.start)+' bis '+stamp(e.to);
const title=e=>e.number==='02'?'Nacht 19./20.12.2026':'18.12.2026';
const rainLabel=r=>!finite(r?.mm)?'–':num(r.mm,' mm')+(r.partial?'<small>'+(r.timing?'Aufteilung offen':'unvollständig')+'</small>':'');
const beforeHours=[24,48,72,168];
const priorLabel=h=>h===168?'7 Tage vorher':h+' Stunden vorher';
const output=(p)=>[finite(p.pct)?num(p.pct,' %'):'',finite(p.raw)?'Rohwert '+p.raw:''].filter(Boolean).join(' · ');
const soilValue=e=>e.soil?.length?e.soil.map(p=>'Sonde '+Number(p.sensor)+' · '+output(p)+'<small>'+stamp(p.at)+'</small>').join('<br>'):e.ref?'Noch nicht gemessen':'Kein zeitnaher Wert';
const row=(label,cells)=>'<tr><th scope="row">'+label+'</th>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';

function regionalRange(e){
 const all=e.region||[], totals=all.filter(r=>r.n>0&&r.n===r.expected&&finite(r.mm)).map(r=>r.mm);
 const low=Math.min(...totals),high=Math.max(...totals);
 return (low===high?num(low,' mm'):totals.length?num(low)+'–'+num(high,' mm'):'–')+
  '<small>'+totals.length+' von '+all.length+' Stationen vollständig</small>';
}
function compare(refs){
 if(refs.length!==2)return '';
 const group=label=>'<tr class="group"><th colspan="3">'+label+'</th></tr>';
 const pair=(label,fn)=>row(label,refs.map(e=>fn(e,e.original)));
 return `<section class="summary"><h2>Beide Referenzfälle im Vergleich</h2>
 <p>Die ersten Aufzeichnungen bleiben erhalten. Darunter stehen die aktuellen Auswertungen aus dem Messarchiv.</p>
 <div class="scroll"><table class="comparison"><thead><tr><th scope="col">Ortszeit Paris</th>${refs.map(e=>`<th scope="col"><a href="#ref-${e.number}">Referenz ${e.number}</a><small>${title(e)}</small></th>`).join('')}</tr></thead>
 <tbody>${group('Erste Aufzeichnung')}
 ${pair('Zeitraum',e=>e.number==='01'?'00:00–21:24 Uhr':'21:00–09:00 Uhr')}
 ${pair('Erfasster Regen',(_,s)=>num(s.rain,' mm')+'<small>unvollständig</small>')}
 ${pair('Stärkste sichtbare Stunde',(_,s)=>num(s.hour,' mm')+'<small>'+windowLabel(s.hourAt)+(s.approx?'':' · lückenhaft')+'</small>')}
 ${pair('Ausgangspegel',(_,s)=>s.approx?'ca. '+num(s.base,' m'):level(s.base*1000))}
 ${pair('Höchster erfasster Pegel',(_,s)=>(s.approx?'ca. '+num(s.peak,' m'):level(s.peak*1000))+'<small>'+clock(s.peakAt)+' Uhr</small>')}
 ${pair('Anstieg',(_,s)=>(s.approx?'ca. ':'')+plus(s.delta))}
 ${pair('Ab Ende der stärksten sichtbaren Stunde',(_,s)=>(s.approx?'ca. ':'')+duration(s.lag)+'<small>bis zum höchsten Messwert</small>')}
 ${group('Aus dem Messarchiv')}
 ${pair('Zeitfenster',e=>e.number==='01'?'Kalendertag · 24 h':'Nacht · 12 h')}
 ${pair('Regen im Zeitfenster',e=>rainLabel(e.rain))}
 ${pair('Stärkste volle Stunde',e=>num(e.maxHour,' mm')+'<small>'+windowLabel(e.hourAt)+'</small>')}
 ${pair('Anstieg',e=>plus(e.delta)+(e.gap?'<small>Pegelreihe lückenhaft</small>':''))}
 ${pair('Spanne an den Stationen im Einzugsgebiet',e=>regionalRange(e))}
 ${pair('Bodenfeuchte zu Beginn',e=>soilValue(e))}
 ${group('Regen vor Beginn des Zeitfensters')}
 ${beforeHours.map(h=>pair(priorLabel(h),e=>rainLabel(e.before?.[h]??(h===168?e.prior:null)))).join('')}
 </tbody></table></div>
 <p class="note">Die Zeitfenster sind unterschiedlich lang. Die Regenmengen überlappen sich in den Rückblicken. Ein zeitlicher Abstand belegt keine Ursache und liefert keine feste Vorwarnzeit.</p></section>`;
}
function chart(e){
 const original=e.original?.hours||[];
 const trace=e.trace||[], bars=e.bars||[];
 if(!trace.length&&!bars.length&&!original.length)return '';
 const a=e.start,b=Math.max(e.stop,a+1);
 const x=t=>Math.max(58,Math.min(674,58+(t-a)*616/(b-a)));
 const high=Math.max(1,...bars.map(v=>v[1]),...original.map(v=>v[1]));
 let lo=Infinity,hi=-Infinity;
 for(const [,h] of trace){lo=Math.min(lo,h);hi=Math.max(hi,h);}
 if(!trace.length){lo=0;hi=1;}
 if(hi-lo<100){lo-=50;hi+=50;}
 const y=h=>198-(h-lo)*82/(hi-lo);
 const ticks=Array.from({length:5},(_,i)=>a+(b-a)*i/4);
 const grid=ticks.map((t,i)=>`<path d="M${x(t)} 14V203" stroke="#dce8ed"/><text x="${x(t)}" y="221" text-anchor="${i===4?'end':i===0?'start':'middle'}">${clock(t)}</text>`).join('');
 const full=new Set(bars.map(r=>r[0]));
 const data=[...bars,...original.filter(([t])=>!full.has(t)).map(([t,r])=>[t,r,true])];
 const columns=data.filter(([t,r])=>r>0&&t<b&&t+H>a).map(([t,r,s])=>`<rect fill="${s?'#b66b11':'#1869af'}" x="${x(t)+1}" y="${89-70*r/high}" height="${70*r/high}" width="${Math.max(1,x(t+H)-x(t)-2)}"><title>${stamp(t)} · ${num(r,' mm')}${s?' · Screenshot':''}</title></rect>`).join('');
 const line=trace.map(([t,h],i)=>((!i||t-trace[i-1][0]>15*60000)?'M':'L')+x(t).toFixed(2)+' '+y(h).toFixed(2)).join(' ');
 const markers=trace.filter(([t],i)=>i===0||i===trace.length-1||t===e.peakAt||t-trace[i-1][0]>900000||trace[i+1][0]-t>900000).map(([t,h])=>`<circle cx="${x(t)}" cy="${y(h)}" r="3.5" fill="#007462"><title>${stamp(t)} · ${level(h)}</title></circle>`).join('');
 return `<figure><div class="scroll"><svg viewBox="0 0 690 232" role="img" aria-label="Stundenregen und Pegel. Lücken im Pegelverlauf bleiben offen.">
 ${grid}<path d="M58 89H674 M58 198H674" stroke="#adc4cd" fill="none"/>
 <text x="0" y="24">${num(high)}</text><text x="0" y="87">0 mm</text>${columns}
 ${trace.length?`<text x="0" y="121">${num(hi/1000)}</text><text x="0" y="197">${num(lo/1000,' m')}</text><path d="${line}" fill="none" stroke="#007462" stroke-width="2.6"/>${markers}`:''}
 </svg></div><figcaption><span class="blue">Stundenregen</span> ${original.length?'<span class="amber">Stunden aus dem Screenshot ohne vollen Archivwert</span>':''} <span class="green">Pegel</span> · Größere Messlücken bleiben offen.</figcaption></figure>`;
}
function regional(e){
 const stations=e.region||[],count=stations.filter(r=>r.n>0).length;
 return `<details><summary>Regen im Einzugsgebiet · ${count} von ${stations.length} Stationen</summary>
 <p>Météo-France · Gemeldete Stundenwerte im Zeitfenster. Jede Station steht für ihren Standort. Die Spanne berücksichtigt nur Stationen mit vollständiger Stundenreihe. Sie beschreibt die Unterschiede zwischen den Standorten im Einzugsgebiet.</p>
 <div class="scroll"><table><thead><tr><th>Messstation</th><th>Niederschlag</th><th>Stunden</th></tr></thead><tbody>
 ${stations.map(s=>row(esc(s.name),[num(s.mm,' mm'),Number(s.n)+(finite(s.expected)?' / '+s.expected:'')+(s.partial&&s.n?' · lückenhaft':'')])).join('')}
 </tbody></table></div></details>`;
}
function evidence(e){
 const s=e.original;
 if(!s)return '';
 if(!s.levels)return '<p class="note">Erste Aufzeichnung am 18.12. um 21:24 Uhr · 45,7 mm mit Lücken. Aus der damaligen Grafik abgelesene Pegel von etwa 1,23 m zu Beginn und 1,88 m gegen 16 Uhr.</p>';
 return `<p class="note"><strong>19,2 mm in der Nacht</strong> ergeben sich aus den sichtbaren Stundenwerten von 21 bis 9 Uhr. Die beiden Tageszeilen ergeben 24,5 mm. Die Differenz von 5,3 mm lässt sich aus dem Ausschnitt nicht sicher auf einzelne Stunden verteilen. Um Mitternacht sind zwei Stunden lückenhaft.</p>
 <details><summary>Ursprüngliche Stundenwerte und acht Pegelstände</summary>
 <p>Screenshot vom 20.12. um 09:11 Uhr · Samstag 23 mm, Sonntag bis dahin 1,5 mm. Die laufende Stunde ab 9 Uhr war mit 0 mm angegeben.</p>
 <div class="two"><table><thead><tr><th>Uhrzeit</th><th>Regen</th></tr></thead><tbody>${s.hours.map(([t,v,gap])=>row(windowLabel(t),[num(v,' mm')+(gap?' *':'')])).join('')}</tbody></table>
 <div><table><thead><tr><th>Zeitpunkt</th><th>Pegel</th></tr></thead><tbody>${s.levels.map(([t,v])=>row(stamp(t),[level(v)])).join('')}</tbody></table>
 <p>Hub’Eau · Y531201001. Der erste Wert um 20 Uhr dient zur Einordnung vor Beginn. Von 21 Uhr bis 8 Uhr stieg der Pegel um 55,6 cm. Der tatsächliche Höchststand kann zwischen den Messungen gelegen haben.</p></div></div>
 <small>* Stunde mit Datenlücke im Screenshot.</small></details>`;
}

function sensorPanel(status){
 const {sync,recent=[],now}=status||{};
 const state=!sync?'Warte auf den ersten Abgleich':sync.status==='error'?'Zugriff auf Smart Garden fehlgeschlagen':
  now-sync.checked_at>900000?'Abgleich überfällig':sync.status==='catching_up'?'Messungen werden nachgeladen':
  !recent.length?'Noch kein Bodenfeuchtesensor erkannt':'Empfang geprüft';
 return `<section id="boden"><h2>Bodenfeuchte am Haus</h2><p><strong>${state}</strong>${sync?' · '+stamp(sync.checked_at):''}</p>
 ${recent.map(r=>`<p>Sonde ${Number(r.sensor)} · <b>${r.offline?'Nicht erreichbar':output(r)||'Erkannt, noch kein lesbarer Messwert'}</b> · ${stamp(r.checked_at)}${now-r.checked_at>H?' · älter als eine Stunde':''}</p>`).join('')}
 <p>Smart Garden prüft die Meldungen des verbundenen Homematic-IP-Systems. Der Abgleich läuft alle fünf Minuten. Für jede Regenphase zählt je Sonde der letzte Wert innerhalb der Stunde vor Beginn. Rohwerte werden ohne Kalibrierung nicht in Prozent umgerechnet.</p>
 <a href="/rain-events#boden">Status aktualisieren</a></section>`;
}
function eventCard(e,refs,catalogue){
 const status=e.complete?'Ausgewertet':e.gap||e.rain.partial?'Vorläufig · Messreihe lückenhaft':'In Beobachtung';
 const metrics=[
 ['Regen am Haus',rainLabel(e.rain)],['Stärkste volle Stunde',num(e.maxHour,' mm'),windowLabel(e.hourAt)],
 ['Ausgangspegel',level(e.base),stamp(e.baseAt)],['Höchster erfasster Pegel',level(e.peak),stamp(e.peakAt)],
 ['Pegelanstieg',plus(e.delta)],['Maximaler Anstieg pro Stunde',num(e.speed,' cm/h')],
 ['Erster Messwert ab +5 cm',stamp(e.riseAt),finite(e.riseAt)?duration((e.riseAt-e.start)/H)+' nach Beginn':''],
 ['Ab Ende der stärksten vollen Stunde',duration(e.peakLag),'bis zum höchsten Messwert'],
 ['Letzte kräftige Stunde vor dem Maximum',finite(e.mainEnd)?windowLabel(e.mainEnd-H):'–',finite(e.lag)?duration(e.lag)+' bis zum höchsten Messwert':''],
 ['Bodenfeuchte zu Beginn',soilValue(e)],
 ...beforeHours.map(h=>['Regen '+priorLabel(h),rainLabel(e.before?.[h]??(h===168?e.prior:null))])
 ];
 const nearest=e.complete&&!e.ref?catalogue.filter(p=>!p.ref&&p.complete&&p.stop<=e.start).sort((a,b)=>Math.abs(a.rain.mm-e.rain.mm)-Math.abs(b.rain.mm-e.rain.mm))[0]:null;
 const similar=nearest?`<p>Frühere Phase mit der ähnlichsten Regenmenge · ${stamp(nearest.start)} · ${rainLabel(nearest.rain)} · Ausgangspegel ${level(nearest.base)} · Anstieg ${plus(nearest.delta)}</p>`:'';
 const compare=e.complete&&!e.ref?refs.filter(r=>r.complete&&e.start>=r.stop).map(r=>`<p>Abweichung zu Referenz ${r.number} · Regen ${num(e.rain.mm-r.rain.mm,' mm')} · Anstieg ${plus(e.delta-r.delta)} · unterschiedliche Zeitfenster</p>`).join(''):'';
 const tag=e.ref?'section':'details';
 return `<${tag}${e.ref?' id="ref-'+e.number+'"':''}>
 ${e.ref?`<h2>Referenz ${e.number} · ${title(e)}</h2><p>${interval(e)}</p>`:`<summary>${interval(e)} · ${rainLabel(e.rain)} · ${plus(e.delta)}</summary>`}
 <p class="status">${status} · Pegelbeobachtung bis ${stamp(e.stop)}</p>
 ${evidence(e)}${chart(e)}
 ${e.ref?'<h3>Auswertung aus dem Messarchiv</h3>':''}
 <dl>${metrics.map(([k,v,s])=>`<div><dt>${k}</dt><dd>${v}</dd>${s?'<small>'+s+'</small>':''}</div>`).join('')}</dl>
 ${regional(e)}${similar}${compare}</${tag}>`;
}
export function renderEvents(events,offline,soil){
 const refs=events.filter(e=>e.ref).sort((a,b)=>a.start-b.start);
 const episodes=events.filter(e=>!e.ref);
 return new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Regen und Pegel · Roquebrune</title>
 <style>
 *{box-sizing:border-box}body{font:16px/1.5 system-ui;color:#153547;background:#f4f8fa;margin:auto;max-width:1060px;padding:22px;font-variant-numeric:tabular-nums}
 a,summary{color:#006877;font-weight:650}summary{cursor:pointer}section,details{border:1px solid #d4e4e9;background:white;border-radius:15px;padding:20px;margin:16px 0;scroll-margin-top:12px}
 section details,details details{border-radius:8px;padding:12px;margin:12px 0 0}
 h1,h2,h3{line-height:1.2;margin:.4em 0}h1{font-size:clamp(1.7rem,5vw,2.4rem)}h2{font-size:1.32rem}h3{font-size:1.12rem}
 dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(204px,100%),1fr));gap:10px}dl div{background:#eff6f8;padding:12px;border-radius:9px}
 .note{background:#edf6f6;border-left:4px solid #087f82;padding:12px 15px}
 dd{font-weight:680;font-size:1.15rem;margin:5px 0 0}small,dt,figcaption,.status{font-size:.9rem;color:#48616e}small{display:block;font-weight:400}
 .scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:10px;border-bottom:1px solid #d7e4ea;vertical-align:top}
 th{font-weight:540}td{font-weight:650}thead th{background:#e8f4f5;font-weight:700}thead th,td{width:auto}.comparison th:first-child{width:40%}.comparison td{width:30%}
 .group th{font-size:.92rem;font-weight:700;color:#126463;background:#f0f7f6;padding-top:14px}
 .two{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}
 figure{margin:18px 0}svg{width:100%;min-width:510px;display:block;font-size:13px;fill:#3a5666}
 .blue{color:#1869af}.green{color:#007462}.amber{color:#8e5307}figcaption span{font-weight:650;margin-right:10px}nav{display:flex;gap:18px;flex-wrap:wrap}
 @media(max-width:670px){body{padding:10px}section,details{padding:12px}.two{display:block}th,td{padding:8px 4px;overflow-wrap:anywhere}table,table small{font-size:.89rem}.comparison th:first-child{width:36%}.comparison td{width:32%}dl{grid-template-columns:repeat(2,minmax(0,1fr))}dl div{overflow-wrap:anywhere;padding:10px}dd{font-size:1rem}dt{font-size:.88rem}}
 </style></head><body>
 <nav><a href="/local-rain">← Lokaler Niederschlag</a><a href="#boden">Bodenfeuchte</a><a href="#phasen">Regenphasen</a></nav>
 <h1>Regen und Pegel in Roquebrune</h1>
 <p>Homematic am Haus · Argens, Station Y531201001 · Ortszeit Paris. Die Auswertung dient der Rückschau. Amtliche Warnungen bei <a href="https://www.vigicrues.gouv.fr/">Vigicrues</a>.</p>
 ${offline?'<p class="note">Das Archiv konnte nicht aktualisiert werden. Gespeicherte Messwerte und ursprüngliche Referenzen bleiben sichtbar.</p>':''}
 ${compare(refs)}${sensorPanel(soil)}${refs.map(r=>eventCard(r,refs,events)).join('')}
 <h2 id="phasen">Automatisch erkannte Regenphasen</h2>
 <p>Eine neue Phase beginnt nach mindestens sechs Stunden ohne registrierten Zuwachs. Messlücken können Phasen trennen. Die Pegelbeobachtung endet zwölf Stunden nach dem Regen oder mit der nächsten Phase. Die beiden festen Referenzfenster bleiben separat.</p>
 <p>Eine kräftige Stunde umfasst mindestens 2 mm in einer vollständig erfassten Stunde. Der Anstieg pro Stunde stammt aus Messpaaren im Abstand von 55 bis 65 Minuten. Ein Strich steht für einen fehlenden oder nicht bestimmbaren Wert.</p>
 ${episodes.map(e=>eventCard(e,refs,events)).join('')||'<p>Noch keine Regenphase im Archiv.</p>'}
 </body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}});
}
