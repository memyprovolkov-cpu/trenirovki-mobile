import {days,metrics,labels,properties,current,stamp,filled,initial,validBackup,history,differences,database,transaction} from './model.js';
import {download,csv,xlsx} from './export.js';
import {syncConfig} from './sync-config.js';
import {createSync} from './sync.js';
import {diaryData,sameValue} from './sync-merge.js';
const $=q=>document.querySelector(q), view=$('#view'), modal=$('#modal'), status=$('#status');
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(title,act,value='',cls='')=>`<button data-act="${act}" data-value="${escape(value)}" class="${cls}">${escape(title)}</button>`;
const options=(pairs,selected)=>pairs.map(([value,title])=>`<option value="${escape(value)}" ${String(value)===String(selected)?'selected':''}>${escape(title)}</option>`).join('');
const tabs=['Тренировка','Прогресс','План','Сравнение','Журнал'], blocks=Object.keys(metrics);
const dates=Array.from({length:28},(_,i)=>stamp(i));
const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
let index=Math.max(0,dates.indexOf(today)),tab=0,editDay=index%7,filterBlock='',filterExercise='',compareA,compareB,comparison='prev';
let state,db,offline=false,drag,editBaseline;
let sync,syncStatus,pendingRedraw=false;
const openBlocks=new Set(['Силовая часть']);
const dateLabel=date=>new Date(date+'T12:00:00').toLocaleDateString('ru',{day:'numeric',month:'long'});
const short=date=>date.slice(8)+'.'+date.slice(5,7);
const version=i=>'v'+String(i+1).padStart(2,'0');
const key=(date,id)=>date+'|'+id;
const statusText=()=>{status.textContent='Сохранено на устройстве'+(offline?' · Доступно без интернета':'')};
function fail(error){status.textContent='Ошибка · '+error.message;console.error(error)}
async function change(mutator,redraw=true){
 state=await transaction(db,s=>{mutator(s);return s});statusText();if(redraw)render();
 sync?.schedule();
}
function editPlan(fn){return change(s=>{
 const before=current(s),plan=structuredClone(before);fn(plan);
 if(JSON.stringify(plan)!==JSON.stringify(before))s.versions.push({time:new Date().toISOString(),plan});
})}
function summary(e){return [e.sets&&e.sets+' подх.',e.goal,e.seconds&&e.seconds+' с'].filter(Boolean).map(escape).join(' · ')}
function setText(set){return Object.entries(set).filter(([,v])=>v!=='').map(([k,v])=>escape(labels[k])+' · '+escape(v)).join(' / ')}
function reference(r){
 const values=r.sets.map((set,i)=>filled(set)?`${i+1}) ${setText(set)}`:'').filter(Boolean).join(' · ');
 return `<div>${short(r.date)}${r.week?' · Week'+r.week+' (условная дата)':''} — ${values||'Выполнено'}</div>`;
}
function exercise(e){
 let html=`<h3>${escape(e.name)}</h3><p>План · ${summary(e)||'—'}</p>${e.technique?`<p class="muted">${escape(e.technique)}</p>`:''}${e.feeling?`<p>${escape(e.feeling)}</p>`:''}`;
 if(e.sourceGoal && e.sourceGoal.replaceAll('–','-')!==String(e.goal).replaceAll('–','-') && e.sourceGoal!==e.seconds+' sec')
  html+=`<p class="muted">Цель в XLSX · ${escape(e.sourceGoal)}</p>`;
 if(e.block==='Разминка')return `<article>${html}</article>`;
 const date=dates[index],entry=state.entries[key(date,e.id)],past=history(state,e.id,date);
 html+=`<div class="ref">${past.length?'За предыдущие 14 дней'+past.map(reference).join(''):'Нет предыдущих записей за 14 дней'}</div>`;
 const count=Math.max(1,Number(e.sets)||0,entry?.sets.length||0);
 for(let i=0;i<count;i++){
  const set=entry?.sets[i]||{},fields=[...new Set([...metrics[e.block],...Object.keys(set)])];
  html+=`<p class="muted">Подход ${i+1}</p><div class="fields">${fields.map(k=>`<label>${labels[k]}<input inputmode="decimal" data-metric="${k}" data-set="${i}" value="${escape(set[k])}"></label>`).join('')}</div>`;
 }
 return `<article data-entry="${e.id}">${html}<div class="actions">${button('＋ Подход','set',e.id)}<label><input type="checkbox" data-done ${entry?.done?'checked':''}> Выполнено</label></div></article>`;
}
function workout(){
 const week=Math.floor(index/7),day=index%7,date=dates[index];
 let items=current(state).filter(e=>e.day===day&&e.active);
 for(const entry of Object.values(state.entries))if(entry.date===date&&!items.some(e=>e.id===entry.id))items.push(entry.snapshot);
 return `<section class="card"><label>Тренировочная неделя<select id="week">${options([0,1,2,3].map(w=>[w,`Неделя ${w+1} · ${short(dates[w*7])} — ${short(dates[w*7+6])}`]),week)}</select></label><div class="week">${days.map((d,i)=>`<button data-act="date" data-value="${week*7+i}" class="${i===day?'active':''}" aria-label="${d}"><b>${dates[week*7+i].slice(8)}</b><small>${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][i]}</small></button>`).join('')}</div></section><small class="kicker">НЕДЕЛЯ ${week+1} / 4</small><h2>${days[day]}, ${dateLabel(date)}</h2>`+
 (items.length?blocks.map(b=>{
 const group=items.filter(e=>e.block===b);if(!group.length)return '';
 return `<details data-group="${b}" ${openBlocks.has(b)?'open':''}><summary>${b}<span>${group.length} упр.</span></summary>${group.map(exercise).join('')}</details>`;
 }).join(''):'<section class="card">День отдыха</section>');
}
function progress(){
 const all=Object.values(state.entries).filter(e=>e.done||e.sets.some(filled));
 const group=all.filter(e=>!filterBlock||e.snapshot.block===filterBlock);
 const choices=[...new Set(group.map(e=>e.snapshot.name))].sort();
 const list=group.filter(e=>!filterExercise||e.snapshot.name===filterExercise);
 const activeDates=[...new Set(list.map(e=>e.date))].sort().reverse();
 const stats=[[activeDates.length,'Дней с записями'],[new Set(list.map(e=>e.snapshot.name)).size,'Упражнений с записями'],[list.reduce((n,e)=>n+e.sets.filter(filled).length,0),'Записано подходов']];
 return `<section class="card"><h2>Прогресс тренировок</h2><label>Блок<select id="filterBlock">${options([['','Все блоки'],...blocks.slice(1).map(b=>[b,b])],filterBlock)}</select></label><label>Упражнение<select id="filterExercise">${options([['','Все упражнения'],...choices.map(b=>[b,b])],filterExercise)}</select></label><div class="stats">${stats.map(([n,s])=>`<div><b>${n}</b>${s}</div>`).join('')}</div>`+
 activeDates.map(d=>`<div class="row group"><strong>${days[dates.indexOf(d)%7]}, ${dateLabel(d)}</strong>${button('Открыть день','jump',d)}</div>`+list.filter(e=>e.date===d).map(e=>`<article><small>${escape(e.snapshot.block)}</small><h3>${escape(e.snapshot.name)}</h3>${e.sets.map((set,i)=>filled(set)?`<p>Подход ${i+1} · ${setText(set)}</p>`:'').join('')}${e.done?'Выполнено':''}</article>`).join('')).join('')+(!list.length?'<p class="muted">Записей пока нет.</p>':'')+'</section>';
}
function planView(){
 const plan=current(state),items=plan.filter(e=>e.day===editDay);
 return `<section class="card"><h3>Тренировочные дни</h3><div class="strip">${days.map((d,i)=>plan.some(e=>e.day===i)||i===editDay?button(d,'editDay',i,i===editDay?'active':''):'').join('')}</div>${plan.some(e=>e.day===6)?'':button('＋ Добавить день','addDay')}</section><section class="card"><h3>Версия плана · ${version(state.versions.length-1)}</h3></section><section class="card"><div class="row"><div><small class="kicker">ТРЕНИРОВОЧНЫЙ ДЕНЬ</small><h2>${days[editDay]}</h2></div>${button('＋ Упражнение','new','','primary')}</div><p>Упражнений · ${items.length}</p>${items.map((e,i)=>`<div class="list" draggable="true" data-order="${e.id}"><strong>${escape(e.name)}</strong><p class="muted">${summary(e)}${e.active?'':' · Отключено'}</p><div class="controls">${button('Изменить','edit',e.id)}${i?button('↑','up',e.id):''}${i<items.length-1?button('↓','down',e.id):''}${button('Удалить','remove',e.id)}</div></div>`).join('')}</section>`;
}
function compare(){
 const last=state.versions.length-1,choices=state.versions.map((_,i)=>[i,version(i)]);
 const a=comparison==='base'?0:comparison==='prev'?Math.max(0,last-1):Math.min(compareA??0,last),b=comparison==='custom'?Math.min(compareB??last,last):last;
 const diff=differences(state.versions[a].plan,state.versions[b].plan);
 return `<section class="card"><h2>Сравнение версий</h2><label>Что сравнить<select id="comparison">${options([['prev','Предыдущая и текущая версии'],['base','Исходная и текущая версии'],['custom','Выбрать версии']],comparison)}</select></label>${comparison==='custom'?`<div class="fields"><label>Из версии<select id="compareA">${options(choices,a)}</select></label><label>С версией<select id="compareB">${options(choices,b)}</select></label></div>`:''}<p>${version(a)} → ${version(b)}</p><hr>${diff.map(line=>`<p>${escape(line)}</p>`).join('')||'Изменений нет.'}</section>`;
}
function journal(){return `<section class="card"><h2>Журнал изменений</h2>${state.versions.map((v,i)=>`<article><h3>${version(i)} · ${new Date(v.time).toLocaleString('ru')}</h3>${i?differences(state.versions[i-1].plan,v.plan).map(l=>`<p>${escape(l)}</p>`).join(''):'Исходная программа'}</article>`).reverse().join('')}</section>`}
function render(){
 pendingRedraw=false;
 $('nav').innerHTML=tabs.map((t,i)=>`<button data-act="tab" data-value="${i}" aria-current="${i===tab}">${['▦','⌁','▤','◫','◴'][i]} ${t}</button>`).join('');
 view.innerHTML=[workout,progress,planView,compare,journal][tab]();
}
function show(html){$('#dialogBody').innerHTML=html;if(!modal.open)modal.showModal()}
function cloudState(updated){
 const changed=!sameValue(diaryData(state),diaryData(updated));
 state=updated;
 if(!changed)return;
 if(view.contains(document.activeElement)&&document.activeElement.matches('input,textarea')){
  pendingRedraw=true;
 }else render();
}
view.addEventListener('focusout',()=>setTimeout(()=>{
 if(pendingRedraw&&!view.contains(document.activeElement))render();
}));

