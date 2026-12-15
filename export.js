import {instructions} from './exchange.js';
import {days,labels,cycles,current,filled,weekText} from './model.js';
const textSet=set=>Object.entries(set).filter(([,v])=>v!=='').map(([key,v])=>labels[key]+' = '+v).join(' · ');
const target=e=>[e.sets&&e.sets+' подх.',e.goal,e.seconds&&e.seconds+' с'].filter(Boolean).join(' · ')||'без цели';
const line=s=>String(s).replace(/\s+/g,' ').trim();

export function report(s,from,to,notes=false,exchange=false){
 const all=cycles(s);
 if(!from||!to||from>to||from<all[0].start||to>all.at(-1).end)throw Error('Проверьте начало и конец периода.');
 const records=Object.values(s.entries).filter(e=>e.date>=from&&e.date<=to&&(e.done||e.sets.some(filled)||(notes&&e.note)))
 .sort((a,b)=>a.date.localeCompare(b.date));
 const results=records.filter(e=>e.done||e.sets.some(filled));
 const lines=['# Тренировки · '+from+' — '+to,
 'Сопоставь программу и фактические результаты. Отметь динамику по сопоставимым подходам и вопросы, которые стоит уточнить. Пропущенные значения неизвестны.',
 '',`Дней с результатами — ${new Set(results.map(e=>e.date)).size}. Записано подходов — ${results.reduce((n,e)=>n+e.sets.filter(filled).length,0)}.`,
 '', '## План на момент выгрузки'];
 const covered=all.filter(c=>c.start<=to&&c.end>=from);
 const shared=exchange&&covered.length===1;
 for(const c of covered){
  lines.push('',`### Цикл ${c.start} — ${c.end} · версия ${c.versions.length}`);
  for(let day=0;day<7;day++){
   const items=current(c).filter(e=>(shared||e.active)&&e.day===day);
   if(!items.length)continue;
   lines.push('',days[day]);
   for(const e of items)lines.push(`- ${shared?'[p'+(current(c).indexOf(e)+1)+'] '+(e.active?'':'(отключено) '):''}${e.block} · ${line(e.name)} — ${line(target(e))}`+
    (e.weekly?' · '+line(weekText(e)):'')+
    (notes?[e.technique,e.feeling].filter(Boolean).map(n=>' · '+line(n)).join(''):''));
  }
 }
 lines.push('','## Дневник');
 if(!records.length)lines.push('В выбранном периоде записей нет.');
 const groups=new Map();
 let date;
 for(const e of records){
  if(e.date!==date){date=e.date;lines.push('','### '+date)}
  const title=e.snapshot.block+' · '+line(e.snapshot.name);
  lines.push(`- ${title} · ${e.done?'выполнено':'без отметки'} · цель при записи — ${line(target(e.snapshot))}`);
  e.sets.forEach((v,i)=>{if(filled(v))lines.push(`  - ${i+1}) ${line(textSet(v))}`)});
  if(notes&&e.note)lines.push('  - Заметка · '+line(e.note));
  const sets=e.sets.filter(filled);
  if(!sets.length)continue;
  if(!groups.has(title))groups.set(title,new Map());
  const byDay=groups.get(title);
  byDay.set(date,(byDay.get(date)||[]).concat(sets));
 }
 const repeated=[...groups].filter(([,g])=>g.size>1);
 if(repeated.length)lines.push('','## Динамика · первая и последняя даты');
 for(const [name,byDay] of repeated){
  const pair=[...byDay];
  lines.push('- '+name);
  for(const [date,sets] of [pair[0],pair.at(-1)])
   lines.push(`  - ${date} · ${sets.map(v=>line(textSet(v))).join(' / ')}`);
 }
 if(shared)lines.push('',instructions(covered[0]));
 return lines.join('\n');
}
export function download(a,data,extension,period){
 if(a.href)URL.revokeObjectURL(a.href);
 const url=URL.createObjectURL(new Blob([data],{type:extension==='json'?'application/json':'text/plain;charset=utf-8'}));
 a.href=url;
 a.download='Тренировки-'+(period||new Date().toISOString().slice(0,10))+'.'+extension;
}
