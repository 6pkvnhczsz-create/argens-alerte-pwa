import {regionalArchive as historyData} from '../../rain-regional-data.mjs';
import {regionalCases} from '../../rain-regional-history.mjs';
import {RAIN_STATIONS} from '../../rain-stations.mjs';
import {matchLimits} from '../../rain-event-comparison.mjs';
import {comparisonIndex,criteria,reasonsFor,distinctEpisodes,riverTiming} from '../../rain-event-analysis.mjs';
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
function duration(h){
 if(!finite(h))return '–';
 const n=Math.round(h*60),hours=Math.floor(n/60),minutes=n%60;
 return hours?hours+' h'+(minutes?' '+minutes+' min':''):minutes+' min';
}
const windowLabel=t=>finite(t)?clock(t)+'–'+clock(t+H)+' Uhr':'–';
const day=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric'});
const interval=e=>day.format(e.start)===day.format(e.to)?day.format(e.start)+' · '+clock(e.start)+'–'+clock(e.to)+' Uhr':stamp(e.start)+' bis '+stamp(e.to)+' Uhr';
const title=e=>e.number==='02'?'Nacht 19./20.12.2026':'18.12.2026';
const rainLabel=r=>!finite(r?.mm)?'–':num(r.mm,' mm')+(r.partial?'<small>'+(r.timing?'Aufteilung offen':'unvollständig')+'</small>':'');
const beforeHours=[24,48,72,168];
const priorLabel=h=>h===168?'7 Tage vorher':h+' Stunden vorher';
const output=(p)=>[finite(p.pct)?num(p.pct,' %'):'',finite(p.raw)?'Rohwert '+p.raw:''].filter(Boolean).join(' · ');
const soilValue=e=>e.soil?.length?e.soil.map(p=>'Sonde '+Number(p.sensor)+' · '+output(p)+'<small>'+stamp(p.at)+'</small>').join('<br>'):e.ref?'Noch nicht gemessen':'Kein zeitnaher Wert';
const row=(label,cells)=>'<tr><th scope="row">'+label+'</th>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';

