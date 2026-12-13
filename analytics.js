import {filled,libraryKey} from './model.js';

export const measures={
 sets:['Записанные подходы','подх.'],
 days:['Дни с результатами','дн.'],
 done:['Выполнено упражнений','упр.'],
 load:['Максимальный вес, кг','кг'],
 reps:['Всего повторений','повт.'],
 bestReps:['Максимум за подход','повт.'],
 volume:['Объём с весом, кг','кг'],
 hold:['Лучшее удержание, с','с'],
 attempts:['Попытки','попыток'],
 practice:['Практика, мин','мин'],
 height:['Высота опоры, см · макс.','см'],
 distance:['Расстояние, км','км'],
 minutes:['Время, мин','мин']
};
const byBlock={
 'Силовая часть':['load','reps','bestReps','volume'],
 'Стойка на руках':['hold','attempts','practice'],
 'Компрессия':['reps','bestReps','height'],
 'Кардио':['minutes','distance','reps']
};
function number(value){
 if(typeof value!=='string'||!/^[-−+]?\d+(?:[.,]\d+)?$/.test(value.trim()))return null;
 const n=Number(value.trim().replace(',','.').replace('−','-'));
 return Number.isFinite(n)?n:null;
}
function numericSet(set){
 return Object.fromEntries(Object.entries(set).map(([k,v])=>[k,number(v)])
  .filter(([k,v])=>v!==null&&(k==='load'||v>=0)));
}
const total=values=>values.length?values.reduce((sum,n)=>sum+n,0):null;
const peak=values=>values.length?Math.max(...values):null;
function summarize(rows){
 const sets=rows.flatMap(r=>r.values);
 const results=rows.filter(r=>r.done||r.values.length);
 const metric=k=>sets.map(s=>s[k]).filter(n=>n!==undefined);
 // Only a weight paired with actual repetitions in the same set qualifies.
 const weighted=sets.filter(s=>s.load!==undefined&&s.reps>0);
 const max=peak(weighted.map(s=>s.load));
 return {
  sets:sets.length||null,
  days:new Set(results.map(r=>r.date)).size||null,
  done:results.length?results.filter(r=>r.done).length:null,
  load:max,loadReps:peak(weighted.filter(s=>s.load===max).map(s=>s.reps)),
  reps:total(metric('reps')),bestReps:peak(metric('reps')),
  volume:total(weighted.filter(s=>s.load>=0).map(s=>s.reps*s.load)),
  hold:peak(metric('hold')),attempts:total(metric('attempts')),practice:total(metric('practice')),
  height:peak(metric('height')),distance:total(metric('distance')),minutes:total(metric('minutes'))
 };
}
export function analytics(diary,dates,plan,block='',exercise=''){
 const included=new Set(dates);
 const records=Object.values(diary.entries).filter(e=>included.has(e.date)&&(e.done||e.note||e.sets.some(filled)));
 const matches=item=>item.block!=='Разминка'&&(!block||item.block===block);
 const items=new Map();
 for(const item of [...plan.filter(i=>i.active),...records.map(r=>r.snapshot)]){
  if(matches(item))items.set(libraryKey(item),item);
 }
 const choices=[...items].sort((a,b)=>a[1].name.localeCompare(b[1].name,'ru'));
 const selected=items.get(exercise);
 const group=selected?.block||block;
 const rows=records.filter(e=>matches(e.snapshot)&&(!selected||libraryKey(e.snapshot)===exercise))
  .map(e=>({...e,values:e.sets.map(numericSet).filter(s=>Object.keys(s).length)}));
 const byDate=new Map();
 for(const r of rows){
  if(!byDate.has(r.date))byDate.set(r.date,[]);
  byDate.get(r.date).push(r);
 }
 const days=dates.filter(date=>byDate.has(date)).map(date=>{
  const entries=byDate.get(date);
  return {date,entries,...summarize(entries)};
 });
 const weeks=Array.from({length:dates.length/7},(_,i)=>{
  const datesInWeek=dates.slice(i*7,i*7+7);
  const entries=datesInWeek.flatMap(d=>byDate.get(d)||[]);
  return {date:datesInWeek[0],end:datesInWeek[6],index:i,...summarize(entries)};
 });
 const summary=summarize(rows);
 const specific=(byBlock[group]||[]).filter(k=>selected||!['load','bestReps','height'].includes(k));
 const keys=[...specific,'sets','done','days'];
 const exercises=new Set(rows.filter(r=>r.done||r.values.length).map(e=>libraryKey(e.snapshot))).size;
 return {choices,selected,group,keys,days,weeks,summary,exercises};
}