function describeConflict({path,here,there}){
 const [section,record,part,set,field]=path;
 if(section==='entries'){
  const [date,id]=record.split('|');
  const name=state.entries[record]?.snapshot.name||current(state).find(item=>item.id===id)?.name||id;
  const suffix=part==='sets'&&set!==undefined?' · Подход '+(Number(set)+1)+(field?' · '+labels[field]:''):'';
  return date+' · '+name+suffix+(part==='done'?' · Выполнено':'');
 }
 return {
  versions:'План и журнал версий',refs:'Справочные результаты',settings:'Настройки',handstandMeasurements:'Замеры стойки'
 }[section] || JSON.stringify([here,there]);
}
function conflictValue(value){
 if(value===undefined||value==='')return 'Пусто';
 if(typeof value==='boolean')return value?'Да':'Нет';
 if(typeof value!=='object')return value;
 return JSON.stringify(value,null,2);
}
function showSync(){
 const {email,message,conflicts}=syncStatus;
 let body='<p id="syncMessage" role="status">'+escape(message)+'</p>';
 if(!email){
  body+='<p>После входа дневник будет сохранён в вашем облачном хранилище.</p><form id="syncLogin"><label>Электронная почта<input type="email" name="email" autocomplete="username" required></label><label>Пароль<input type="password" name="password" autocomplete="current-password" required></label><button class="primary">Войти</button></form>';
 }else{
  body+='<p>'+escape(email)+'</p>';
  if(conflicts.length){
   body+='<form id="syncConflicts">'+conflicts.map((item,i)=>`<fieldset><legend>${escape(describeConflict(item))}</legend><details><summary>На этом устройстве</summary><pre>${escape(conflictValue(item.here))}</pre></details><details><summary>В облаке</summary><pre>${escape(conflictValue(item.there))}</pre></details><label>Оставить<select name="choice${i}" required>${options([['','Выберите'],['local','На этом устройстве'],['cloud','В облаке']],'')}</select></label></fieldset>`).join('')+'<button class="primary">Сохранить выбор</button></form>';
  }else{
   body+='<div class="actions">'+button('Синхронизировать сейчас','syncNow')+button('Выйти','syncOut')+'</div>';
  }
 }
 show('<section id="syncPanel"><h2>Синхронизация</h2>'+body+'</section>');
}
function cloudStatus(next){
 const previous=syncStatus;
 syncStatus=next;
 const control=$('#syncControl');
 control.textContent=next.kind==='conflict'?'Разрешить расхождения':'Синхронизация';
 $('#syncNotice').textContent=next.message;
 if(!$('#syncPanel')||!modal.open)return;
 if(previous?.email!==next.email||!sameValue(previous?.conflicts,next.conflicts))showSync();
 else $('#syncMessage').textContent=next.message;
}
document.addEventListener('submit',async ev=>{
 const form=ev.target;
 if(!['syncLogin','syncConflicts'].includes(form.id))return;
 ev.preventDefault();
 const data=new FormData(form);
 const submit=form.querySelector('button');
 submit.disabled=true;
 try{
  if(form.id==='syncLogin')await sync.signIn(data.get('email').trim(),data.get('password'));
  else await sync.run(syncStatus.conflicts.map((item,i)=>({...item,side:data.get('choice'+i)})));
 }catch(error){
  $('#syncMessage').textContent=error.status===400||error.status===401?'Проверьте почту и пароль.':error.message;
 }finally{submit.disabled=false}
});
function editor(item){
 editBaseline=structuredClone(item);
 show(`<form id="editor"><h2>${item.id?'Редактирование':'Новое упражнение'}</h2><label>Название<input name="name" required value="${escape(item.name)}"></label><label>Тренировочный блок<select name="block">${options(blocks.map(b=>[b,b]),item.block)}</select></label>${['sets','goal','seconds'].map(k=>`<label>${properties[k]}<input name="${k}" ${k==='sets'?'type="number" min="1" max="99"':''} value="${escape(item[k])}"></label>`).join('')}${['technique','feeling'].map(k=>`<label>${properties[k]}<textarea name="${k}">${escape(item[k])}</textarea></label>`).join('')}<label><input name="active" type="checkbox" ${item.active?'checked':''}> Включено в программу</label><button class="primary">Сохранить</button></form>`);
}
document.addEventListener('submit',async ev=>{
 if(ev.target.id!=='editor')return;ev.preventDefault();
 const form=new FormData(ev.target),base=editBaseline;
 const item={...base,...Object.fromEntries(form),active:form.has('active'),name:form.get('name').trim(),id:base.id||crypto.randomUUID()};
 if(!item.name)return;
 try{await editPlan(plan=>{
 const i=plan.findIndex(e=>e.id===base.id);
 if(base.id && JSON.stringify(plan[i])!==JSON.stringify(base))throw Error('Упражнение изменено в другой вкладке. Откройте его снова.');
 if(i<0)plan.push(item);else plan[i]=item;
 });modal.close()}catch(e){fail(e)}
});
function record(id,transform,redraw=true){
 const date=dates[index],snapshot=current(state).find(e=>e.id===id)||state.entries[key(date,id)]?.snapshot;
 return change(s=>{
 const k=key(date,id),entry=s.entries[k]??={id,date,snapshot:structuredClone(snapshot),done:false,sets:[]};
 transform(entry,snapshot);
 },redraw);
}
function reorder(id,target){return editPlan(plan=>{
 const i=plan.findIndex(e=>e.id===id),j=plan.findIndex(e=>e.id===target);
 if(i>=0&&j>=0&&plan[i].day===plan[j].day)plan.splice(j,0,plan.splice(i,1)[0]);
})}
document.addEventListener('dragstart',e=>{drag=e.target.closest('[data-order]')?.dataset.order});
document.addEventListener('dragover',e=>{if(drag)e.preventDefault()});
document.addEventListener('drop',e=>{e.preventDefault();const dest=e.target.closest('[data-order]')?.dataset.order;if(drag&&dest)reorder(drag,dest).catch(fail);drag=null});
view.addEventListener('toggle',e=>{const b=e.target.dataset.group;if(b&&e.target.isConnected){if(e.target.open)openBlocks.add(b);else openBlocks.delete(b)}},true);
document.addEventListener('input',e=>{
 const field=e.target;if(!field.dataset.metric)return;
 const i=Number(field.dataset.set),k=field.dataset.metric,v=field.value;
 record(field.closest('article').dataset.entry,entry=>{while(entry.sets.length<=i)entry.sets.push({});entry.sets[i][k]=v},false).catch(fail);
});
document.addEventListener('change',async e=>{try{
 const el=e.target,v=el.value;
 if(el.hasAttribute('data-done')){const checked=el.checked;await record(el.closest('article').dataset.entry,entry=>{entry.done=checked},false);return}
 if(el.id==='restore'){
  if(!el.files.length)return;
  const data=JSON.parse(await el.files[0].text());if(!validBackup(data))throw Error('Файл не является резервной копией этого цикла.');
  const question=syncStatus?.email?'Заменить дневник резервной копией и применить изменения при синхронизации?':'Заменить дневник на этом устройстве данными резервной копии?';
  if(!confirm(question))return;
  state=await transaction(db,s=>({...diaryData(data),sync:s.sync}));
  compareA=compareB=undefined;comparison='prev';filterBlock=filterExercise='';modal.close();render();statusText();sync?.schedule();return;
 }
 switch(el.id){
 case 'week':index=Number(v)*7+index%7;break;
 case 'filterBlock':filterBlock=v;filterExercise='';break;
 case 'filterExercise':filterExercise=v;break;
 case 'comparison':comparison=v;break;
 case 'compareA':compareA=Number(v);break;
 case 'compareB':compareB=Number(v);break;
 default:return;
 }render()
 }catch(err){fail(err);if(modal.open)alert(err.message)}});
