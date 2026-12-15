import {current,cycles,offset,days,metrics,addCycle,weekItem,weekText,forDuration,validPlan,library,differences} from './model.js';
import {sameValue} from './sync-merge.js';
const lengthOf=c=>Math.round((Date.parse(c.end)-Date.parse(c.start)+86400000)/604800000);
export function createDraft(source,start=source.start,weeks=lengthOf(source),base=current(source)){
 const fresh=start!==source.start;
 return {start,weeks,fresh,version:fresh?0:source.versions.length,before:fresh?[]:structuredClone(current(source)),plan:forDuration(base,weeks)};
}
export function transfer(plan,ids,to,copy=false,before=''){
 const moved=plan.filter(e=>ids.includes(e.id)).map(e=>({...structuredClone(e),day:to,id:copy?crypto.randomUUID():e.id}));
 if(!copy&&ids.includes(before))return plan;
 const rest=plan.filter(e=>copy||!ids.includes(e.id));
 const index=rest.findIndex(e=>e.day===to&&e.id===before);
 rest.splice(index<0?rest.length:index,0,...moved);
 return rest;
}
export function applyDraft(s,d){
 if(!validPlan(d.plan)||!d.plan.some(e=>e.active))throw Error('Добавьте хотя бы одно активное упражнение.');
 const version={time:new Date().toISOString(),plan:structuredClone(d.plan),source:'builder'};
 if(d.fresh){
  addCycle(s,d.start,d.weeks,'');
  s.settings.cycles[d.start].versions=[version];
 }else{
  const c=cycles(s).find(c=>c.start===d.start);
  if(!c||lengthOf(c)!==d.weeks||c.versions.length!==d.version||!sameValue(current(c),d.before))
   throw Error('План изменился на другом устройстве. Сохраните черновик как шаблон и откройте актуальный план.');
  if(!differences(d.before,d.plan).length)throw Error('Нет изменений.');
  c.versions.push(version);
 }
}
export function createBuilder({getState,active,render,change,finish,modal,show,escape:x,options,summary,period,targetFields}){
 const key='training.builder.v1',blocks=Object.keys(metrics);
 let d,open=false,day=0,week=0,undo=[],redo=[],selection,items,drag,editing,busy=false;
 try{
  const data=JSON.parse(localStorage.getItem(key));
  if(data&&validPlan(data.plan)&&validPlan(data.before)&&Number.isInteger(data.weeks)&&data.weeks>=1&&data.weeks<=52&&/^\d{4}-\d\d-\d\d$/.test(data.start))d=data;
 }catch{}
 const btn=(act,title,value='',cls='',disabled=false)=>`<button type="button" class="${cls}" data-build="${act}" data-value="${x(value)}" ${disabled?'disabled':''}>${x(title)}</button>`;
 const range=()=>period({...d,end:offset(d.start,d.weeks*7-1)});
 const onDay=i=>d.plan.filter(e=>e.day===i);
 function save(next){
  localStorage.setItem(key,JSON.stringify(next));
  d=next;
 }
 function update(plan){
  if(!validPlan(plan))throw Error('Проверьте параметры упражнений.');
  const old=d.plan;
  save({...d,plan});
  undo=[...undo.slice(-29),old];redo=[];
  modal.close();render();
 }
 function reset(){
  localStorage.removeItem(key);d=null;open=false;undo=[];redo=[];week=day=0;modal.close();
 }
 function setup(){
  const all=cycles(getState()),start=offset(all.at(-1).end,1);
  const templates=Object.entries(getState().settings.templates||{});
  show(`<form id="buildStart"><h2>Конструктор программ</h2>
  <label>Программа<select name="mode">${options([['new','Новый цикл'],['current','Изменить выбранный цикл · '+period(active())]],'new')}</select></label>
  <fieldset id="buildDates"><label>Первый понедельник<input type="date" name="start" min="${start}" step="7" value="${start}" required></label>
  <label>Количество недель<input type="number" min="1" max="52" name="weeks" value="4" required></label></fieldset>
  <label>Взять за основу<select name="basis">${options([['','Чистый лист'],...templates.map(([id,t])=>[id,'Шаблон · '+t.name]),...all.map(c=>[c.start,period(c)])],active().start)}</select></label>
  <p class="muted">Изменения останутся в черновике на этом устройстве до подтверждения. Записи тренировок сохранятся.</p>
  <button class="primary">Создать черновик</button></form>
  ${templates.length?'<h3>Мои шаблоны</h3>'+templates.map(([id,t])=>`<div class="row">${x(t.name)}${btn('forget','Удалить',id)}</div>`).join(''):''}`);
 }
 function column(i){
  const list=onDay(i);
  return `<section data-drop="${i}" class="build-col ${i===day?'chosen':''}"><div class="row"><strong>${days[i]}</strong><small>${list.filter(e=>e.active).length}</small></div>
  ${btn('add','＋ Упражнение',i,'build-add',!!week)}
  ${list.length?btn('daycopy','Копировать день',i,'build-link',!!week):'<p class="muted">Отдых</p>'}
  ${blocks.map((b,n)=>{
   const group=list.filter(e=>e.block===b);
   return group.length?`<div class="build-group group-${n}">${btn('block',b+' ↗',i+'-'+n,'build-block',!!week)}
   ${group.map(e=>`<button class="build-item" data-build="edit" data-value="${e.id}" data-card="${e.id}" draggable="${!week}">
   <strong>${x(e.name)}</strong><small>${summary(weekItem(e,week))||'Без цели'}${e.active?'':' · Отключено'}</small>
   ${(week?e.weekly?.[week]:e.weekly)?'<small class="custom-load">'+(week?'Своя нагрузка':'Нед. '+Object.keys(e.weekly).join(', '))+'</small>':''}</button>`).join('')}</div>`:'';
  }).join('')}</section>`;
 }
 function html(){
  const count=d.plan.filter(e=>e.active);
  return `<div class="program-board"><section class="card">
   <div class="row">${btn('back','← К плану')}<small>Черновик на устройстве</small></div>
   <h2>${d.fresh?'Новый цикл':'Изменение цикла'}</h2><p>${range()} · ${new Set(count.map(e=>e.day)).size} дн. · ${count.length} упр.</p>
   <div class="build-bar"><select id="buildWeek" aria-label="Нагрузка по неделям">${options([[0,'Базовая неделя'],...Array.from({length:d.weeks},(_,i)=>[i+1,'Неделя '+(i+1)+' · '+offset(d.start,i*7).slice(5).split('-').reverse().join('.')])],week)}</select>
   ${btn('undo','Отменить','','',!undo.length)}${btn('redo','Вернуть','','',!redo.length)}${btn('template','В шаблоны')}${btn('discard','Удалить черновик')}${btn('preview','Проверить программу','','primary')}</div>
   <p class="muted">${week?'Выберите упражнение, чтобы изменить нагрузку только на этой неделе. Состав меняется в базовой неделе.':'Базовая неделя повторяется весь цикл. Выберите отдельную неделю для изменения нагрузки. Нажмите на название блока для переноса или копирования.'}</p>
   <div class="build-days">${days.map((name,i)=>btn('day',['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][i],i,day===i?'active':'')).join('')}</div>
   </section><div class="build-grid">${days.map((_,i)=>column(i)).join('')}</div></div>`;
 }
 function edit(e,from=''){
  editing=e;
  const group=onDay(e.day).filter(a=>a.block===e.block),pos=group.findIndex(a=>a.id===e.id);
  if(!e.id)items=library(getState(),active().start);
  show(`<form id="buildEdit"><h2>${week?'Неделя '+week:e.id?'Изменить упражнение':'Добавить упражнение'}</h2>
  ${week?`<strong>${x(e.name)}</strong><p>Базовая нагрузка · ${summary(e)}</p>`:`
  ${e.id?'':`<label>Из библиотеки<select id="buildLibrary">${options([['','Новое упражнение'],...items.map((a,i)=>[i,a.name+' · '+a.block])],from)}</select></label>`}
  <label>Название<input name="name" required value="${x(e.name)}"></label>
  <label>Блок<select name="block">${options(blocks.map(b=>[b,b]),e.block)}</select></label>
  <label>Техника<textarea name="technique">${x(e.technique)}</textarea></label>
  <label><input type="checkbox" name="active" ${e.active?'checked':''}> Включено</label>`}
  ${targetFields(weekItem(e,week))}
  <div class="actions"><button class="primary">Сохранить в черновике</button>${week&&e.weekly?.[week]?btn('restore','Как в базовой неделе'):''}</div></form>
  ${!week&&e.id?`<p class="muted">${x(weekText(e))}</p><div class="actions">${btn('up','↑ Выше','','',pos<=0)}${btn('down','↓ Ниже','','',pos>=group.length-1)}${btn('move','Перенести или копировать')}${btn('remove','Удалить')}</div>`:''}`);
 }
 function move(list,onlyCopy=false){
  selection=list.map(e=>e.id);
  show(`<form id="buildMove"><h2>${onlyCopy?'Копировать день':'Перенести или копировать'}</h2>
  <p>${x(list.length===1?list[0].name:list.length+' упр.')} · ${days[list[0].day]}</p>
  <label>Куда<select name="to">${options(days.map((name,i)=>[i,name]),(list[0].day+1)%7)}</select></label>
  <p>Упражнения добавятся к существующим. Нагрузка по неделям сохранится.</p>
  <div class="actions"><button class="primary" value="copy">Копировать</button>${onlyCopy?'':'<button value="move">Перенести</button>'}</div></form>`);
 }
 function preview(){
  const changes=differences(d.before,d.plan);
  if(!changes.length||!d.plan.some(e=>e.active))throw Error('Для применения нужны изменения и хотя бы одно активное упражнение.');
  show(`<h2>Проверка программы</h2><p>${range()} · ${d.weeks} нед.</p>
   ${d.fresh?'':`<h3>Что изменится</h3>${changes.map(line=>`<p>${x(line)}</p>`).join('')}`}
   <h3>Итоговая неделя</h3>${days.map((name,i)=>`<h4>${name}</h4>`+(onDay(i).map(e=>`<p>${x(e.block)} · <b>${x(e.name)}</b> · ${summary(e)}${e.active?'':' · Отключено'}<br><small>${x(weekText(e))}</small></p>`).join('')||'Отдых')).join('')}
   <p>Записи тренировок сохранятся. ${d.fresh?'Появится отдельный цикл.':'Будет создана одна версия плана.'}</p>
   <div class="actions">${btn('cancel','Вернуться к черновику')}${btn('apply',d.fresh?'Создать цикл':'Применить изменения','','primary')}</div>`);
 }
 function saveEdit(data,restore=false){
  const e={...editing};
  if(week){
   const weekly={...e.weekly};
   delete weekly[week];
   if(!restore)for(const k of ['sets','goal','seconds'])if(data[k]!==e[k])(weekly[week]??={})[k]=data[k];
   if(Object.keys(weekly).length)e.weekly=weekly;else delete e.weekly;
  }else{
   Object.assign(e,data,{name:data.name.trim(),active:!!data.active});
   if(!e.name)throw Error('Укажите название.');
  }
  update(e.id?d.plan.map(a=>a.id===e.id?e:a):[...d.plan,{...e,id:crypto.randomUUID()}]);
 }
 const empty=i=>({day:i,name:'',block:blocks[2],sets:'1',goal:'',seconds:'',technique:'',feeling:'',active:true});
 document.addEventListener('change',ev=>{
  const el=ev.target;
  if(el.form?.id==='buildStart'&&el.name==='mode'){
   const dates=document.getElementById('buildDates');
   dates.disabled=dates.hidden=el.value==='current';
  }
  if(el.id==='buildLibrary'){
   const a=items[el.value],e=empty(editing.day);
   if(a)for(const k of ['name','block','sets','goal','seconds','technique'])e[k]=a[k]??'';
   edit(e,el.value);
  }
  if(el.id==='buildWeek'){week=+el.value;render()}
 });
 document.addEventListener('submit',async ev=>{
  const form=ev.target;
  if(!['buildStart','buildEdit','buildMove','buildTemplate'].includes(form.id))return;
  ev.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  try{
   if(form.id==='buildStart'){
    const s=getState(),c=active(),fresh=data.mode==='new';
    if(fresh)addCycle(structuredClone(s),data.start,+data.weeks,'');
    const basis=cycles(s).find(t=>t.start===data.basis);
    const plan=basis?current(basis):s.settings.templates?.[data.basis]?.plan;
    if(data.basis&&!plan)throw Error('Основа недоступна. Откройте конструктор снова.');
    // Replacing a cycle must never reassign existing diary entries to unrelated items.
    const base=!fresh&&data.basis!==c.start?(plan||[]).map(e=>({...e,id:crypto.randomUUID()})):plan||[];
    save(createDraft(c,fresh?data.start:c.start,fresh?+data.weeks:lengthOf(c),base));
    open=true;modal.close();render();window.scrollTo(0,0);
   }else if(form.id==='buildEdit')saveEdit(data);
   else if(form.id==='buildMove'){
    day=+data.to;
    update(transfer(d.plan,selection,day,ev.submitter?.value!=='move'));
   }else{
    const name=data.name.trim();
    if(!name)throw Error('Укажите имя шаблона.');
    const plan=structuredClone(d.plan);
    ev.submitter.disabled=true;
    await change(s=>{(s.settings.templates??={})[crypto.randomUUID()]={name,plan}});
    modal.close();
   }
  }catch(err){alert(err.message)}finally{if(ev.submitter)ev.submitter.disabled=false}
 });
 document.addEventListener('click',async ev=>{
  const button=ev.target.closest('[data-build]');
  if(!button||busy)return;
  const {build:act,value:v}=button.dataset;
  try{
   switch(act){
    case 'launch':if(!d)return setup();open=true;window.scrollTo(0,0);break;
    case 'back':open=false;break;
    case 'cancel':return modal.close();
    case 'day':day=+v;break;
    case 'add':return edit(empty(+v));
    case 'edit':return edit(d.plan.find(e=>e.id===v));
    case 'restore':return saveEdit({},true);
    case 'daycopy':return move(onDay(+v),true);
    case 'block':{
     const [i,n]=v.split('-').map(Number);
     return move(onDay(i).filter(e=>e.block===blocks[n]));
    }
    case 'move':return move([editing]);
    case 'remove':return update(d.plan.filter(e=>e.id!==editing.id));
    case 'up':case 'down':{
     const list=onDay(editing.day).filter(a=>a.block===editing.block),plan=[...d.plan];
     const i=plan.indexOf(editing),j=plan.indexOf(list[list.indexOf(editing)+(act==='up'?-1:1)]);
     [plan[i],plan[j]]=[plan[j],plan[i]];
     return update(plan);
    }
    case 'undo':case 'redo':{
     const [from,to]=act==='undo'?[undo,redo]:[redo,undo],old=d.plan;
     save({...d,plan:from.at(-1)});
     from.pop();to.push(old);break;
    }
    case 'template':return show('<form id="buildTemplate"><h2>Сохранить шаблон</h2><label>Название<input name="name" required maxlength="100"></label><p>Только программа и нагрузка по неделям, без результатов тренировок.</p><button class="primary">Сохранить шаблон</button></form>');
    case 'forget':
     if(confirm('Удалить шаблон? Созданные циклы сохранятся.')){
      await change(s=>{delete s.settings.templates?.[v]},false);setup();
     }
     return;
    case 'discard':if(!confirm('Удалить черновик с этого устройства?'))return;reset();break;
    case 'preview':return preview();
    case 'apply':{
     const start=d.start;
     busy=true;
     await change(s=>applyDraft(s,d),false);
     reset();return finish(start);
    }
   }
   render();
  }catch(err){alert(err.message)}finally{busy=false}
 });
 document.addEventListener('dragstart',ev=>{
  if(week)return;
  drag=ev.target.closest('[data-card]')?.dataset.card;
  if(drag)ev.dataTransfer.setData('text/plain',drag);
 });
 document.addEventListener('dragend',()=>{drag=null});
 document.addEventListener('dragover',ev=>{if(drag&&ev.target.closest('[data-drop]'))ev.preventDefault()});
 document.addEventListener('drop',ev=>{
  const col=ev.target.closest('[data-drop]');
  if(!col||!drag)return;
  ev.preventDefault();
  try{update(transfer(d.plan,[drag],+col.dataset.drop,ev.ctrlKey,ev.target.closest('[data-card]')?.dataset.card))}
  catch(err){alert(err.message)}finally{drag=null}
 });
 return {get open(){return open},get hasDraft(){return !!d},html,leave(){open=false}};
}