function delayText(t,kind){
 if(!t)return 'Zeitpunkt offen';
 const point=t[kind];
 if(!point){
  if(kind==='rise'&&!finite(t.base))return 'Startwert fehlt';
  if(!t.measured)return 'Zu wenige Werte';
  if(kind==='peak'&&t.flat)return 'Kein Anstieg';
  return t.pending?'Noch nicht gemessen':'Nicht gemessen';
 }
 const ms=point.delayMs;
 if(!ms)return 'Zum Ende';
 const value=(t.approx?'ca. ':'')+(Math.abs(ms)<60000?'&lt; 1 min':duration(Math.abs(ms)/H));
 return value+(ms<0?' vor Ende':' danach');
}
function timingPanel(e,original=false,anchor=false){
 const t=riverTiming(e,original);
 if(!t)return '<p class="status">Die Verzögerung ist offen. Der stärkste Regen lässt sich zeitlich nicht sicher zuordnen.</p>';
 const {start,end,mm}=t.period;
 const label=t.source==='snapshot'?'Stärkste sichtbare Stunde':t.source==='hour'?'Stärkste volle Stunde':'Stärkster gemessener Regen';
 const when=at=>(day.format(at)!==day.format(start)?day.format(at).slice(0,6)+' ':'')+clock(at)+' Uhr';
 const item=(kind,name)=>`<li><span>${name}${t[kind]?'<small>'+when(t[kind].at)+'</small>':''}</span><b>${delayText(t,kind)}</b></li>`;
 const prior=t.preceding;
 const note=prior?`<small class="timing-note">Zwischen ${clock(prior.at)} Uhr (${plus(prior.change)}) und ${clock(t.rise.at)} Uhr (${plus(t.change)}) fehlen Messungen. Wann genau der Pegel um ${criteria.rise} cm gestiegen war, bleibt offen.</small>`:'';
 const id=anchor?' id="zeiten-'+e.number+'"':'';
 return `<div class="timing"${id}>
 <h3>Wann stieg der Argens?</h3>
 <p>${label} · ${num(mm,' mm')}<br>${clock(start)}–${clock(end)} Uhr · ab ${clock(end)} Uhr gerechnet</p>
 <ul>${item('rise','Erstmals mind. <span class="unit">+'+criteria.rise+' cm</span>')}
 ${item('peak',t.pending?'Bisher höchster Messwert':'Höchster Messwert')}</ul>
 ${t.riseToPeakMs>=60000?'<small class="elapsed">Vom ersten Messwert ab +'+criteria.rise+' cm bis zum '+(t.pending?'bisherigen ':'')+'Höchstwert vergingen '+duration(t.riseToPeakMs/H)+'.</small>':''}
 ${note}</div>`;
}
function compareTime(e,original,kind){
 const t=riverTiming(e,original);
 if(!t)return '–';
 const point=t[kind];
 return delayText(t,kind)+(point?'<small>'+clock(point.at)+' Uhr'+(t.preceding&&kind==='rise'?' · Messlücke davor':'')+'</small>':'');
}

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
 return `<details class="summary"><summary>Beide Referenzfälle vergleichen</summary>
 <p>Die ersten Aufzeichnungen bleiben erhalten. Darunter stehen die aktuellen Auswertungen aus dem Messarchiv.</p>
 <div class="scroll"><table class="comparison"><thead><tr><th scope="col">Ortszeit Paris</th>${refs.map(e=>`<th scope="col"><a href="#ref-${e.number}">Referenz ${e.number}</a><small>${title(e)}</small></th>`).join('')}</tr></thead>
 <tbody>${group('Erste Aufzeichnung')}
 ${pair('Zeitraum',e=>e.number==='01'?'00:00–21:24 Uhr':'21:00–09:00 Uhr')}
 ${pair('Erfasster Regen',(_,s)=>num(s.rain,' mm')+'<small>unvollständig</small>')}
 ${pair('Stärkste sichtbare Stunde',(_,s)=>num(s.hour,' mm')+'<small>'+windowLabel(s.hourAt)+(s.approx?'':' · lückenhaft')+'</small>')}
 ${pair('Ausgangspegel',(_,s)=>s.approx?'ca. '+num(s.base,' m'):level(s.base*1000))}
 ${pair('Höchster erfasster Pegel',(_,s)=>(s.approx?'ca. '+num(s.peak,' m'):level(s.peak*1000))+'<small>'+clock(s.peakAt)+' Uhr</small>')}
 ${pair('Anstieg',(_,s)=>(s.approx?'ca. ':'')+plus(s.delta))}
 ${group('Ab Ende der stärksten sichtbaren Stunde')}
 ${pair('Erster Messwert ab +'+criteria.rise+' cm',e=>compareTime(e,true,'rise'))}
 ${pair('Höchster Messwert',e=>compareTime(e,true,'peak'))}
 ${group('Aus dem Messarchiv')}
 ${pair('Zeitfenster',e=>e.number==='01'?'Kalendertag · 24 h':'Nacht · 12 h')}
 ${pair('Regen im Zeitfenster',e=>rainLabel(e.rain))}
 ${pair('Stärkste volle Stunde',e=>num(e.maxHour,' mm')+'<small>'+windowLabel(e.hourAt)+'</small>')}
 ${pair('Anstieg',e=>plus(e.delta)+(e.gap?'<small>Pegelreihe lückenhaft</small>':''))}
 ${pair('Ab Stundenende bis +'+criteria.rise+' cm',e=>compareTime(e,false,'rise'))}
 ${pair('Ab Stundenende bis zum Höchstwert',e=>compareTime(e,false,'peak'))}
 ${pair('Spanne an den Stationen im Einzugsgebiet',e=>regionalRange(e))}
 ${pair('Bodenfeuchte zu Beginn',e=>soilValue(e))}
 ${group('Regen vor Beginn des Zeitfensters')}
 ${beforeHours.map(h=>pair(priorLabel(h),e=>rainLabel(e.before?.[h]??(h===168?e.prior:null)))).join('')}
 </tbody></table></div>
 <p class="note">Die Zeitfenster sind unterschiedlich lang. Die Regenmengen überlappen sich in den Rückblicken. Ein zeitlicher Abstand belegt keine Ursache und liefert keine feste Vorwarnzeit.</p></details>`;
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
 const tick=t=>b-a>=24*H?day.format(t).slice(0,6)+' '+clock(t):clock(t);
 const grid=ticks.map((t,i)=>`<path d="M${x(t)} 14V203" stroke="#dce8ed"/><text x="${x(t)}" y="221" text-anchor="${i===4?'end':i===0?'start':'middle'}">${tick(t)}</text>`).join('');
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
 return `<details id="boden"><summary>Bodenfeuchte am Haus<small>${state}${sync?' · '+stamp(sync.checked_at):''}</small></summary>
 ${recent.map(r=>`<p>Sonde ${Number(r.sensor)} · <b>${r.offline?'Nicht erreichbar':output(r)||'Erkannt, noch kein lesbarer Messwert'}</b> · ${stamp(r.checked_at)}${now-r.checked_at>H?' · älter als eine Stunde':''}</p>`).join('')}
 <p>Smart Garden prüft die Meldungen des verbundenen Homematic-IP-Systems. Der Abgleich läuft alle fünf Minuten. Für jede Regenphase zählt je Sonde der letzte Wert innerhalb der Stunde vor Beginn. Rohwerte werden ohne Kalibrierung nicht in Prozent umgerechnet.</p>
 <a href="/rain-events?stand=${Number(now)||0}#boden">Status aktualisieren</a></details>`;
}
function detailsFor(e){
 const metrics=[
 ['Regen am Haus',rainLabel(e.rain)],
 ...(e.burst?[['Höchste Summe in bis zu 60 Minuten',num(e.burst.mm,' mm'),stamp(e.burst.start)+' bis '+clock(e.burst.end)+' Uhr']]:[]),
 ['Stärkste vollständig erfasste Uhrstunde',num(e.maxHour,' mm'),windowLabel(e.hourAt)],
 ['Ausgangspegel',level(e.base),stamp(e.baseAt)],['Höchster erfasster Pegel',level(e.peak),stamp(e.peakAt)],
 ['Pegelanstieg',plus(e.delta)],['Maximaler Anstieg pro Stunde',num(e.speed,' cm/h')],
 ['Erster Messwert ab +'+criteria.rise+' cm',stamp(e.riseAt),finite(e.riseAt)?duration((e.riseAt-e.start)/H)+' ab Beginn der gesamten Regenphase':''],
 ['Ab Ende der stärksten vollen Stunde',duration(e.peakLag),'bis zum höchsten Messwert'],
 ['Letzte kräftige Stunde vor dem Maximum',finite(e.mainEnd)?windowLabel(e.mainEnd-H):'–',finite(e.lag)?duration(e.lag)+' bis zum höchsten Messwert':''],
 ['Bodenfeuchte zu Beginn',soilValue(e)],
 ...beforeHours.map(h=>['Regen '+priorLabel(h),rainLabel(e.before?.[h]??(h===168?e.prior:null))])
 ];
 return `${evidence(e)}${chart(e)}
 <details><summary>Alle Messwerte und Regen vor Beginn</summary>
 ${e.ref?'<h3>Aus dem Messarchiv</h3>'+timingPanel(e):''}
 <dl>${metrics.map(([k,v,s])=>`<div><dt>${k}</dt><dd>${v}</dd>${s?'<small>'+s+'</small>':''}</div>`).join('')}</dl>
 </details>${regional(e)}`;
}