$('#close').onclick=()=>modal.close();
$('#backup').onclick=()=>show(`<h2>Скачать таблицу</h2><div class="actions">${button('Excel (.xlsx)','xlsx')}${button('CSV','csv')}${button('Резервная копия JSON','json')}${sync?button('Синхронизация','syncOpen'):''}</div><hr><label>Восстановить из копии JSON<input type="file" id="restore" accept=".json,application/json"></label>`);
document.addEventListener('click',async e=>{const b=e.target.closest('[data-act]');if(!b)return;
 const {act,value}=b.dataset;
 try{switch(act){
 case 'tab':tab=Number(value);render();$('nav [aria-current=true]').scrollIntoView({block:'nearest',inline:'nearest'});return;
 case 'jump':tab=0;index=dates.indexOf(value);break;
 case 'date':index=Number(value);break;
 case 'editDay':editDay=Number(value);break;
 case 'addDay':editDay=6;editor({day:6,active:true,block:'Силовая часть',sets:'1'});return;
 case 'new':editor({day:editDay,active:true,block:'Силовая часть',sets:'1'});return;
 case 'edit':editor(current(state).find(e=>e.id===value));return;
 case 'set':await record(value,(entry,item)=>{while(entry.sets.length<Math.max(1,Number(item.sets)))entry.sets.push({});entry.sets.push({})});return;
 case 'remove':if(confirm('Удалить упражнение из плана? Записанные результаты сохранятся.'))await editPlan(p=>{const i=p.findIndex(e=>e.id===value);if(i>=0)p.splice(i,1)});return;
 case 'up':case 'down':{const list=current(state).filter(e=>e.day===editDay),i=list.findIndex(e=>e.id===value);await reorder(value,list[i+(act==='up'?-1:1)].id);return}
 case 'syncOpen':showSync();return;
 case 'syncNow':await sync.run();return;
 case 'syncOut':await sync.signOut();return;
 case 'xlsx':case 'csv':case 'json':{const fresh=await transaction(db);download(act==='xlsx'?xlsx(fresh):act==='csv'?csv(fresh):JSON.stringify(diaryData(fresh),null,2),act);return}
 }render()}catch(err){fail(err)}
});
async function start(){
 db=await database();state=await transaction(db);
 if(!state){
  const res=await fetch('./private/seed.json');if(!res.ok&&res.status!==404)throw Error('Не удалось загрузить исходный план.');
  const seed=res.ok?await res.json():undefined;
  state=await transaction(db,s=>s||initial(seed));
 }
 render();statusText();
 if(syncConfig){
  status.insertAdjacentHTML('afterend','<section class="actions"><button id="syncControl" data-act="syncOpen">Синхронизация</button><span id="syncNotice" class="muted" role="status"></span></section>');
  sync=createSync(syncConfig,db,{onState:cloudState,onStatus:cloudStatus});
  sync.start();
 }
 if('serviceWorker' in navigator){await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;offline=true;statusText()}
}
start().catch(fail);
