export const days='Понедельник Вторник Среда Четверг Пятница Суббота Воскресенье'.split(' ');
export const metrics={
 'Разминка':[], 'Стойка на руках':['attempts','hold','practice'], 'Силовая часть':['reps','load'],
 'Компрессия':['reps','height'], 'Кардио':['minutes','distance','reps']
};
export const labels={attempts:'Попытки',hold:'Лучшее удержание, с',practice:'Практика, мин',reps:'Повторения',load:'Вес, кг',height:'Высота опоры, см',minutes:'Время, мин',distance:'Расстояние, км'};
export const properties={name:'Название',block:'Блок',sets:'Подходы',goal:'Повторения или цель',seconds:'Время работы, с',technique:'Техника',feeling:'Ощущения',active:'Включено'};
export const stamp=i=>new Date(Date.UTC(2026,11,7+i)).toISOString().slice(0,10);
export const filled=set=>Object.values(set).some(v=>v!=='' && v!=null);
export const current=s=>s.versions.at(-1).plan;
export function initial({plan=[],refs=[]}={}) {
 return {format:'trenirovki-1',cycle:[stamp(0),stamp(27)],versions:[{time:new Date().toISOString(),plan}],refs,entries:{},settings:{},handstandMeasurements:[]};
}
const isoDay = d => typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && offset(d,0)===d;
export function offset(start,n){
 return new Date(Date.parse(start)+n*86400000).toISOString().slice(0,10);
}
// Keep the existing cycle, its version history and every recorded result in place.
export function cycles(s){
 return [{start:s.cycle[0],end:s.cycle[1],versions:s.versions},
 ...Object.entries(s.settings.cycles||{}).sort(([a],[b])=>a.localeCompare(b))
 .map(([start,c])=>({start,end:offset(start,c.weeks*7-1),versions:c.versions}))];
}
export function weekItem(item,week){
 const {weekly,...base}=item;
 return {...base,...weekly?.[week]};
}
export function forDuration(plan,weeks){
 return structuredClone(plan).map(item=>{
  if(item.weekly){
   for(const week of Object.keys(item.weekly))if(Number(week)>weeks)delete item.weekly[week];
   if(!Object.keys(item.weekly).length)delete item.weekly;
  }
  return item;
 });
}
export function weekText(item){
 return Object.entries(item.weekly||{}).map(([week,fields])=>
  'Нед. '+week+' · '+['sets','goal','seconds'].filter(k=>Object.hasOwn(fields,k)).map(k=>properties[k]+' — '+(fields[k]||'нет')).join(', ')
 ).join(' / ');
}
export function addCycle(s,start,weeks,source){
 if(!isoDay(start)||new Date(start).getUTCDay()!==1||start<=cycles(s).at(-1).end||start>'9998-12-31')
  throw Error('Выберите понедельник после последнего цикла.');
 if(!Number.isInteger(weeks)||weeks<1||weeks>52)throw Error('Укажите от 1 до 52 недель.');
 const origin=cycles(s).find(c=>c.start===source);
 if(source&&!origin)throw Error('Выбранный цикл не найден.');
 const plan=origin?forDuration(current(origin),weeks):[];
 (s.settings.cycles??={})[start]={weeks,versions:[{time:new Date().toISOString(),plan}]};
}
export const libraryKey = item => item.block+'|'+item.name.trim().toLowerCase().replace(/\s+/g,' ');
export function library(s,selected){
 const result=new Map();
 const all=cycles(s);
 const preferred=all.find(c=>c.start===selected)||all.at(-1);
 for(const cycle of [preferred,...all.reverse()]){
  for(const item of current(cycle)){
   const key=libraryKey(item);
   if(!result.has(key))result.set(key,item);
  }
 }
 for(const [key,item] of Object.entries(s.settings.library||{}))result.set(key,item);
 return [...result.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru'));
}
export function safeLink(value){
 try {return new URL(value).protocol==='https:'}catch{return false}
}
export function history(s,id,date){
 const lower=offset(date,-14);
 const active=cycles(s).find(c=>c.start<=date&&date<=c.end)||s;
 const item=current(active).find(e=>e.id===id)||s.entries[date+'|'+id]?.snapshot;
 const matches=e=>item&&libraryKey(e)===libraryKey(item);
 const originals=s.versions[0].plan.filter(matches).map(e=>e.id);
 return [...s.refs,...Object.values(s.entries).filter(e=>e.done||e.sets.some(filled))]
 .filter(e=>(e.id===id||(e.snapshot?matches(e.snapshot):originals.includes(e.id)))&&e.date>=lower&&e.date<date).sort((a,b)=>a.date.localeCompare(b.date));
}
const nonempty=v=>typeof v==='string'&&v.trim()!=='';
export function readySet(set,block){
 if(!set)return false;
 const relevant=metrics[block].filter(k=>nonempty(set[k]));
 if(['Силовая часть','Компрессия'].includes(block)&&!nonempty(set.reps))return false;
 return relevant.length>0&&relevant.every(k=>/^-?\d+(?:[.,]\d+)?$/.test(set[k].trim()));
}
export function setCount(item,entry){
 return Math.max(1,Number(item.sets)||0,entry?.sets.length||0);
}
export function checkedSet(entry,i){
 return !!entry&&(entry.checked?.[i]??(entry.done&&filled(entry.sets[i]||{})));
}
export function changeCheck(entry,item,index){
 const total=setCount(item,entry);
 const checked={};
 for(let i=0;i<total;i++){
  const ready=readySet(entry.sets[i],item.block);
  if(index===i&&!ready)throw Error('Сначала введите результат подхода.');
  const mark=index==='all'?ready:index===i?!checkedSet(entry,i):checkedSet(entry,i);
  if(mark)checked[i]=true;
 }
 entry.checked=checked;
 entry.done=Object.keys(checked).length===total;
}
export function writeMetric(entry,i,k,value){
 while(entry.sets.length<=i)entry.sets.push({});
 const set=entry.sets[i];
 set[k]=value;
 if(k==='load'&&entry.pendingLoads)delete entry.pendingLoads[i];
 if(k==='reps'&&nonempty(value)&&!nonempty(set.load)&&nonempty(entry.pendingLoads?.[i])){
  set.load=entry.pendingLoads[i];
  delete entry.pendingLoads[i];
 }
 if(entry.checked?.[i]){
  delete entry.checked[i];
  entry.done=false;
 }
}
export function lastWorkout(state,item,date){
 const k=libraryKey(item);
 let last;
 for(const entry of Object.values(state.entries)){
  if(entry.date>=date||entry.date<last?.date||libraryKey(entry.snapshot)!==k)continue;
  if(!entry.sets.some(set=>readySet(set,item.block)))continue;
  if(entry.date!==last?.date||entry.id===item.id)last=entry;
 }
 return last;
}
export function suggestions(item,entry,previous,i){
 const source=previous?.sets[i],set=entry?.sets[i]||{};
 if(!source||entry?.done||checkedSet(entry,i)||!readySet(source,item.block))return {};
 return Object.fromEntries(metrics[item.block].filter(k=>!nonempty(set[k])&&nonempty(source[k])&&
  !(k==='load'&&entry?.pendingLoads?.[i])).map(k=>[k,source[k]]));
}
export function confirmSuggestions(entry,item,i,proposed){
 if(checkedSet(entry,i)||entry.done)throw Error('Подход уже отмечен. Обновите тренировку.');
 const set=entry.sets[i]||{};
 for(const [k,v] of Object.entries(proposed)){
  if(!metrics[item.block].includes(k)||nonempty(set[k])||k==='load'&&entry.pendingLoads?.[i])
   throw Error('Данные подхода изменились. Проверьте значения.');
  writeMetric(entry,i,k,v);
 }
 changeCheck(entry,item,i);
}
export function copyLoads(entry,item){
 let previous='',count=0;
 for(let i=0;i<setCount(item,entry);i++){
  const set=entry.sets[i];
  const value=set?.load||entry.pendingLoads?.[i];
  if(nonempty(value)){previous=value;continue}
  if(!previous||!(/^-?\d+(?:[.,]\d+)?$/.test(previous.trim())))continue;
  if(nonempty(set?.reps))writeMetric(entry,i,'load',previous);
  else (entry.pendingLoads??={})[i]=previous;
  count++;
 }
 return count;
}
export function removeExtraSet(entry,item,index){
 const minimum=Math.max(1,Number(item.sets)||0);
 if(!Number.isInteger(index)||index<minimum||index>=entry.sets.length)throw Error('Можно удалить только дополнительный подход.');
 entry.sets.splice(index,1);
 for(const field of ['checked','pendingLoads']){
  if(!entry[field])continue;
  const shifted={};
  for(const [key,value] of Object.entries(entry[field])){
   const i=Number(key);
   if(i!==index)shifted[i>index?i-1:i]=value;
  }
  entry[field]=shifted;
 }
 if(entry.checked)entry.done=entry.sets.every((set,i)=>entry.checked[i]===true);
 // Concurrent edits on another device must not be assigned to a shifted row.
 entry.setRevision=crypto.randomUUID();
}
export function differences(before,after){
 const result=[];
 for(const item of before)if(!after.some(e=>e.id===item.id))result.push(days[item.day]+' · '+item.name+' · Удалено');
 for(const item of after){
  const was=before.find(e=>e.id===item.id), prefix=days[item.day]+' · '+item.name+' · ';
  if(!was){result.push(prefix+'Добавлено');continue}
  if(was.day!==item.day)result.push(prefix+'День · '+days[was.day]+' → '+days[item.day]);
  for(const [key,label] of Object.entries(properties))if(was[key]!==item[key]){
   const display=v=>typeof v==='boolean'?(v?'Да':'Нет'):(v||'—');
   result.push(prefix+label+' · '+display(was[key])+' → '+display(item[key]));
  }
  if(weekText(was)!==weekText(item))result.push(prefix+'Нагрузка по неделям · '+(weekText(was)||'Базовая')+' → '+(weekText(item)||'Базовая'));
  const pos=(list)=>list.filter(e=>e.day===item.day).findIndex(e=>e.id===item.id)+1;
  if(pos(before)!==pos(after))result.push(prefix+'Порядок · '+pos(before)+' → '+pos(after));
 }
 return result;
}
const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validSet=s=>isObject(s)&&Object.entries(s).every(([k,v])=>Object.hasOwn(labels,k)&&typeof v==='string');
const validWeeks=map=>map===undefined||(isObject(map)&&Object.entries(map).every(([w,v])=>
 /^[1-9]\d?$/.test(w)&&Number(w)<=52&&isObject(v)&&Object.entries(v).every(([k,s])=>
 ['sets','goal','seconds'].includes(k)&&typeof s==='string'&&(k!=='sets'||/^[1-9]\d?$/.test(s)))));
const validItem=e=>isObject(e)&&validWeeks(e.weekly)&&typeof e.id==='string'&&/^[\w-]+$/.test(e.id)&&Number.isInteger(e.day)&&e.day>=0&&e.day<7&&Object.hasOwn(metrics,e.block)&&typeof e.active==='boolean'&&Object.keys(properties).filter(k=>k!=='active').every(k=>typeof e[k]==='string')&&(!e.sets||/^\d{1,2}$/.test(e.sets));
const validRows=(map,check)=>map===undefined||(isObject(map)&&Object.entries(map).every(([i,v])=>/^(0|[1-9]\d*)$/.test(i)&&check(v)));
export const validPlan=plan=>Array.isArray(plan)&&plan.every(validItem)&&new Set(plan.map(e=>e.id)).size===plan.length;
const validVersions=list=>Array.isArray(list)&&list.length>0&&list.every(v=>isObject(v)&&Number.isFinite(Date.parse(v.time))&&validPlan(v.plan));
const validLibrary=items=>isObject(items)&&Object.entries(items).every(([key,e])=>
 validItem(e)&&libraryKey(e)===key&&typeof e.alternative==='string'&&typeof e.link==='string'&&(!e.link||safeLink(e.link)));
export function validBackup(s){
 if(!isObject(s)||s.format!=='trenirovki-1'||JSON.stringify(s.cycle)!==JSON.stringify([stamp(0),stamp(27)])||
 !validVersions(s.versions)||!isObject(s.settings)||!Array.isArray(s.handstandMeasurements))return false;
 const templates=s.settings.templates??{};
 if(!isObject(templates)||!Object.entries(templates).every(([key,t])=>/^[a-f0-9-]{36}$/.test(key)&&isObject(t)&&typeof t.name==='string'&&validPlan(t.plan)))return false;
 const extra=s.settings.cycles??{};
 if(!isObject(extra)||!validLibrary(s.settings.library??{}))return false;
 if(!Object.entries(extra).every(([d,c])=>isoDay(d)&&d<='9998-12-31'&&new Date(d).getUTCDay()===1&&isObject(c)&&
  Number.isInteger(c.weeks)&&c.weeks>=1&&c.weeks<=52&&validVersions(c.versions)))return false;
 const ranges=cycles(s);
 if(ranges.some((c,i)=>i>0&&c.start<=ranges[i-1].end))return false;
 return Array.isArray(s.refs)&&s.refs.every(r=>isObject(r)&&typeof r.date==='string'&&[2,3].includes(r.week)&&typeof r.id==='string'&&Array.isArray(r.sets)&&r.sets.every(validSet))&&
 isObject(s.entries)&&Object.entries(s.entries).every(([key,e])=>isObject(e)&&key===e.date+'|'+e.id&&isoDay(e.date)&&ranges.some(c=>e.date>=c.start&&e.date<=c.end)&&
 (e.setRevision===undefined||typeof e.setRevision==='string')&&validRows(e.checked,v=>typeof v==='boolean')&&validRows(e.pendingLoads,v=>typeof v==='string')&&
 validItem(e.snapshot)&&e.id===e.snapshot.id&&typeof e.done==='boolean'&&typeof (e.note??'')==='string'&&Array.isArray(e.sets)&&e.sets.every(validSet));
}
export function database(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('trenirovki-v01',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('journal');
  req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
 });
}
export function transaction(db,edit){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('journal',edit?'readwrite':'readonly'),store=tx.objectStore('journal');
  let result,error;
  const get=store.get('state');
  get.onsuccess=()=>{try{result=edit?edit(get.result):get.result;if(edit)store.put(result,'state')}catch(e){error=e;tx.abort()}};
  tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(error||tx.error);tx.onerror=()=>reject(tx.error);
 });
}