function status(e,now,offline){
 if(offline)return 'Gespeicherter Stand';
 if(e.until>now)return 'Pegelbeobachtung bis '+stamp(e.until)+' Uhr';
 return e.complete?'Abgeschlossen':'Beobachtung beendet · Daten unvollständig';
}
function quality(e){
 const missing=[];
 if(!finite(e.rain?.mm))missing.push('Regenmenge fehlt');
 else if(e.rain.partial)missing.push('Regenreihe lückenhaft');
 if(e.rainStale)missing.push('Letzter Regenzählerstand älter als 15 Minuten');
 if(e.uncertainTime)missing.push('Zeitliche Verteilung des Regens unklar');
 if(!finite(e.peak))missing.push('Pegeldaten fehlen');
 else if(!finite(e.base))missing.push('Ausgangspegel fehlt');
 else if(e.trace?.length===1)missing.push('Erst ein Pegelwert');
 else if(e.gap)missing.push('Pegelreihe lückenhaft');
 if(missing.length===0&&!e.complete&&e.until<=e.stop)missing.push('Messungen nach dem Regen unvollständig');
 return missing.length?'<p class="caution">'+missing.join(' · ')+'</p>':'';
}
function keyValues(rain,delta,peak,peakAt,approx=false){
 const prefix=approx?'ca. ':'';
 return `<dl class="key">
 <div><dt>Regen am Haus</dt><dd>${num(rain,' mm')}</dd></div>
 <div><dt>Pegelanstieg</dt><dd>${prefix}${plus(delta)}</dd></div>
 <div><dt>Höchster Pegel</dt><dd>${prefix}${level(peak)}</dd>${finite(peakAt)?'<small>'+stamp(peakAt)+' Uhr</small>':''}</div>
 </dl>`;
}
function explanation(e){
 const sentence=[];
 if(!finite(e.base)||!finite(e.peak))sentence.push('Der Pegelanstieg lässt sich mit den vorhandenen Messungen noch nicht bestimmen.');
 else if(e.delta>0){
  sentence.push('Der Argens stieg von '+level(e.base)+' auf '+level(e.peak)+'.');
 }else if(e.trace?.length>1)sentence.push('Kein Messwert lag über dem Ausgangspegel von '+level(e.base)+'.');
 else sentence.push('Für den Verlauf fehlt noch ein zweiter Pegelwert.');
 return sentence.join(' ');
}
function headline(e){
 const why=reasonsFor(e);
 return why.includes('hour')?'Viel Regen in kurzer Zeit':why.includes('total')?'Große Regenmenge':why.includes('rise')?'Deutlicher Pegelanstieg':'Weitere Regenphase';
}
function offset(ms){
 if(!finite(ms))return '–';
 if(ms===0)return 'Zum Ende';
 return (Math.abs(ms)<60000?'&lt; 1 min':duration(Math.abs(ms)/H))+(ms<0?' vorher':'');
}
function referenceInsight(c,e){
 const comparable=c.fixed.filter(f=>finite(f.hourDifference));
 if(!c.fixed.length)return 'Für diesen Zeitpunkt gibt es noch keinen früheren festen Referenzfall.';
 if(!comparable.length)return 'Für den direkten Vergleich fehlt noch eine vollständig gemessene Regenstunde.';
 const parts=comparable.map(r=>{
  const diff=r.hourDifference;
  return (diff?num(Math.abs(diff),' mm')+(diff>0?' mehr als':' weniger als'):'genauso viel wie')+' bei Referenz '+esc(r.number);
 });
 const interval=finite(e.hourAt)?' ('+windowLabel(e.hourAt)+')':'';
 const split=e.burst?.mm>c.current.hour?
  'Die '+num(e.burst.mm,' mm')+' wurden von '+clock(e.burst.start)+' bis '+clock(e.burst.end)+' Uhr gemessen. '+
  (Math.floor(e.burst.start/H)!==Math.floor((e.burst.end-1)/H)?'Dieser Zeitraum überschreitet eine Stundengrenze. ':'Für diese Uhrstunde fehlen vollständige Messwerte. '):
  '';
 return split+'Hier zählen nur vollständige Uhrstunden, zum Beispiel von 22 bis 23 Uhr. Der höchste Wert'+interval+' lag bei '+num(c.current.hour,' mm')+'. Das ist '+parts.join(' und ')+'.';
}
const stage=minutes=>minutes===60?'der ersten Stunde':'den ersten '+duration(minutes/60);
function fixedTable(c){
 if(!c.fixed.length)return '';
 const columns=[c.current,...c.fixed];
 const metric=(label,fn)=>row(label,columns.map(fn));
 const approx=(r,v)=>r.approx&&v!=='–'?'ca. '+v:v;
 return `<h3>Feste Referenzfälle</h3>
 <div class="scroll"><table class="cases"><thead><tr><th>Wert</th><th>Hier</th>${c.fixed.map(r=>`<th><a href="#zeiten-${esc(r.number)}">Ref. ${esc(r.number)}</a><small>${r.number==='02'?'19./<wbr>20.12.':day.format(r.start).slice(0,6)}</small></th>`).join('')}</tr></thead><tbody>
 ${metric('Quelle',r=>r.source==='snapshot'?'Original':'Archiv')}
 ${metric('Regen gesamt',r=>num(r.mm,' mm'))}
 ${metric('Stärkste Uhrstunde',r=>num(r.hour,' mm'))}
 ${metric('Startpegel',r=>approx(r,level(r.base)))}
 ${metric('Anstieg',r=>approx(r,plus(r.delta)))}
 <tr class="group"><th colspan="${columns.length}">Ab Ende der stärksten Uhrstunde</th></tr>
 ${metric('Bis +'+criteria.rise+' cm',r=>offset(r.rise))}
 ${metric('Bis zum Maximum',r=>approx(r,offset(r.peak)))}
 </tbody></table></div>
 <small>Die Zeiträume sind unterschiedlich lang. Hier zählen volle Uhrstunden, oben gleitende Abschnitte von bis zu 60 Minuten. Ein Strich bedeutet, dass ein Wert fehlt oder unklar ist.</small>`;
}
function similarInsight(c){
 const b=c.best;
 if(!b)return '';
 const period=c.minutes?'In '+stage(c.minutes):'Über die gesamte Phase';
 return `${period} lag der größte Pegelanstieg bei <b>${num(b.now.delta,' cm')}</b>. Am ${day.format(b.start)} waren es bei ähnlichem Regen <b>${num(b.then.delta,' cm')}</b>.`;
}
function archiveTable(e,c){
 const b=c.best;
 if(!b){
  if(!c.eligible)return '<p>Es liegt noch keine frühere, vollständig gemessene Regenphase für den automatischen Vergleich vor.</p>';
  if(c.minutes===null)return '<p>Für einen Vergleich über die gleiche Dauer fehlen noch durchgehende Messungen.</p>';
  return `<p>Kein früheres Ereignis passt zu Regenmenge, stärkstem Regen und Startpegel${c.minutes?' in '+stage(c.minutes):''}.</p>`;
 }
 const current=riverTiming(e);
 const pair=(label,a,b)=>row(label,[a,b]);
 const stats=c.stats;
 const typical=(name,summary,format)=>summary?row(name,[format(summary.median),summary.min===summary.max?'gleich':format(summary.min)+' bis '+format(summary.max),String(summary.n)]):'';
 return `<h3>Ähnlichster Verlauf · ${c.minutes?(c.minutes===60?'erste Stunde':'erste '+duration(c.minutes/60)):'gesamtes Ereignis'}</h3>
 <div class="scroll"><table class="cases"><thead><tr><th>Messwert</th><th>Hier</th><th>${stamp(b.start)}</th></tr></thead><tbody>
 ${pair('Regen',num(b.now.mm,' mm'),num(b.then.mm,' mm'))}
 ${pair('Stärkste 60 min¹',num(b.now.burst,' mm'),num(b.then.burst,' mm'))}
 ${pair('Startpegel',level(e.base),level(b.base))}
 ${pair('Regen 24 h vorher',num(b.currentPriorMm,' mm'),num(b.priorMm,' mm'))}
 ${b.soil.map(s=>pair('Bodenfeuchte · Sonde '+Number(s.sensor),num(s.current,' %'),num(s.previous,' %'))).join('')}
 ${pair('Anstieg',plus(b.now.delta),plus(b.then.delta))}
 ${!c.minutes?'<tr class="group"><th colspan="3">Ab Ende des stärksten Regenabschnitts</th></tr>'+pair('Bis +'+criteria.rise+' cm',offset(current?.rise?.delayMs),offset(b.rise))+pair('Bis zum Maximum',offset(current?.peak?.delayMs),offset(b.peak)):''}
 </tbody></table></div>
 <small>¹ Höchste Summe in bis zu 60 Minuten. Passende Fälle · ${c.matched} von ${c.eligible}.${b.soil.length?'':' Keine gemeinsamen Bodenfeuchtewerte verfügbar.'}</small>
 ${stats?`<h3>Was war bei ähnlichen Ereignissen üblich?</h3>
 <div class="scroll"><table class="cases"><thead><tr><th>Messwert</th><th>Median</th><th>Spanne</th><th>Fälle</th></tr></thead><tbody>
 ${typical('Anstieg',stats.delta,n=>num(n,' cm'))}${typical('Bis +'+criteria.rise+' cm',stats.rise,offset)}${typical('Bis zum Maximum',stats.peak,offset)}
 </tbody></table></div><small>Der Median ist der mittlere Wert der sortierten Messungen. ${c.minutes?'Hier zählt der Verlauf in '+stage(c.minutes)+'.':'Die Verzögerungen zählen ab Ende des stärksten gemessenen Regenabschnitts.'} Die Werte beschreiben vergangene Ereignisse.</small>`:'<p>Für einen typischen Verlauf braucht die App mindestens '+matchLimits.minimum+' ähnliche Fälle.</p>'}`;
}
const historicalId=c=>'region-'+new Date(c.end).toISOString().slice(0,10);
const stationNames=new Map(RAIN_STATIONS);
const regionalReady=c=>c.gap<=historyData.maxGap;
function regionDetail(c){
 const count=c.amounts.filter(finite).length;
 const lag=c.peakAt-c.hourAt;
 const delay=!c.hour?'Unklar':lag===0?'Gleichzeitig':duration(Math.abs(lag)/H)+(lag<0?' vorher':' danach');
 const base=c.base!==null?' · Start '+level(c.base)+' · Anstieg '+plus((c.peak-c.base)/10):' · Startpegel offen';
 return `<details class="historical-row">
 <summary>${day.format(c.peakAt)} · ${level(c.peak)}<small>${num(c.mm,' mm')} in 24 h · ${count} Stationen</small></summary>
 <div id="${historicalId(c)}" class="regional-target">
 <p><b>Regen im Einzugsgebiet</b><br>${stamp(c.end-24*H)} bis ${stamp(c.end)} Uhr<br>Mittlerer Stationswert (Median) · <b>${num(c.mm,' mm')}</b></p>
 <p>Stärkster Stundenwert im Median · <b>${num(c.hour,' mm')}</b><br>Messzeit ${stamp(c.hourAt)} Uhr</p>
 <p><b>Höchster gemessener Pegel · ${level(c.peak)}</b><br>${stamp(c.peakAt)} Uhr${base}</p>
 ${regionalReady(c)?`<p>Abstand zum stärksten Stundenwert · <b>${delay}</b></p>`:'<p class="caution">Größere Pegellücke. Dieser Fall bleibt aus dem automatischen Vergleich heraus.</p>'}
 <small>${c.n} Pegelmessungen bis ${stamp(c.end+24*H)} Uhr. Größter Messabstand einschließlich der Ränder · ${duration(c.gap/60)}. Der tatsächliche Höchststand kann zwischen Messungen liegen.</small>
 <details><summary>Regen an den einzelnen Stationen</summary>
 <table><thead><tr><th>Messstation</th><th>24 Stunden</th></tr></thead><tbody>
 ${c.amounts.map((v,i)=>row(esc(stationNames.get(historyData.stationIds[i])||historyData.stationIds[i]),[num(v,' mm')])).join('')}
 </tbody></table><small>Ein Strich bedeutet, dass mindestens ein Stundenwert fehlt.</small></details>
 </div></details>`;
}
function regionalComparison(e,c){
 const m=c.regional;
 if(!m)return '';
 const past=regionalCases.find(r=>r.end===m.end);
 if(!past)return '';
 return `<div class="regional-match"><b>Ähnliche Regenmenge im Einzugsgebiet</b>
 <p>An ${m.count} gemeinsamen Stationen lag der Median in 24 Stunden bei ${num(m.current,' mm')}, im Vergleichsfall bei ${num(m.prior,' mm')}. Der höchste damals gemessene Pegel lag bei ${level(past.peak)}.</p>
 <small>Regen bis ${stamp(e.regionalDay.end)} Uhr. Nur regionale Messwerte. Die Pegelhöhe von damals ist keine Vorhersage.</small>
 <a href="#${historicalId(past)}">Fall vom ${day.format(past.peakAt)} ansehen</a></div>`;
}
function historyPanel(episodes,archive,main,now,offline){
 const available=historyData.cases.filter(c=>c.end+24*H<=now);
 const ready=available.filter(regionalReady).reverse(),partial=available.filter(c=>!regionalReady(c)).reverse();
 const home=episodes.filter(e=>e.comparison?.learned&&!e.comparison?.overlaps?.length);
 const top=[...ready].sort((a,b)=>b.peak-a.peak).slice(0,3);
 const years=[...new Set(ready.map(c=>new Date(c.peakAt).getUTCFullYear()))];
 const span=finite(archive.first)&&finite(archive.last)?'Gemeinsamer Zeitraum von '+day.format(archive.first)+' bis '+day.format(archive.last)+'.':'';
 const progress=archive.deferred?'Der nächste Abgleich setzt die Archivsuche fort.':archive.through?'Ältere Messungen werden schrittweise geprüft. Bearbeitet bis '+day.format(archive.through)+'.':'';
 return `<section class="historical" id="historie">
 <h2>Historische Referenzfälle</h2>
 <p>${ready.length} regionale Fälle · ${home.length} zusätzliche Fälle am Haus</p>
 <details><summary>Archiv am Haus · ${home.length}${archive.through?' · Auswertung läuft':''}</summary>
 <p>${offline?'Gespeicherter Stand. ':''}${span} ${progress}</p>
 <small>Hier zählen relevante Ereignisse mit durchgehenden Regen- und Pegeldaten und zwölf Stunden Nachbeobachtung. Die beiden festen Dezemberfälle sind separat aufgeführt.</small>
 ${home.map(e=>`<p><a href="#${main?.id===e.id?'aktuell':'haus-'+Number(e.start)}">${stamp(e.start)} Uhr</a> · ${num(e.rain.mm,' mm')} · Pegel ${plus(e.delta)}</p>`).join('')}
 </details>
 ${ready.length?`<h3>Die höchsten gemessenen Pegel im Regionalarchiv</h3>
 <div class="historic-highs">${top.map(c=>`<a href="#${historicalId(c)}">${day.format(c.peakAt)}<strong>${level(c.peak)}</strong><small>${num(c.mm,' mm')} in 24 h</small></a>`).join('')}</div>
 <small>Regen im Einzugsgebiet · Median der Stationssummen. Diese Werte werden getrennt vom Regen am Haus verglichen.</small>
 <details class="year-list"><summary>Regionale Fälle nach Jahr · ${ready.length}</summary>
 ${years.map(y=>{
  const list=ready.filter(c=>new Date(c.peakAt).getUTCFullYear()===y);
  return `<details><summary>${y} · ${list.length} ${list.length===1?'Fall':'Fälle'}</summary>${list.map(regionDetail).join('')}</details>`;
 }).join('')}</details>`:''}
 ${partial.length?`<details><summary>Weitere Zeiträume mit Pegellücken · ${partial.length}</summary>${partial.map(regionDetail).join('')}</details>`:''}
 <details><summary>Wie wurden die Fälle ausgewählt?</summary>
 <p>Von Januar 2015 bis Oktober 2026 wurden die stündlichen Regenwerte der elf Stationen im Einzugsgebiet mit ${historyData.readings.toLocaleString('de-DE')} Pegelmessungen in Roquebrune abgeglichen. Der Pegel spielte bei der Auswahl der Regentage keine Rolle.</p>
 <p>Mindestens ${historyData.minSites} Stationen müssen jeweils 24 Stunden vollständig erfasst haben. Der mittlere Wert der sortierten Stationssummen muss mindestens ${historyData.minMm} mm betragen. Bei überlappenden Zeiträumen hat der höhere Regenwert Vorrang. Ein längeres Unwetter kann mehrere getrennte Abschnitte enthalten.</p>
 <p>Der höchste Pegelmesswert stammt aus dem Regenzeitraum und den folgenden 24 Stunden. Bleiben mehr als ${historyData.maxGap/60} Stunden ohne Pegelmessung, erscheint der Zeitraum nur als Zusatzinformation. Für ${historyData.windows-historyData.cases.length} weitere Regenzeiträume lagen zu wenige verwendbare Pegelwerte vor.</p>
 <p>Für den Zeitabstand zählt die Messzeit des höchsten stündlichen Stationsmedians. Die Messabstände reichen oft nicht aus, um den ersten Anstieg um 5 cm zuverlässig einzugrenzen. Ein Startpegel wird nur bei einer Messung in den ersten 15 Minuten angegeben.</p>
 <p>Bei neuen Ereignissen werden dieselben Stationen über 24 Stunden verglichen. Der passendste Fall hat den kleinsten Unterschied im Median bei höchstens Faktor ${num(matchLimits.rainFactor)}. Die Ergebnisse dienen der Rückschau.</p>
 <small>Quellen · <a href="https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-horaires">Météo-France, RR1 (Var)</a> · <a href="https://www.hydro.eaufrance.fr/stationhydro/Y531201001/fiche">HydroPortail, Y531201001</a> · Archivstand November 2026. Zeiten in Ortszeit Paris.</small>
 </details></section>`;
}
function comparisonPanel(e,c,hero){
 if(!c)return '';
 const limited=c.fixed.filter(r=>r.partial).map(r=>esc(r.number));
 const qual=limited.length?(limited.length>1?'Beide Referenzen enthalten Messlücken.':'Referenz '+limited[0]+' enthält Messlücken.')+' Die Werte dienen zur Orientierung.':'';
 const overlap=c.overlaps.length?'Referenz '+c.overlaps.map(esc).join(' und ')+' überschneidet sich mit dieser Phase und bleibt außen vor.':'';
 const state=c.learned?'Für künftige Vergleiche gespeichert':e.stop<e.until?'Der Pegel wird weiter beobachtet.':'Vergleich nur eingeschränkt möglich.';
 const summary=c.best?similarInsight(c):!c.eligible?
  'Es fehlen noch frühere Regenphasen mit durchgehenden Regen- und Pegelmessungen.':
  c.minutes===null?'Für einen Vergleich über die gleiche Dauer fehlen Messwerte.':
  'Bei keinem früheren Fall passten Regenmenge und Pegel zu Beginn gut genug zusammen.';
 return `<div class="past"${hero?' id="vergleich"':''}>
 <h3>Gab es schon ähnlichen Regen?</h3>
 <p>${summary}</p>
 <small>${state}${c.best?' · '+(c.matched===1?'1 ähnlicher Fall':c.matched+' ähnliche Fälle'):''}</small>
 ${qual&&!c.best?'<small class="timing-note">'+qual+'</small>':''}
 ${regionalComparison(e,c)}
 <details><summary>Vergleich im Detail</summary>
 ${c.fixed.length?'<p>'+referenceInsight(c,e)+'</p>':''}
 ${qual&&c.best?'<small class="timing-note">'+qual+'</small>':''}
 ${overlap?'<p>'+overlap+'</p>':''}
 ${fixedTable(c)}${archiveTable(e,c)}
 </details></div>`;
}
function episode(e,comparison,now,offline,hero=false){
 const badge=status(e,now,offline);
 const body=`${keyValues(e.rain.mm,e.delta,e.peak,e.peakAt)}
 <p class="story">${explanation(e)}</p>${timingPanel(e)}${quality(e)}${comparisonPanel(e,comparison,hero)}`;
 const detail=detailsFor(e);
 const actions=comparison?`<div class="event-hours"><a href="/analyse?fall=${Number(e.start)}#stundenwerte">Stundenwerte dieser Regenphase</a><a href="/analyse?fall=${Number(e.start)}#verlauf">Grafik ansehen</a></div>`:'';
 if(hero)return `<section class="lead" id="aktuell">
 <div class="topline"><b>Letztes relevantes Ereignis</b><span>${badge}</span></div>
 <h2>${headline(e)}</h2><p class="range">${interval(e)}</p>
 ${actions}
 ${body}<details><summary>Verlauf und Messwerte ansehen</summary>${detail}</details>
 </section>`;
 return `<details class="entry"><summary>${interval(e)}
 <small>${num(e.rain.mm,' mm')} · ${finite(e.delta)?'Pegel '+plus(e.delta):'Anstieg offen'} · ${badge}</small></summary>
 <div id="haus-${Number(e.start)}">${actions}${body}${detail}</div></details>`;
}
function reference(e){
 const s=e.original;
 return `<details class="entry" id="ref-${e.number}">
 <summary>Referenz ${e.number} · ${title(e)}
 <small>Erste Aufzeichnung · ${num(s.rain,' mm')} · Pegel ${s.approx?'ca. ':''}${plus(s.delta)} · Regen unvollständig</small></summary>
 ${keyValues(s.rain,s.delta,s.peak*1000,s.peakAt,s.approx)}
 ${timingPanel(e,true,true)}
 ${detailsFor(e)}</details>`;
}
function method(){
 return `<details id="regeln"><summary>Wann ist ein Regenereignis relevant?</summary>
 <p>Eine der drei Bedingungen reicht aus.</p>
 <ul><li>Mindestens ${criteria.hour} mm in höchstens 60 Minuten, auch über eine volle Stunde oder Mitternacht hinweg.</li>
 <li>Mindestens ${criteria.total} mm in einer zusammenhängenden Regenphase.</li>
 <li>Regen am Haus und ein Anstieg des Argens um mindestens ${criteria.rise} cm ab dem ersten Pegelwert der Phase.</li></ul>
 <p>Nach ${criteria.breakHours} Stunden ohne gemessenen Regenzuwachs beginnt beim nächsten Regen eine neue Phase. Messlücken können die Einteilung verändern. Die App beobachtet den Pegel noch ${criteria.followHours} Stunden nach dem letzten Regen oder bis zur nächsten Phase. So kann auch ein kleiner Schauer nachträglich relevant werden.</p>
 <p>Die Uhrzeiten zeigen den ersten und letzten erfassten Regen in Ortszeit. Der Anstieg reicht vom Ausgangspegel bis zum höchsten gemessenen Stand. Fehlt in den ersten 15 Minuten ein Pegelwert, bleibt der Anstieg offen. Ein Strich bedeutet, dass ein Wert fehlt oder unklar ist.</p>
 <h3>Wie wird die Verzögerung berechnet?</h3>
 <p>Beide Zeiten zählen ab dem Ende des regenreichsten gemessenen Abschnitts von bis zu 60 Minuten. Bei gleichem Niederschlag zählt der erste Abschnitt. Die ursprünglichen Referenzen verwenden die stärkste sichtbare Uhrstunde. Für ältere Daten ohne feine Zeitauflösung zählt die stärkste vollständig erfasste Uhrstunde.</p>
 <p>Die erste Zeit zeigt, wann der Pegel erstmals mindestens ${criteria.rise} cm über dem Ausgangswert der gesamten Regenphase gemessen wurde. Die zweite gehört zum höchsten gemessenen Pegel. „Vor Ende“ bedeutet, dass der Messwert schon vor dem Ende des stärksten Regens vorlag. Bei laufender Beobachtung können sich beide Zeiten noch ändern. Messlücken werden nicht aufgefüllt.</p>
 <p>Die Erkennung nutzt ganze Zählerdifferenzen in einem gleitenden Zeitfenster. Das Diagramm zeigt nur vollständig erfasste Uhrstunden und gesondert gekennzeichnete Referenzwerte. Eine kräftige Uhrstunde umfasst mindestens 2 mm. Der Anstieg pro Stunde beruht auf Messpaaren im Abstand von 55 bis 65 Minuten.</p>
 <h3>Wie lernt der Vergleich dazu?</h3>
 <p>Die festen Referenzen zeigen die Messungen aus dem Archiv oder, bei unvollständigen Reihen, die erste Aufzeichnung. Ein Ereignis wird nur mit früheren Fällen verglichen. Überschneidungen mit der eigenen Referenz bleiben außen vor.</p>
 <p>Jede relevante Phase mit durchgehenden Regen- und Pegelmessungen und ${criteria.followHours} Stunden Nachbeobachtung ergänzt das Vergleichsarchiv. Während der Beobachtung zählt die letzte gemeinsam auswertbare Zeitspanne ab Beginn, zum Beispiel die ersten zwei Stunden. Nach Abschluss zählt der gesamte Verlauf.</p>
 <p>Regenmenge und höchste Summe in bis zu 60 Minuten dürfen jeweils höchstens um den Faktor ${num(matchLimits.rainFactor)} auseinanderliegen. Der Startpegel darf um höchstens ${num(matchLimits.baseMm/10,' cm')} abweichen. Wenn vorhanden, helfen die Regenmenge der vorigen 24 Stunden und die Bodenfeuchte derselben Sonde bei der Auswahl. Für die Rangfolge zählt ausschließlich die Ähnlichkeit der Regenmengen und der Ausgangslage.</p>
 <p>Ab ${matchLimits.minimum} passenden Messungen zeigt die App pro Messwert den Median und die Spanne. Die beiden ursprünglichen Aufzeichnungen zählen dabei nicht als zusätzliche Ereignisse.</p>
 <p>Die Kriterien dienen der Rückschau. Ein zeitlicher Zusammenhang ergibt weder eine sichere Ursache noch eine feste Vorwarnzeit.</p></details>`;
}
// Keep the local-rain view useful if the event archive has not yet been created.
export async function rainTeaser(db,now){
 try{
  const result=await db.prepare("SELECT payload FROM garden_river_events WHERE start_ms>=? AND id NOT LIKE 'ref-%' ORDER BY start_ms DESC").bind(now-7*24*H).all();
  const latest=distinctEpisodes(result.results.map(r=>JSON.parse(r.payload))).find(e=>reasonsFor(e).length);
  if(!latest)return '';
  const t=riverTiming(latest);
  const timing=t?`<p class="event-end">Stärkster gemessener Regen bis <strong>${clock(t.period.end)} Uhr</strong></p>
  <div class="event-delay">
   <div><span>Erster Wert ab +${criteria.rise} cm</span><b>${delayText(t,'rise')}</b></div>
   <div><span>${t.pending?'Bisheriger Höchstwert':'Höchstwert'}</span><b>${delayText(t,'peak')}</b></div>
  </div>`:'';
  return `<section class="event-summary">
   <div class="spread"><h2>Letztes relevantes Regenereignis</h2><a class="open-event" href="/rain-events">Auswertung öffnen →</a></div>
   <p class="event-date">${interval(latest)}</p>
   <div class="event-facts"><b>${num(latest.rain.mm,' mm')} Regen</b><b>${finite(latest.delta)?'Pegel '+plus(latest.delta):'Anstieg offen'}</b></div>
   ${timing}${quality(latest)}${latest.comparison?.best?'<p>'+similarInsight(latest.comparison)+'</p>':''}
  </section>`;
 }catch{return '';}
}
export function renderEvents(events,offline,soil,now=Date.now(),archive={}){
 const refs=events.filter(e=>e.ref&&e.original).sort((a,b)=>a.start-b.start);
 const episodes=distinctEpisodes(events).filter(e=>!e.ref);
 const relevant=episodes.filter(e=>reasonsFor(e).length);
 const small=episodes.filter(e=>!reasonsFor(e).length);
 const main=relevant.shift();
 const last=refs.at(-1),snapshot=last?.original;
 const fallback=snapshot?`<section class="lead">
 <div class="topline"><b>Letzter Referenzfall · ${title(last)}</b><span>Erste Aufzeichnung</span></div>
 ${keyValues(snapshot.rain,snapshot.delta,snapshot.peak*1000,snapshot.peakAt,snapshot.approx)}
 ${timingPanel(last,true)}<p class="caution">Die Regenmessung war lückenhaft.</p>
 <div class="event-hours"><a href="/analyse?fall=${esc(last.number)}#stundenwerte">Stundenwerte dieser Regenphase</a><a href="/analyse?fall=${esc(last.number)}#verlauf">Grafik ansehen</a></div>
 <a href="#ref-${last.number}">Zur Referenz ${last.number}</a></section>`:'';
 const compareEvent=comparisonIndex(events);
 const comparison=e=>e.comparison??compareEvent(e);
 const card=e=>episode(e,reasonsFor(e).length?comparison(e):null,now,offline);
 const open=small.find(e=>e.until>now&&(!main||main.start<e.start));
 return new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Regenereignisse · Roquebrune</title>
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

 body{max-width:930px}nav{justify-content:space-between;font-size:.94rem}nav a{text-decoration:none}a:hover{text-decoration:underline}
 header{margin:28px 0 20px}header h1{margin-bottom:6px;letter-spacing:-.03em}header p,.range,footer{margin:0;color:#516c79;font-size:.94rem}
 h2{margin-top:28px}summary:focus-visible,a:focus-visible{outline:3px solid #19749c;outline-offset:4px}summary small{padding-left:1.26rem;margin-top:3px}
 .lead{padding:24px;border-top:4px solid #087c78;box-shadow:0 6px 22px #14385309}
 .lead h2{font-size:clamp(1.38rem,4vw,1.8rem);margin:18px 0 4px;letter-spacing:-.02em}
 .topline{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:.9rem;color:#126761}
 .topline span{padding:4px 10px;background:#e9f5f2;border-radius:8px;font-size:.86rem}
 .key{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:20px 0}
 .key div{padding:14px 16px}.key dd{font-size:clamp(1.25rem,3.8vw,1.85rem);letter-spacing:-.03em;line-height:1.25}
 .past{margin:16px 0;padding:16px 18px;background:#eef7f7;border-radius:12px;scroll-margin-top:14px}
 .past h3{margin:0 0 6px;font-size:1.07rem}.past details h3{margin:18px 0 8px}
 .past p{margin:6px 0 8px}.past .timing-note{margin-top:5px}.past small{font-size:.87rem}
 .cases{margin-bottom:10px;font-size:.95rem}.cases th,.cases td{vertical-align:middle}
 .cases td:nth-child(2){color:#00665b}.cases th:first-child{width:32%}
 @media(max-width:520px){.past{padding:12px}.past details{margin:12px -5px 0}.cases,.cases small{font-size:.82rem}.cases th,.cases td{padding:8px 3px;overflow-wrap:normal;hyphens:auto}.cases th:first-child{width:auto}}
 @media(max-width:365px){.past{padding:10px}.past details{padding:7px}.cases th,.cases td{padding:7px 2px;font-size:.79rem;overflow-wrap:break-word}.cases small{font-size:.77rem}}
 .timing{margin:16px 0;padding:16px 18px;border:1px solid #d5e6e9;border-radius:12px;scroll-margin-top:16px}
 .timing h3{margin:0 0 6px;font-size:1.08rem}.timing p{margin:0 0 10px;color:#405f70;font-size:.94rem}
 .timing ul{margin:0;padding:0;list-style:none}.timing li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid #e1ecef}
 .timing li:last-child{padding-bottom:0}.timing li b{font-size:1.04rem;color:#00665b;text-align:right}
 .timing .unit{white-space:nowrap}.timing-note,.elapsed{margin-top:12px;line-height:1.45}.timing-note{color:#81500f}
 @media(max-width:520px){.timing{padding:12px}.timing p,.timing li{font-size:.91rem}.timing li{display:grid;grid-template-columns:1.2fr 1fr;gap:5px}.timing li b{font-size:.97rem}}
 .key div:first-child{background:#edf5fc;color:#185c95}.key div:nth-child(2){background:#e8f6f2;color:#00665b}
 .key small{font-size:.82rem;margin-top:4px}.story{font-size:1.04rem;line-height:1.65}
 .caution{color:#81500f;background:#fff6e6;font-size:.92rem;padding:8px 12px;border-radius:7px}
 .entry,.summary,#boden,#regeln{padding:14px 18px;margin:10px 0}
 details[open]>summary{padding-bottom:10px;border-bottom:1px solid #dfebef}
 details:target{border-color:#087c78}footer{margin:24px 0 14px}#phasen{scroll-margin-top:14px}
 @media(max-width:670px){body{padding:14px}.lead{padding:15px}.key{gap:7px;grid-template-columns:repeat(2,minmax(0,1fr));margin:15px 0}
 .key div{padding:10px 11px}.key div:last-child{grid-column:span 2;display:flex;align-items:baseline;gap:5px 10px;flex-wrap:wrap}
 .key div:last-child dd{font-size:1.1rem}.key div:last-child small{margin:0}.story{font-size:1rem}
 nav{gap:10px;font-size:.9rem}header{margin:18px 0 14px}.entry,.summary,#regeln,#boden{padding:12px}.lead h2{margin-top:14px}
 .topline span{padding:3px 6px}.range{font-size:.88rem}section details,details details{padding:10px}}
 .historical h2{margin:0}.historical h3{margin:20px 0 10px}.historical>p{margin:6px 0 12px;color:#49616d}
 .historic-highs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:10px}
 .historic-highs a{padding:12px;background:#edf6f6;border:1px solid #d5e6e9;border-radius:9px;text-decoration:none}
 .historic-highs a:hover{border-color:#087c78}.historic-highs strong{display:block;color:#163447;font-size:1.35rem}
 .historical-row summary small{display:inline-block;margin-left:10px;padding:0}
 .regional-target{scroll-margin-top:15px}.regional-target:target{border-left:3px solid #087c78;padding-left:12px}
 .regional-match{border-top:1px solid #c9dedf;padding-top:12px;margin-top:12px}.regional-match a{display:inline-block;margin-top:6px}
 @media(max-width:620px){.historic-highs{grid-template-columns:1fr;gap:6px}.historic-highs a{display:grid;grid-template-columns:1fr 1fr;align-items:center;padding:8px 10px}
 .historic-highs strong{font-size:1.1rem;text-align:right}.historic-highs small{grid-column:span 2}
 .historical-row summary small{display:block;margin-left:18px}.historical details{padding:10px}.historical details details{margin-left:-5px;margin-right:-5px}nav{justify-content:flex-start;column-gap:13px}}
 nav{align-items:center}nav .hours,.event-hours a{padding:9px 13px;border-radius:9px;text-decoration:none;background:#046962;color:white;font-weight:650}
 .event-hours{margin:16px 0 0;display:flex;flex-wrap:wrap;gap:8px}.event-hours a+a{background:#e8f4f4;color:#056560}
 </style></head><body>
 <nav><a href="/analyse">Analyse!</a><a class="hours" href="/analyse#stundenwerte">Stundenwerte</a><a href="/local-rain">Lokaler Regen</a><a href="#historie">Historie</a><a href="#referenzen">Referenzen</a><a href="/rain-events">Aktualisieren</a></nav>
 <main><header><h1>Regen und Pegel</h1>
 <p>Roquebrune · ${offline?'Archivansicht':'Abruf '+stamp(now)+' Uhr'}</p></header>
 ${offline?'<p class="note">Das Archiv konnte nicht aktualisiert werden. Gespeicherte Messwerte und ursprüngliche Referenzen bleiben sichtbar.</p>':''}
 ${open&&!offline?`<p class="note">Weitere Regenphase seit ${stamp(open.start)} Uhr · ${num(open.rain.mm,' mm')}. Der Pegel wird weiter beobachtet.</p>`:''}
 ${main?episode(main,comparison(main),now,offline,true):`${fallback}<p>${episodes.length?'Bisher erfüllt keine automatische Regenphase die Auswahlkriterien.':'Im Archiv sind noch keine automatischen Regenphasen verfügbar.'}</p>`}
 ${method()}
 ${historyPanel(episodes,archive,main,now,offline)}
 <h2 id="phasen">Archiv</h2>
 ${relevant.map(card).join('')}
 ${small.length?`<details><summary>Weitere Regenphasen (${small.length})<small>Bisher unter den Schwellen oder unvollständig</small></summary>${small.map(card).join('')}</details>`:''}
 ${!small.length&&!relevant.length?'<p>Noch keine weiteren Regenphasen.</p>':''}
 ${refs.length?`<h2 id="referenzen">Referenzfälle</h2>${refs.map(reference).join('')}${compare(refs)}`:''}
 <h2>Messstation am Haus</h2>${sensorPanel(soil)}
 </main><footer>Homematic am Haus · Argens Y531201001 · Ortszeit Paris<br>
 Automatische Auswertung alle fünf Minuten · Amtliche Warnungen bei <a href="https://www.vigicrues.gouv.fr/">Vigicrues</a></footer>
 </body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}});
}
