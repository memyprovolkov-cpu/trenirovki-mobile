import {cycles,current,offset,filled,libraryKey} from './model.js';

export const measures={
 repsMean:['Повторения за день','повт.'],
 volumeMean:['Объём за день, кг','кг'],
 minutesMean:['Минуты за день','мин'],
 distanceMean:['Дистанция за день, км','км'],
 practiceMean:['Практика за день, мин','мин'],
 attemptsMean:['Попытки за день','попыток'],
 setsMean:['Подходы за день','подх.'],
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

export function cycleAnalytics(state,block='',exercise=''){
 const list=cycles(state);
 const ranges=list.map(c=>Array.from({length:1+(Date.parse(c.end)-Date.parse(c.start))/86400000},(_,i)=>offset(c.start,i)));
 const plan=list.flatMap(current);
 const all=analytics(state,ranges.flat(),plan,block,exercise);
 const averages=['reps','volume','minutes','distance','practice','attempts','sets'];
 const weeks=list.map((c,index)=>{
  // Keep the selected exercise in the filter even in cycles where it is absent.
  const data=analytics(state,ranges[index],all.selected?[{...all.selected,active:true}]:[],block,exercise);
  const point={date:c.start,end:c.end,index,...data.summary};
  for(const metric of averages){
   const count=data.days.filter(d=>d[metric]!=null).length;
   point[metric+'Mean']=count?point[metric]/count:null;
  }
  return point;
 });
 const keys=all.keys.filter(k=>k!=='done').flatMap(k=>averages.includes(k)?[k,k+'Mean']:[k]);
 return {...all,weeks,keys,byCycle:true};
}

// One comparable result per exercise, condition and date. Result values come
// exclusively from saved sets. Ties keep the earliest date the best was reached.
function comparePoints(a,b){
 return a.value-b.value||(a.reps??0)-(b.reps??0);
}
function seriesResult(series){
 const points=[...series.dates.values()].sort((a,b)=>a.date.localeCompare(b.date));
 const last=points.at(-1),previous=points.at(-2);
 const best=points.reduce((a,b)=>comparePoints(a,b)>=0?a:b);
 if(best.value<=0)return null;
 let status='first';
 if(previous){
  const before=points.slice(0,-1).reduce((a,b)=>comparePoints(a,b)>=0?a:b);
  const diff=comparePoints(last,before);
  status=diff>0?'record':diff===0?'tie':'below';
 }
 return {kind:series.kind,condition:series.condition,interval:series.interval,last,previous,best,status,count:points.length};
}
export function personalRecords(diary,start,end,block='',exercise=''){
 const groups=new Map();
 for(const entry of Object.values(diary.entries)){
  const {snapshot:item,date,id}=entry;
  const key=libraryKey(item);
  if(date>end||item.block==='Разминка'||(block&&item.block!==block)||(exercise&&key!==exercise))continue;
  if(!groups.has(key))groups.set(key,{key,item,series:new Map()});
  const group=groups.get(key);
  function put(kind,condition,value,reps,interval=null){
   const seriesKey=kind+'|'+condition+'|'+interval;
   if(!group.series.has(seriesKey))group.series.set(seriesKey,{kind,condition,interval,dates:new Map()});
   const byDay=group.series.get(seriesKey).dates;
   const candidate={date,id,value,reps};
   const existing=byDay.get(date);
   if(!existing||comparePoints(candidate,existing)>0)byDay.set(date,candidate);
  }
  for(const [i,set] of entry.sets.entries()){
   const v=numericSet(set);
   if(item.block==='Стойка на руках'&&v.hold!==undefined)put('hold',null,v.hold);
   if(item.block==='Кардио'&&v.distance!==undefined){
    const time=v.minutes??null;
    if(time===null&&set.minutes?.trim())continue;
    // A single cardio exercise can rotate through several machines.
    put('distance',time,v.distance,undefined,i+1);
   }
   if(!Number.isInteger(v.reps))continue;
   if(item.block==='Силовая часть'){
    if(v.load===undefined&&set.load?.trim())continue;
    if(v.reps>0&&v.load>0)put('load',null,v.load,v.reps);
    put('reps',v.load??null,v.reps);
   }
   if(item.block==='Компрессия'&&!(v.height===undefined&&set.height?.trim())){
    put('compression',v.height??null,v.reps);
   }
  }
 }
 const priority={record:0,tie:1,below:2,first:3};
 const order=(a,b)=>priority[a.status]-priority[b.status]||b.last.date.localeCompare(a.last.date)||
  Number(b.kind==='load')-Number(a.kind==='load')||(a.interval??0)-(b.interval??0)||(b.condition??-Infinity)-(a.condition??-Infinity);
 const results=[];
 for(const group of groups.values()){
  const items=[...group.series.values()].map(seriesResult).filter(r=>r&&r.last.date>=start).sort(order);
  if(items.length)results.push({key:group.key,item:group.item,items});
 }
 return results.sort((a,b)=>order(a.items[0],b.items[0])||a.item.name.localeCompare(b.item.name,'ru'));
}
