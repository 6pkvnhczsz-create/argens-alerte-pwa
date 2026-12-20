const H=3600000;
const clock=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const number=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
const mm=v=>v==null?'–':number.format(v)+' mm';

export function amount(v){
 if(v?.timing)return mm(v.mm)+' (Aufteilung offen)';
 return v?.mm==null?'–':mm(v.mm)+(v.partial?' (Datenlücke)':'');
}
export function hourValue(t,b,now,end,stale){
 const running=t<=now&&now<t+H;
 if(!b)return running&&!stale?'läuft':'–';
 // Allow the next scheduled transfer to close the preceding hour.
 const closing=!running&&!stale&&end>=t&&end<t+H;
 const expected=running||closing?end-t:H;
 const missing=expected-b.ms-b.uncertainMs;
 const suffix=missing>0||(running&&stale)?'Datenlücke':b.uncertainMs?'Aufteilung offen':closing?'Abgleich läuft':running?'läuft':'';
 return mm(b.ms?b.mm:null)+(suffix?' ('+suffix+')':'');
}
export function timingNote(unassigned,start){
 const pending=unassigned.filter(u=>u.b>start);
 if(!pending.length)return '';
 const rows=pending.slice().reverse().map(u=>'<li><strong>'+mm(u.mm)+'</strong> zwischen '+clock.format(u.a)+' und '+clock.format(u.b)+
  (u.midnight?' · bei der Tagessumme dem späteren Tag zugeordnet':' · in der Tagessumme enthalten')+'</li>');
 return '<details style="margin:12px 0"><summary style="cursor:pointer">Regen über Stundengrenzen · '+pending.length+
  ' '+(pending.length===1?'Zeitraum':'Zeiträume')+'</summary><p>Diese Mengen sind gemessen. Die Tabelle zeigt je Stunde nur den eindeutig zugeordneten Anteil. Bei einem Tageswechsel zählt die gesamte unklar aufteilbare Menge zum späteren Kalendertag. Jede Summe, die den ganzen Zeitraum umfasst, zählt die Menge einmal.</p><ul>'+rows.join('')+'</ul></details>';
}
export function sources(stream,sync,rain,start,now){
 const readings=stream.filter(r=>r.today_mm!=null&&r.checked_at<=now);
 const recent=readings.filter(r=>r.checked_at>=start).length;
 const last=readings.at(-1)?.checked_at;
 const status=!sync?'Noch kein Abgleich':now-sync.checked_at>900000?'Abgleich überfällig':
  sync.status==='error'?'Abgleich fehlgeschlagen':sync.status==='catching_up'?'Ältere Messungen werden nachgeladen':
  !last?'Warte auf erste Messung':now-last>900000?'Keine aktuelle Meldung':'Aktuell';
 const backup=rain.at(-1);
 const backupText=!backup?'Noch keine Abfrage':now-backup.slot>900000?'Abfrage überfällig':
  backup.status==='ok'?'Zählerstand empfangen':'Kein frischer Zählerstand';
 return '<p><strong>Direktmessungen</strong> · '+status+' · '+recent+(recent===1?' Zählerstand':' Zählerstände')+' im gewählten Zeitraum'+
  (last?' · zuletzt '+clock.format(last):'')+'<br><strong>5-Minuten-Abfrage</strong> · '+backupText+
  (backup?' · '+clock.format(backup.slot):'')+'</p>';
}
