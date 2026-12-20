import {localKey} from './analysis-history.mjs';

const H=3600000,finite=Number.isFinite;
const fmt=options=>new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Paris',...options});
const dayFmt=fmt({day:'2-digit',month:'2-digit'}),longFmt=fmt({day:'2-digit',month:'2-digit',year:'numeric'}),weekFmt=fmt({weekday:'short'});
const clock=fmt({hour:'2-digit',minute:'2-digit'});
const withZone=fmt({hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
const amounts=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
const heights=new Intl.NumberFormat('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
const time=t=>clock.format(t),day=t=>dayFmt.format(t);
const mm=n=>finite(n)?amounts.format(n)+' mm':'–';
const level=n=>finite(n)?heights.format(n/1000)+' m':'–';
const levelRange=g=>!g?'–':g.low===g.high?level(g.high):heights.format(g.low/1000)+'–'+level(g.high);
// Round each endpoint to whole centimetres, using the same tie rule as the metre display.
const displayedCm=mm=>Math.sign(mm)*Math.round(Math.abs(mm)/10);
const hourlyMetres=mm=>heights.format(displayedCm(mm)/100);
function hourlyLevel(g){
 if(!g)return '–';
 const value=hourlyMetres(g.first)+(g.count>1?' → '+hourlyMetres(g.last):'')+' m';
 return value+(g.gap?' *':'');
}
function hourlyChange(g){
 if(!g||g.count<2)return null;
 const delta=displayedCm(g.last)-displayedCm(g.first);
 const direction=delta>0?'up':delta<0?'down':'flat';
 const text=(delta>0?'+':delta<0?'−':'')+amounts.format(Math.abs(delta))+' cm';
 return {text,html:`<b class="change ${direction}">${text}</b>`};
}
const point=(t,origin)=>localKey(t)===localKey(origin)?time(t):day(t)+' '+time(t);
const pct=n=>Number(n.toFixed(3))+'%';
const eventLink=e=>'/analyse?fall='+(e.ref?Number(e.number).toString().padStart(2,'0'):Number(e.start))+'#verlauf';
const dayLink=(d,last)=>'/analyse?tag='+d+'&amp;bis='+last+'#verlauf';
function offset(ms){
 const n=Math.round(Math.abs(ms)/60000);
 if(!n)return 'zum selben Zeitpunkt';
 return [n>=60?Math.floor(n/60)+' Std.':'',n%60?n%60+' Min.':'',ms<0?'vorher':'später'].filter(Boolean).join(' ');
}

function slotTitle(t){
 const repeated=v=>time(v-H)===time(v)||time(v+H)===time(v);
 return (repeated(t)?withZone.format(t):time(t))+'–'+(repeated(t+H)?withZone.format(t+H):time(t+H));
}
function graph(v,outlook){
 const {hourly,points,start,end,timing,event}=v;
 const wet=hourly.filter(h=>h.mm>0).sort((a,b)=>b.mm-a.mm);
 const high=points.reduce((best,p)=>!best||p.level_mm>best.level_mm?p:best,null);
 if(!high&&!hourly.some(h=>finite(h.mm)))return '<p class="empty">Für diesen Zeitraum liegen noch keine zugeordneten Messungen vor.</p>';
 const maxRain=Math.max(1,Math.ceil(wet[0]?.mm??0));
 // Keep future estimates out of the measured series, extrema and controls.
 const forecasts=v.mode==='recent'&&outlook?.at===points.at(-1)?.observed_at&&outlook?.steps?.length?
  outlook.steps.map(s=>({at:outlook.at+s.h*H,mm:s.level,h:s.h})):[];
 const future=forecasts.length>0;
 const boundary=future?forecasts.at(-1).at:end;
 const x=t=>(t-start)/(boundary-start)*100;
 const width=future?x(v.now):100;
 const maxLevel=Math.max(high?.level_mm??0,...forecasts.map(p=>p.mm));
 const minLevel=Math.min(points.reduce((m,p)=>Math.min(m,p.level_mm),maxLevel),...forecasts.map(p=>p.mm));
 const range=Math.ceil(Math.max(100,maxLevel-minLevel+40)/20)*20;
 const middle=Math.round((maxLevel+minLevel)/20)*10;
 const y=h=>50-(h-middle)/range*100;
 const exposure=v.mode!=='event'&&event?.ref?null:timing;
 const inRange=t=>finite(t)&&t>=start&&t<end;
 const isVisible=inRange(exposure?.period.end);
 const peak=inRange(exposure?.peak?.at)?points.find(p=>p.observed_at===exposure.peak.at):null;
 const rise=inRange(exposure?.rise?.at)?points.find(p=>p.observed_at===exposure.rise.at):null;
 const line=[],dots=[];
 for(let i=0;i<points.length;i++){
  const p=points[i],prev=points[i-1],next=points[i+1];
  const join=prev&&p.observed_at-prev.observed_at<=900000;
  const px=x(p.observed_at),py=y(p.level_mm);
  line.push((join?'L':'M')+(px*10).toFixed(2)+' '+py.toFixed(2));
  if(!join&&(!next||next.observed_at-p.observed_at>900000))dots.push(`<i class="single" style="left:${pct(px)};top:${pct(py)}"></i>`);
 }
 const wide=hourly.length>24;
 const guides=Array.from({length:5},(_,i)=>{
  const t=i===4?boundary:start+Math.round((boundary-start)/H*i/4)*H;
  return `<span class="guide g${i}" style="left:${pct(x(t))}"><span>${wide?day(t)+'<br>':''}${time(t)}</span></span>`;
 }).join('');
 const midnights=hourly.filter(h=>h.t>start&&time(h.t)==='00:00');
 const bars=hourly.map(h=>`<div style="width:${pct(x(Math.min(h.t+H,future?v.now:end))-x(h.t))}" class="column${h.partial||!finite(h.mm)?' missing':''}">${h.mm>0?`<span class="bar" style="height:${pct(100*h.mm/maxRain)}"></span>`:''}</div>`).join('');
 const marker=(p,kind,label)=>p?`<b class="mark ${kind}" style="left:${pct(x(p.observed_at))};top:${pct(y(p.level_mm))}" title="${label} · ${time(p.observed_at)} · ${level(p.level_mm)}"></b>`:'';
 const rainAt=exposure?.period;
 const selected=hourly.findIndex(h=>h.t===(wet[0]?.t??hourly.filter(a=>a.gauge||finite(a.mm)).at(-1)?.t));
 const controls=hourly.map((h,i)=>{
  const stamp=day(h.t)+' '+slotTitle(h.t),r=mm(h.mm)+(h.partial?' *':''),g=hourlyLevel(h.gauge);
  const change=hourlyChange(h.gauge);
  const label=stamp+' · Regen '+r+' · Pegel '+g+(change?' · Änderung '+change.text:'');
  return `<input class="pick" name="stunde" type="radio" id="h${i}" aria-label="${label}" ${selected===i?'checked':''}>
   <label class="hot" for="h${i}" title="${label}" style="left:${pct(x(h.t))};width:${pct(x(Math.min(h.t+H,future?v.now:end))-x(h.t))}"></label>
   <div class="readout"><label aria-hidden="true" ${i?'for="h'+(i-1)+'"':'class="muted"'}>‹</label>
    <div><strong>${stamp} Uhr${h.running?' · läuft':''}</strong><span>Regen ${r}</span><span>Pegel ${g}${change?' '+change.html:''}</span></div>
    <label aria-hidden="true" ${i+1<hourly.length?'for="h'+(i+1)+'"':'class="muted"'}>›</label></div>`;
 }).join('');
 const rainAxis=`<span class="axis"><span>${maxRain}</span><span>0</span></span>`;
 const gaugeAxis=`<span class="axis">${[1,0,-1].map(k=>'<span>'+heights.format((middle+k*range/2)/1000)+'</span>').join('')}</span>`;
 return `<div class="figure${wide?' multiday':''}" role="group" aria-label="Regen und Pegel je Stunde. Stunde auswählen oder die Pfeiltasten verwenden.">
  <div class="plot">
   ${future?`<span class="future" style="left:${pct(width)}"></span>`:''}
   ${guides}${midnights.map(m=>`<i class="midnight" title="${day(m.t)}" style="left:${pct(x(m.t))}"></i>`).join('')}
   <div class="rainplot"><strong class="plotlabel">Regen am Haus · mm pro Stunde</strong>${rainAxis}${bars}</div>
   <div class="riverplot"><strong class="plotlabel">Pegel · m${future?'<span class="legend">● Testprognose</span>':''}</strong>
    ${forecasts.map(p=>`<i class="estimate" style="left:${pct(x(p.at))};top:${pct(y(p.mm))}" title="+${p.h} Std. · ${time(p.at)} Uhr · ${level(p.mm)}"></i>`).join('')}
    ${high?`${gaugeAxis}<svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label="Gemessener Pegel. Höchster Messwert ${level(high.level_mm)} am ${day(high.observed_at)} um ${time(high.observed_at)}">
    <path d="${line.join(' ')}" fill="none" stroke="#00736c" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>${dots.join('')}${marker(rise,'rise','Erstmals 5 cm höher')}${marker(peak??(exposure?.peak?null:high),'peak',peak?'Höchster Pegel der Regenphase':'Höchster Messwert')}`:'<span class="nodata">Keine Pegelmessung vorhanden</span>'}
   </div>
   ${isVisible?`<i class="burst" style="left:${pct(x(rainAt.end))}" title="Ende des stärksten Regens"></i>`:''}
   ${controls}
  </div>
 </div>
 ${hourly.some(h=>h.partial||!finite(h.mm)||h.gauge?.gap)?'<small class="quality">Schraffur oder * bedeutet unvollständig. Ein Strich steht für fehlende Werte.</small>':''}`;
}

export function hourTable(v){
 if(!v)return '<section id="stundenwerte"><h2>Stundenwerte</h2><p>Die Messreihe ist gerade nicht verfügbar. <a href="#regen">Zur Regenmessung</a></p></section>';
 const {slots,overlaps,mode}=v;
 const midnight=overlaps.filter(r=>r.midnight);
 const range=mode==='day'?longFmt.format(v.start):mode==='event'?'Ausgewählte Regenphase':'Neueste Stunde zuerst';
 const options=[24,48,72].map(n=>`<a href="/analyse?stunden=${n}#stundenwerte" ${mode==='recent'&&n===slots.length?'aria-current="page"':''}>${n} Std.</a>`).join('');
 const rows=[];
 let prior=null;
 for(const h of slots.slice().reverse()){
  const key=localKey(h.t);
  if(key!==prior){
   const sum=v.totals.get(key);
   const name=key===v.today?'Heute':weekFmt.format(h.t);
   const total=finite(sum?.mm)?(key===v.today?'Bisher ':'Tagessumme ')+mm(sum.mm)+(sum.partial?' *':''):'';
   rows.push(`<tr class="hourday"><th colspan="4"><div><span>${name} · ${longFmt.format(h.t)}</span><span>${total}</span></div></th></tr>`);
   prior=key;
  }
  const rain=finite(h.mm)?mm(h.mm)+(h.partial?' *':''):'–';
  rows.push(`<tr${h.mm>0?' class="rainy"':''}>
   <th scope="row">${slotTitle(h.t)}${h.running?'<small>läuft</small>':''}</th>
   <td>${rain}</td><td>${hourlyLevel(h.gauge)}</td><td>${hourlyChange(h.gauge)?.html??'–'}</td></tr>`);
 }
 const gaps=slots.some(h=>h.partial||h.gauge?.gap||!h.gauge||!finite(h.mm)||v.totals.get(localKey(h.t))?.partial);
 return `<section id="stundenwerte" class="hourtable" tabindex="-1"><span id="stunden"></span>
  <div class="spread"><h2>Stundenwerte</h2><div class="switch" aria-label="Zeitraum">${options}</div></div>
  <div class="hoursnote"><span>${range}</span><a href="#verlauf">Zur Grafik ↑</a></div>
  <div class="hourlist" tabindex="0" role="region" aria-label="Regen und Pegel je Stunde">
   <table><thead><tr><th scope="col">Uhrzeit</th><th scope="col">Regen</th><th scope="col">Pegel</th><th scope="col">Änderung</th></tr></thead><tbody>${rows.join('')}</tbody></table>
  </div>
  <small>Die Änderung ergibt sich aus dem ersten und letzten angezeigten Pegelwert der Stunde.${gaps?' * bedeutet unvollständig. Ein Strich steht für fehlende Werte.':''}</small>
  ${midnight.length?`<small>Regen über Mitternacht zählt in der Tagessumme zum neuen Tag.</small>`:''}
  ${overlaps.length?`<details><summary>Warum weicht die Tagessumme ab?</summary><p>Bei diesen Messungen fiel Regen über eine Stundengrenze. Wir zählen ihn einmal zum Tag. Wie viel in welche Stunde fiel, bleibt offen.</p><ul>${overlaps.map(o=>`<li>${day(o.a)} ${time(o.a)}–${point(o.b,o.a)} Uhr · ${mm(o.mm)}${o.midnight?' · gezählt am '+day(o.b-1):''}</li>`).join('')}</ul></details>`:''}
 </section>`;
}

function reaction(v){
 const {event:e,timing:r,mode,now}=v;
 const other=mode==='recent'&&(e?.ref||r?.period.end<v.start);
 if(!e||!r){
  const max=v.hourly.reduce((m,h)=>h.mm>0&&(!m||h.mm>m.mm)?h:m,null);
  if(!max)return '<p class="quiet">Keine auswertbare Regenphase in diesem Zeitraum.</p>';
  return `<p class="quiet">Der höchste zugeordnete Stundenwert lag bei ${mm(max.mm)} von ${slotTitle(max.t)} Uhr. Eine deutliche Pegelreaktion lässt sich daraus bisher nicht ableiten.</p>`;
 }
 const source=e.ref?e.original:e;
 const gap=e.ref||e.gap||e.uncertainTime||e.rain?.partial||e.rainStale;
 const ongoing=!e.ref&&e.until>now;
 const base=r.base,peak=e.ref?source.peak*1000:e.peak;
 const diff=finite(base)&&finite(peak)?(peak-base)/10:null;
 const at=t=>point(t,r.period.end)+' Uhr';
 const clip=r.period.start<v.start||r.period.end>v.end||r.peak?.at<v.start||r.peak?.at>=v.end||r.rise?.at<v.start||r.rise?.at>=v.end;
 const when=r.peak?offset(r.peak.delayMs):'';
 const timespan=day(e.start)+' '+time(e.start)+' – '+point(e.ref?Math.min(e.stop,e.original.asOf):e.stop,e.start)+' Uhr';
 const rainSum=e.ref?e.original.rain:e.rain?.mm;
 if(other){
  const link=`<a href="${eventLink(e)}">${e.ref?'Letzte feste Referenz':'Letzter Regen'} vom ${longFmt.format(e.start)} ansehen →</a>`;
  return `<div class="other">${link}${when?`<small>Höchster Pegel damals · ${level(peak)} · ${when} bezogen auf das Ende des stärksten Regens.${gap?' Die Daten sind lückenhaft.':''}</small>`:''}</div>`;
 }
 const best=e.comparison?.best;
 const comparison=best?`<p>Am <a href="/analyse?tag=${localKey(best.start)}#verlauf">${longFmt.format(best.start)}</a> regnete es ähnlich. ${e.comparison.minutes?'Nach jeweils '+Number(e.comparison.minutes)+' Minuten':'Über die gesamte Phase'} betrug der größte gemessene Anstieg damals ${amounts.format(best.then.delta)} cm und diesmal ${amounts.format(best.now.delta)} cm.</p>`:'';
 const stats=e.comparison?.stats?.peak;
 const learning=stats?.n>=3?`In ${Number(stats.n)} ähnlichen Fällen lag der höchste Messwert im Median ${offset(stats.median)}. Bezugspunkt ist das Ende des stärksten Regens.`:
   r.peak?.delayMs>0&&diff>0?(ongoing?'Der höchste Wert kann sich noch ändern. Wir verfolgen den Pegel nach dem letzten Regen weiter.':'Bei ähnlichem Regen kann der Pegel auch nach dem letzten Schauer weiter steigen. Der genaue Zeitpunkt bleibt offen.'):
   r.rise?.delayMs<0?'Der Pegel stieg schon vor Ende des stärksten Regens. Auch Regen weiter flussaufwärts kann eine Rolle spielen.':
   'Für eine typische Verzögerung brauchen wir weitere vollständig gemessene Verläufe.';
 const rain=r.period;
 return `<div class="reaction">
  <p class="eventline">${finite(rainSum)?`<b>${mm(rainSum)}${e.ref||e.rain?.partial?' *':''} Regen</b>`:''}${finite(diff)&&diff>0?`<b>Pegel +${amounts.format(diff)} cm</b>`:''}<span>${e.ref?'Referenz · ':''}${day(e.start)} ${time(e.start)} – ${point(e.ref?Math.min(e.to,source.asOf):e.to,e.start)} Uhr</span></p>
  ${clip?`<div class="rangehint">Gesamte Auswertung vom ${timespan}. Sie reicht über die Grafik hinaus.</div>`:''}
  ${mode!=='event'&&(clip||mode==='day')?`<a href="${eventLink(e)}">Regenphase ansehen →</a>`:''}
  <div class="timeline">
   <div><span>Stärkster Regen</span><strong>${mm(rain.mm)}</strong><small>${day(rain.start)} ${time(rain.start)}–${point(rain.end,rain.start)} Uhr</small></div>
   <div><span>Erstmals +5 cm</span><strong>${r.rise?offset(r.rise.delayMs):'Nicht belegt'}</strong><small>${r.rise?at(r.rise.at):finite(base)?'Ausgangspegel '+level(base):'Startwert fehlt'}</small></div>
   <div><span>Höchster Pegel${ongoing?' bisher':''}</span><strong>${level(peak)}</strong><small>${r.peak?at(r.peak.at)+' · '+when:finite(peak)?'Zeitabstand offen':'Keine Messung'}</small></div>
  </div>
  <small>Die Zeiten zählen ab Ende des stärksten Regens. ${finite(base)?'Ausgangspegel '+level(base)+'.':'Der Ausgangspegel ist unklar.'} ${gap?'Messlücken können die Zeitangaben verändern. ':''}${ongoing?'Beobachtung läuft.':''}</small>
  <p class="takeaway">${learning}${stats?.n>=3?' Der nächste Verlauf kann abweichen.':''}</p>
  ${comparison}
 </div>`;
}

function reactionSection(v,fallback){
 return `<section id="regen-und-pegel" tabindex="-1">
  <div class="spread"><h2>Regen und Pegel</h2><a href="#verlauf">Zur Grafik ↑</a></div>
  ${v?reaction(v):fallback||'<p class="quiet">Die Pegelreaktion ist gerade nicht verfügbar.</p>'}
  <div class="plotlinks"><a href="#stundenwerte">Stundenwerte anzeigen ↓</a><a href="/rain-events">Alle Regenereignisse →</a></div>
 </section>`;
}

export function historyGraphic(v,outlook,fallback=''){
 if(!v)return '<section id="verlauf"><h2>Grafik</h2>Das Archiv konnte nicht geladen werden. <a href="/analyse">Erneut versuchen</a></section>'+reactionSection(null,fallback);
 const {start,end,mode,latest,event,picked}=v;
 const ref=mode==='event'&&event.ref;
 const latestTarget=latest?eventLink(latest):null;
 const amount=ref?event.original.rain:event?.rain?.mm;
 const label=mode==='day'?longFmt.format(start):mode==='event'?
  (ref?'Feste Referenz':'Regenphase')+' · '+mm(amount)+(ref||event.rain?.partial?' *':''):v.hourly.length+' Stundenwerte';
 const total=picked?mm(picked.rain?.mm)+(picked.rain?.partial?' *':'')+' am Haus':null;
 const until=Math.min(end,v.now,ref?Math.min(event.stop,event.original.asOf):Infinity);
 const subtitle=mode==='day'?total+' · '+(picked.gauge?'Pegel min. / max. '+levelRange(picked.gauge)+(picked.gauge.gap?' *':''):'keine Pegelwerte'):
  (mode==='event'?longFmt.format(start):day(start))+' '+time(start)+' – '+point(until,start)+' Uhr';
 return `<section id="verlauf"><span id="grafik"></span>
 <div class="spread"><h2>Grafik</h2>
  <div class="switch"><a href="${mode==='recent'?'#regen':'/analyse#verlauf'}">${mode==='recent'?'Zeitraum ↑':'Aktuell'}</a>
  ${latestTarget?`<a href="${latestTarget}" ${mode==='event'&&event.start===latest.start?'aria-current="page"':''}>${latest.ref?'Referenz':'Letzter Regen'}</a>`:''}
  <a href="#archiv" ${mode==='day'?'aria-current="page"':''}>Tag wählen</a></div>
 </div>
 <div class="subline"><b>${label}</b><span>${subtitle}</span></div>
 ${picked?.peak?`<small>Stärkste vollständig erfasste Stunde · ${slotTitle(picked.peak.t)} Uhr · ${mm(picked.peak.mm)}</small>`:''}
 ${ref?'<small>* Erste Aufzeichnung mit Lücken. '+(event.original.approx?'Pegel und Uhrzeiten sind Näherungswerte. ':'')+'Diese Werte fließen nicht in die Tagessummen ein.</small>':mode==='event'&&event.rain?.partial?'<small>* Die Regenmenge ist unvollständig.</small>':''}
 ${graph(v,outlook)}
 </section>
 ${reactionSection(v)}`;
}

export function dayArchive(v){
 if(!v?.days?.length)return '<section id="archiv"><h2>Tagesarchiv</h2><p>Noch keine Tagesmessungen im Archiv.</p></section>';
 const max=Math.max(1,...v.days.map(d=>d.rain?.mm??0));
 const rows=v.days.map(d=>{
  const today=d.key===v.today,g=d.gauge,r=d.rain;
  const title=today?'Heute':weekFmt.format(d.start);
  const marker=r?.timing?'Aufteilung offen':r?.partial?'Lücken':today&&r?'bis jetzt':'';
  const coverage=finite(d.coverage)?`<small>${d.coverage} % erfasst</small>`:'';
  return `<a class="dayrow" href="${dayLink(d.key,v.last)}" ${v.selected===d.key?'aria-current="date"':''}>
   <span><b>${day(d.start)}</b><small>${title}</small></span>
   <span><b>${mm(r?.mm)}</b>${marker?'<small>'+marker+'</small>':''}
    ${coverage}${r?.mm>0?`<i style="width:${pct(100*r.mm/max)}"></i>`:''}</span>
   <span><b>${levelRange(g)}${g?.gap?' *':''}</b><small>${g?'Max. um '+time(g.peakAt):'Keine Werte'}</small></span><span aria-hidden="true">›</span>
  </a>`;
 }).join('');
 const pages=[[v.older,'‹ Älter'],[v.newer,'Neuer ›']].map(([d,title])=>d?`<a href="/analyse?bis=${d}#archiv">${title}</a>`:'<span></span>');
 return `<section id="archiv">
  <div class="spread"><h2>Tagesarchiv</h2><form action="/analyse#verlauf" method="get">
   <input type="date" name="tag" aria-label="Archivdatum" min="${v.first}" max="${v.today}" required value="${v.selected??v.last}"><button type="submit">Anzeigen</button>
  </form></div>
  <small>Wähle einen Tag für Grafik, Stundenwerte und die stärkste vollständig erfasste Regenstunde.</small>
  <div class="dayrow titles"><span>Tag</span><span>Regen</span><span>Pegel min. / max.</span><span></span></div>
  ${rows}
  <div class="paging">${pages[0]}<b>${day(v.days.at(-1).start)} – ${longFmt.format(v.days[0].start)}</b>${pages[1]}</div>
  <small>Messungen ab ${v.first.split('-').reverse().join('.')} · Ortszeit in Roquebrune. Die Prozentzahl zeigt, für welchen Teil des Tages Regenmessungen vorliegen. ${v.days.some(d=>d.gauge?.gap)?'* Pegelreihe mit Lücken. ':''}Fehlende Werte bleiben offen.</small>
 </section>`;
}
