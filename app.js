import {createBuilder} from './builder.js';
import {parseProposal,applyProposal} from './exchange.js';
import {cycleAnalytics,analytics,measures,personalRecords} from './analytics.js';
import {lastWorkout,suggestions,confirmSuggestions,weekItem,weekText,removeExtraSet,checkedSet,changeCheck,setCount,readySet,writeMetric,copyLoads,days,metrics,labels,properties,current,cycles,offset,addCycle,library,libraryKey,safeLink,filled,initial,validBackup,history,differences,database,transaction} from './model.js';
import {download,report} from './export.js';
import {syncConfig} from './sync-config.js';
import {createSync} from './sync.js';
import {diaryData,sameValue} from './sync-merge.js';
const $=q=>document.querySelector(q), view=$('#view'), modal=$('#modal'), status=$('#status');
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(title,act,value='',cls='')=>`<button type="button" data-act="${act}" data-value="${escape(value)}" class="${cls}">${escape(title)}</button>`;
const options=(pairs,selected)=>pairs.map(([value,title])=>`<option value="${escape(value)}" ${String(value)===String(selected)?'selected':''}>${escape(title)}</option>`).join('');
const tabs=['Тренировка','Прогресс','План','Библиотека','Сравнение','Журнал'], blocks=Object.keys(metrics);
let dates=[];
const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
let index=0,tab=0,editDay=0,filterBlock='',filterExercise='',compareA,compareB,comparison='prev';
let state,db,offline=false,drag,editBaseline;
let sync,syncStatus,pendingRedraw=false;
const weekdays=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const icons=[
 'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16',
 'M3 3v17h18M6 15l4-5 4 3 6-8',
 'M3 4h18v16H3z M3 9h18M3 14h18M9 9v11',
 'M12 6C8 3 5 4 2 4v15c3 0 6-1 10 2 4-3 7-2 10-2V4c-3 0-6-1-10 2v15'
];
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
let selected='',search='',libraryBlock='',pendingLibrary,editingCycle,quick;
const active=(s=state)=>cycles(s).find(c=>c.start===selected)||cycles(s)[0];
const planNow=()=>current(active());
const period=c=>c.start.split('-').reverse().join('.')+' — '+c.end.split('-').reverse().join('.');
function selectCycle(start){
 const list=cycles(state);
 const c=list.find(c=>c.start===start)||list.find(c=>today>=c.start&&today<=c.end)||list.at(-1);
 selected=c.start;
 measure=filterBlock=filterExercise='';weekA=weekB=undefined;resolution='day';
 dates=Array.from({length:1+(Date.parse(c.end)-Date.parse(c.start))/86400000},(_,i)=>offset(selected,i));
 index=Math.max(0,dates.indexOf(today));editDay=index%7;
 comparison='prev';compareA=compareB=undefined;
}
function cycleSelect(){
 return `<label>Цикл<select id="cycle">${options(cycles(state).map(c=>[c.start,period(c)]),selected)}</select></label>`;
}
function newCycle(){
 const first=offset(cycles(state).at(-1).end,1);
 show(`<form id="newCycle"><h2>Новый цикл</h2>
  <label>Начало · понедельник<input name="start" type="date" min="${first}" step="7" value="${first}" required></label>
  <label>Недель<input name="weeks" type="number" min="1" max="52" required value="4"></label>
  <label>Основа плана<select name="source">${options([...cycles(state).map(c=>[c.start,period(c)]),['','Пустая неделя']],selected)}</select></label>
  <p class="muted">Перенесётся последняя версия плана. Новые дни будут без результатов.</p>
  <button class="primary">Создать цикл</button></form>`);
}
function libraryView(){
 return `<div class="layout"><aside class="card"><small class="kicker">УПРАЖНЕНИЯ</small><h2>Библиотека</h2>
 <label>Поиск<input id="search" type="search" value="${escape(search)}" placeholder="Название или замена"></label>
 <label>Блок<select id="libraryBlock">${options([['','Все блоки'],...blocks.map(b=>[b,b])],libraryBlock)}</select></label>
 ${cycleSelect()}<label>Добавлять в план на<select id="targetDay">${options(days.map((d,i)=>[i,d]),editDay)}</select></label>
 ${button('＋ Новая карточка','createCard','','primary')}</aside><section id="catalog">${cards()}</section></div>`;
}
function media(item){
 return (item.alternative?`<p>Замена · ${escape(item.alternative)}</p>`:'')+
 (safeLink(item.link)?`<a href="${escape(item.link)}" target="_blank" rel="noopener noreferrer">Открыть материал ↗</a>`:'');
}
function cards(){
 const list=library(state,selected).filter(e=>(!libraryBlock||libraryBlock===e.block)&&
  [e.name,e.alternative].some(t=>t?.toLowerCase().includes(search.trim().toLowerCase())));
 return `<div class="count">Найдено · ${list.length}</div>`+list.map(item=>{
  const k=libraryKey(item);
  const uses=planNow().filter(e=>libraryKey(e)===k&&e.active).map(e=>weekdays[e.day]);
  return `<section class="card"><small class="kicker">${escape(item.block)}</small>
   <h3>${escape(item.name)}</h3><p>${summary(item)}</p>
   ${item.technique?`<p class="muted">${escape(item.technique)}</p>`:''}${media(item)}
   <small>${uses.length?'В плане · '+[...new Set(uses)].join(', '):'Вне плана'}</small>
   <div class="actions">${button('Карточка','card',k)}${button('＋ В план','useCard',k)}</div></section>`;
 }).join('')+(list.length?'':'<p>Нет совпадений. Измените фильтр или создайте карточку.</p>');
}
function cardEditor(item){
 pendingLibrary=item?structuredClone(item):null;
 const e=item||{block:'Силовая часть',sets:'1'};
 show(`<form id="cardForm"><h2>Карточка упражнения</h2>
 <label>Название<input name="name" required ${item?'readonly':''} value="${escape(e.name)}"></label>
 <label>Блок<select name="block">${options((item?[e.block]:blocks).map(b=>[b,b]),e.block)}</select></label>
 ${targetFields(e)}
 <label>Техника<textarea name="technique">${escape(e.technique)}</textarea></label>
 <label>Замена<input name="alternative" value="${escape(e.alternative)}"></label>
 <label>Ссылка на фото или видео<input type="url" pattern="https://.+" name="link" placeholder="https://" value="${escape(e.link)}"></label>
 <p class="muted">Параметры для новых добавлений. Текущие цели в плане сохранятся.</p>
 <button class="primary">Сохранить карточку</button>
 ${item&&state.settings.library?.[libraryKey(item)]?button('Удалить свою карточку','deleteCard',libraryKey(item)):''}</form>`);
}
function targetFields(e){
 return ['sets','goal','seconds'].map(k=>`<label>${properties[k]}<input name="${k}" ${k==='sets'?'type="number" min="1" max="99"':''} value="${escape(e[k])}"></label>`).join('');
}
const systemDark=matchMedia('(prefers-color-scheme: dark)');
function setTheme(mode,save=false){
 if(!['auto','light','dark'].includes(mode))mode='auto';
 const dark=mode==='auto'?systemDark.matches:mode==='dark';
 document.documentElement.dataset.theme=mode;
 document.documentElement.dataset.palette=dark?'dark':'light';
 document.querySelector('meta[name=theme-color]').content=dark?'#191c21':'#ffffff';
 if(save)try{localStorage.setItem('training.theme',mode)}catch{}
}
function themeDialog(){
 const modes=[['auto','Как на устройстве'],['light','Светлая'],['dark','Тёмная']];
 show(`<h2>Оформление</h2><p class="muted">Тема сохраняется на этом устройстве.</p>
 <div class="theme-options">${modes.map(([value,title])=>`<button data-act="setTheme" data-value="${value}" aria-pressed="${document.documentElement.dataset.theme===value}">
 <span class="swatch ${value}"></span>${title}</button>`).join('')}</div>`);
}
setTheme(document.documentElement.dataset.theme);
systemDark.addEventListener('change',()=>setTheme(document.documentElement.dataset.theme));
window.addEventListener('storage',e=>{if(e.key==='training.theme')setTheme(e.newValue)});
let proposal=null;
function exchangeTabs(incoming){
 return `<div class="period-switch exchange-tabs" aria-label="Обмен с ChatGPT">
 ${button('В ChatGPT','outgoing','',incoming?'':'active')}${button('Из ChatGPT','incoming','',incoming?'active':'')}</div>`;
}
function importPanel(text=''){
 proposal=null;
 const c=active();
 show(`<h2>Обмен с ChatGPT</h2>${exchangeTabs(true)}
 <p class="muted">${period(c)} · ${version(c.versions.length-1)}</p>
 <p>Загрузите файл ответа или вставьте JSON из чата. Сначала вы увидите список изменений.</p>
 <label>Файл с изменениями<input id="proposalFile" type="file" accept=".json,.txt,application/json,text/plain"></label>
 <label>Ответ ChatGPT<textarea id="proposalText" placeholder="Вставьте JSON" spellcheck="false" maxlength="262144">${escape(text)}</textarea></label>
 <p id="proposalError" role="alert"></p>
 ${button('Проверить изменения','checkProposal','','primary')}
 <p class="muted">Меняется только план выбранного цикла. Результаты и заметки тренировок сохранятся.</p>`);
}
function changeLine(edit){
 const {old,item,action,from,to}=edit;
 const row=item||old;
 const display=v=>typeof v==='boolean'?(v?'Да':'Нет'):escape(v||'—');
 let details='';
 if(!old||!item){
  details=`<p>${escape(row.block)} · ${summary(row)||'без цели'}${row.active?'':' · Отключено'}</p>${row.technique?`<p>${escape(row.technique)}</p>`:''}`;
 }else{
  for(const [k,label] of Object.entries(properties))if(old[k]!==item[k])
   details+=`<p>${label} · ${display(old[k])} → <b>${display(item[k])}</b></p>`;
  if(old.day!==item.day||from!==to)details+=`<p>${days[old.day]} № ${from} → ${days[item.day]} № ${to}</p>`;
 }
 if(row.weekly)details+=`<p>${escape(weekText(row))}</p>`;
 return `<article class="change-line"><small class="kicker">${action} · ${days[row.day]} № ${to??from}</small><h3>${escape(row.name)}</h3>${details}</article>`;
}
function previewProposal(){
 const text=$('#proposalText').value;
 let draft;
 try{draft=parseProposal(text,active())}
 catch(error){$('#proposalError').textContent=error.message;return}
 proposal={...draft,text};
 show(`<h2>Проверка изменений</h2><p>${period(active())} · ${version(draft.version-1)} → ${version(draft.version)}</p>
 <p class="muted">Изменений · ${draft.changes.length}. Проверьте каждое перед применением. Записи тренировок сохранятся.</p>
 <div class="changes">${draft.changes.map(changeLine).join('')}</div><p id="proposalError" role="alert"></p>
 <div class="actions">${button('Назад','editProposal')}${button('Применить к плану','applyProposal','','primary')}</div>`);
}
async function commitProposal(control){
 if(!proposal)return;
 const draft=proposal;
 control.disabled=true;
 try{
  await change(s=>applyProposal(s,draft),false);
  if(selected!==draft.cycle)selectCycle(draft.cycle);
  editDay=(draft.changes[0].item||draft.changes[0].old).day;
  tab=2;render();modal.close();window.scrollTo(0,0);
 }catch(error){
  if($('#proposalError'))$('#proposalError').textContent=error.message;
  else fail(error);
 }finally{control.disabled=false}
}
async function undoProposal(){
 const before=active(),length=before.versions.length;
 if(length<2||before.versions.at(-1).source!=='chatgpt')return;
 if(!confirm(`Вернуть план ${version(length-2)}? История версий и результаты сохранятся.`))return;
 await change(s=>{
  const c=cycles(s).find(c=>c.start===before.start);
  if(!c||length!==c.versions.length||!sameValue(c.versions.at(-1),before.versions.at(-1)))throw Error('План изменился. Откройте его заново.');
  c.versions.push({time:new Date().toISOString(),plan:structuredClone(c.versions.at(-2).plan),source:'undo'});
 });
}
function exportPanel(){
 const c=active(), min=state.cycle[0],max=cycles(state).at(-1).end;
 const dateInput=(id,title,d)=>`<label>${title}<input type="date" id="${id}" min="${min}" max="${max}" value="${d}"></label>`;
 show(`<h2>Обмен с ChatGPT</h2>${exchangeTabs(false)}<p>Скопируйте отчёт в чат или прикрепите TXT. Обсудите правки и попросите JSON для приложения. Его можно открыть во вкладке «Из ChatGPT».</p>
 <p class="muted">Проверьте текст перед отправкой. Передача происходит вручную.</p>
 <div class="actions">${button('Неделя','range','week')}${button('Цикл','range','cycle')}${button('Всё время','range','all')}</div>
 <div class="fields">${dateInput('from','С',c.start)}${dateInput('to','По',c.end)}</div>
 <label><input id="includeNotes" type="checkbox"> Включить технику, ощущения и заметки</label>
 <label><input id="includeExchange" type="checkbox" checked> Включить инструкцию для изменения плана</label>
 <p id="exchangeHint" class="muted"></p>
 <textarea readonly aria-label="Предпросмотр" id="preview"></textarea>
 <div class="actions">${button('Скопировать','copy','','primary')}<a role="button" class="save" id="reportFile" download>Скачать .txt</a></div>
 <p id="result" role="status"></p><hr>
 <h3>Весь дневник</h3><div class="actions"><a role="button" class="save" id="backupFile" download>Резервная копия JSON</a></div>
 <label>Восстановить из копии JSON<input type="file" id="restore" accept=".json,application/json"></label>`);
 download($('#backupFile'),JSON.stringify(diaryData(state),null,2),'json');
 preview();
}
function preview(){
 const box=$('#preview'),result=$('#result');
 const from=$('#from').value,to=$('#to').value;
 const one=cycles(state).filter(c=>c.start<=to&&c.end>=from);
 const shared=$('#includeExchange').checked;
 $('#exchangeHint').textContent=!shared?'':one.length!==1?'Для обратного импорта выберите даты одного цикла. В этот отчёт попадут только данные.': 'Включён весь план цикла, в том числе отключённые упражнения.';
 try{box.value=report(state,from,to,$('#includeNotes').checked,shared);result.textContent=''}
 catch(err){box.value='';result.textContent=err.message}
 $('[data-act=copy]').disabled=!box.value;
 const a=$('#reportFile');
 a.hidden=!box.value;
 if(box.value)download(a,box.value,'txt',$('#from').value+'_'+$('#to').value);
}
function editPlan(fn){const start=selected;return change(s=>{
 const cycle=cycles(s).find(c=>c.start===start);
 if(!cycle)throw Error('Цикл изменился. Откройте план снова.');
 const before=current(cycle),plan=structuredClone(before);fn(plan);
 if(JSON.stringify(plan)!==JSON.stringify(before))cycle.versions.push({time:new Date().toISOString(),plan});
})}
function summary(e){return [e.sets&&e.sets+' подх.',e.goal,e.seconds&&e.seconds+' с'].filter(Boolean).map(escape).join(' · ')}
function setText(set){return Object.entries(set).filter(([,v])=>v!=='').map(([k,v])=>escape(labels[k])+' · '+escape(v)).join(' / ')}
function reference(r){
 const values=r.sets.map((set,i)=>filled(set)?`${i+1}) ${setText(set)}`:'').filter(Boolean).join(' · ');
 return `<div>${short(r.date)}${r.week?' · Week'+r.week+' (условная дата)':''} — ${values||'Выполнено'}</div>`;
}
const compactLabels={reps:'Повт.',load:'Кг',height:'См',attempts:'Попытки',hold:'Сек.',practice:'Мин.',distance:'Км',minutes:'Мин.'};
function nextExercise(id){
 const all=dayItems();
 const order=blocks.slice(1).flatMap(b=>all.filter(e=>e.block===b));
 const i=order.findIndex(e=>e.id===id);
 return order.slice(i+1).concat(order.slice(0,i)).find(e=>!state.entries[key(dates[index],e.id)]?.done);
}
function advance(id){
 const item=nextExercise(id);
 if(!item){
  $('#completion').scrollIntoView({block:'center',behavior:'smooth'});
  return;
 }
 const target=view.querySelector(`article[data-entry="${item.id}"]`);
 target.closest('details').open=true;
 target.querySelector('h3').focus({preventScroll:true});
 target.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
function nextLabel(id){
 return nextExercise(id)?'К следующему упражнению ↓':'Все упражнения выполнены ✓';
}
let undoSet;
function clearUndo(){
 undoSet=undefined;
 $('#undoNotice').hidden=true;
}
async function deleteSet(control,i){
 const id=control.closest('[data-entry]').dataset.entry,date=dates[index];
 const k=key(date,id),item=dayItems().find(e=>e.id===id);
 const snapshot=structuredClone((await transaction(db)).entries[k]);
 if(!snapshot?.sets[i]||!sameValue(snapshot,state.entries[k]))throw Error('Данные изменились. Откройте тренировку заново.');
 if((filled(snapshot.sets[i])||snapshot.checked?.[i])&&!confirm(`Удалить подход ${i+1} в «${item.name}» вместе с записанным результатом?`))return;
 let after;
 await change(s=>{
  if(!sameValue(s.entries[k],snapshot))throw Error('Подход изменился. Откройте тренировку заново.');
  removeExtraSet(s.entries[k],item,i);
  after=structuredClone(s.entries[k]);
 });
 const action={k,snapshot,after};
 undoSet=action;
 $('#undoText').textContent=`Подход ${i+1} удалён`;
 $('#undoNotice').hidden=false;
 setTimeout(()=>{if(undoSet===action)clearUndo()},12000);
}
async function restoreSet(){
 const action=undoSet;
 if(!action)return;
 clearUndo();
 await change(s=>{
  if(!sameValue(s.entries[action.k],action.after))throw Error('Упражнение уже изменено. Отмена затронет новые записи.');
  s.entries[action.k]={...action.snapshot,setRevision:crypto.randomUUID()};
 });
}
function setDelta(k,old,value){
 const n=v=>typeof v==='string'&&/^[+-]?\d+([.,]\d+)?$/.test(v.trim())?Number(v.replace(',','.')):NaN;
 const a=n(old),b=n(value);
 if(!Number.isFinite(a)||!Number.isFinite(b))return '';
 const diff=delta(a,b);
 return diff==='0'?'=':diff+' '+compactLabels[k].toLowerCase();
}
function resetSuggestion(field){
 delete field.dataset.offer;
 field.placeholder='—';
}
function offerPrevious(article){
 const date=dates[index],id=article.dataset.entry,item=dayItems().find(e=>e.id===id);
 const previous=lastWorkout(state,item,date),entry=state.entries[key(date,id)];
 const fields=article.querySelectorAll('[data-metric]');
 const clear=!!article.querySelector('[data-offer]');
 for(const field of fields){
  const i=+field.dataset.set,k=field.dataset.metric;
  const suggestion=suggestions(item,entry,previous,i)[k];
  if(clear)resetSuggestion(field);
  else if(!field.value&&suggestion){
   field.dataset.offer=suggestion;field.placeholder=suggestion;
  }
 }
 updateCard(article,clear?'Подсказки убраны.':article.querySelector('[data-offer]')?'':'Нет пустых полей для подстановки.');
}
function setGrid(item,entry,past,previous){
 const prev=previous||past.filter(r=>r.sets.some(filled)).at(-1);
 const fields=[...new Set([...metrics[item.block],...(entry?.sets||[]).flatMap(Object.keys)])];
 const total=setCount(item,entry);
 const done=Array.from({length:total},(_,i)=>checkedSet(entry,i)).filter(Boolean).length;
 const cols=fields.map(k=>`<span title="${labels[k]}">${compactLabels[k]}</span>`).join('');
 let html=`<div class="row set-info">
 ${past.length?`<button type="button" class="history-link" data-act="history" aria-expanded="false">История за 14 дней ▾</button>`:'<small>Нет записей за 14 дней</small>'}
 <strong data-counter>${done} из ${total} готово</strong></div>
 <div class="ref" hidden>${past.map(reference).join('')}</div>
 <div class="set-table" style="--fields:${fields.length}"><div class="set-row set-head"><span>№</span><span>${prev?short(prev.date)+(prev.week?` · W${prev.week}`:''):'Прошлый'}</span>${cols}<span>Готово</span></div>`;
 for(let i=0;i<total;i++){
  const set=entry?.sets[i]||{},old=prev?.sets[i]||{};
  const last=fields.every(k=>old[k]!=null&&old[k]!=='')?
   fields.map(k=>escape(old[k])).join(fields.length===2?' × ':' / '):
   fields.filter(k=>old[k]!=null&&old[k]!=='').map(k=>escape(old[k])+' '+compactLabels[k].toLowerCase()).join(' / ')||'—';
  const fieldsHtml=fields.map((k,column)=>{
   const pending=k==='load'&&entry?.pendingLoads?.[i]&&!set.load;
   return `<div class="metric-cell"><input data-old="${escape(old[k])}" aria-label="${labels[k]}, подход ${i+1}" inputmode="decimal" enterkeyhint="${i+1===total&&column+1===fields.length?'done':'next'}" placeholder="—" data-metric="${k}" data-set="${i}" value="${escape(pending?entry.pendingLoads[i]:set[k])}" ${pending?'class="pending"':''}><small>${setDelta(k,old[k],set[k])}</small></div>`;
  }).join('');
  if(i>=Math.max(1,Number(item.sets)||0))html+=`<div class="extra-set row"><small>Дополнительный</small>${button('Удалить подход '+(i+1),'deleteSet',i)}</div>`;
  html+=`<div class="fields set-row"><span>${i+1}</span><span class="previous">${last}</span>${fieldsHtml}
   <button type="button" data-act="checkRow" data-value="${i}" aria-label="Подход ${i+1} выполнен" aria-pressed="${checkedSet(entry,i)}">✓</button></div>`;
 }
 return html+'</div>';
}
function updateCard(article,message=''){
 if(!article?.isConnected)return;
 const entry=state.entries[key(dates[index],article.dataset.entry)];
 const checks=article.querySelectorAll('[data-act=checkRow]');
 let done=0;
 checks.forEach((b,i)=>{
  const checked=checkedSet(entry,i);
  b.setAttribute('aria-pressed',String(checked));
  if(checked)done++;
 });
 article.querySelector('[data-counter]').textContent=`${done} из ${checks.length} готово`;
 article.querySelector('[data-done]').checked=!!entry?.done;
 article.querySelector('[data-hint]').textContent=message;
 article.querySelector('.advance').hidden=!entry?.done;
 for(const b of view.querySelectorAll('.advance:not([hidden])'))b.textContent=nextLabel(b.dataset.value);
 for(const f of article.querySelectorAll('[data-metric=load]')){
  const i=f.dataset.set, pending=entry?.pendingLoads?.[i]&&!entry?.sets[i]?.load;
  f.classList.toggle('pending',!!pending);
  if(pending&&f!==document.activeElement)f.value=entry.pendingLoads[i];
 }
 for(const field of article.querySelectorAll('[data-metric]')){
  const i=+field.dataset.set,k=field.dataset.metric,v=entry?.sets[i]?.[k];
  if(field.dataset.offer&&(v||checkedSet(entry,i)||entry?.done||k==='load'&&entry?.pendingLoads?.[i])){
   resetSuggestion(field);if(v)field.value=v;
  }
  field.nextElementSibling.textContent=setDelta(k,field.dataset.old,v);
 }
 const offer=article.querySelector('[data-act=offer]');
 if(offer){
  offer.dataset.original??=offer.textContent;
  const show=!!article.querySelector('[data-offer]');
  offer.textContent=show?'Убрать подсказки':offer.dataset.original;
  article.querySelector('[data-offer-info]').hidden=!show;
  offer.hidden=!!entry?.done;
  article.querySelector('[data-act=checkAll]').disabled=show;
 }
 $('#completion').innerHTML=completion();
 const hasRecords=Object.values(state.entries).some(e=>e.date===dates[index]&&(e.done||e.sets.some(filled)));
 $('.week .active').classList.toggle('marked',hasRecords);
}
function exercise(e){
 let html=`<div class="row"><h3 tabindex="-1">${escape(e.name)}</h3>${e.block==='Разминка'?'':button('График','trend',e.id,'trend-link')}</div><p>План · ${summary(e)||'—'}</p>${e.technique?`<p class="muted">${escape(e.technique)}</p>`:''}${e.feeling?`<p>${escape(e.feeling)}</p>`:''}`;
 const card=state.settings.library?.[libraryKey(e)];
 if(card){
  if(card.technique&&card.technique!==e.technique)html+='<p class="muted">'+escape(card.technique)+'</p>';
  html+=media(card);
 }
 if(e.block==='Разминка')return `<article>${html}</article>`;
 const date=dates[index],entry=state.entries[key(date,e.id)],past=history(state,e.id,date);
 const previous=lastWorkout(state,e,date);
 html+=setGrid(e,entry,past,previous);
 if(previous)html+=`<div class="repeat-line"><button data-act="offer" type="button" ${entry?.done?'hidden':''}>Подставить подходы от ${fullDate(previous.date)}</button><small data-offer-info hidden>Пунктиром показаны подсказки. Нажмите ✓ в строке, чтобы записать подход.</small></div>`;
 return `<article data-entry="${e.id}">${html}
 <div class="set-actions">
 ${metrics[e.block].includes('load')?button('Повторить вес в пустых полях','copyLoads',e.id,'copy-load'):''}
 ${button('Отметить заполненные','checkAll',e.id,'primary')}
 <button type="button" class="advance" data-act="advance" data-value="${e.id}" ${entry?.done?'':'hidden'}>${entry?.done?nextLabel(e.id):''}</button>
 </div>
 <p data-hint role="status"></p>
 <div class="actions">${button('Один подход','oneSet',e.id)}${button('＋ Подход','set',e.id)}
 <label><input type="checkbox" data-done ${entry?.done?'checked':''}> Выполнено</label></div>
 <input data-note aria-label="Заметка" placeholder="Заметка к упражнению" value="${escape(entry?.note)}"></article>`;
}
function dayItems(){
 const date=dates[index],items=planNow().filter(e=>e.day===index%7&&e.active).map(e=>{
  const entry=state.entries[key(date,e.id)];
  return entry&&(entry.done||entry.sets.some(filled))&&(entry.snapshot.name!==e.name||entry.snapshot.block!==e.block)?entry.snapshot:weekItem(e,Math.floor(index/7)+1);
 });
 for(const entry of Object.values(state.entries))if(entry.date===date&&!items.some(e=>e.id===entry.id))items.push(entry.snapshot);
 return items;
}
function completion(){
 const items=dayItems().filter(e=>e.block!=='Разминка');
 const done=items.filter(e=>state.entries[key(dates[index],e.id)]?.done).length;
 return items.length?`<div class="row"><strong>Выполнено</strong><span>${done} из ${items.length}</span></div><progress value="${done}" max="${items.length}"></progress>`:'';
}
function workout(){
 const week=Math.floor(index/7),day=index%7,date=dates[index],items=dayItems();
 const weeks=Array.from({length:dates.length/7},(_,w)=>[w,`Неделя ${w+1} · ${short(dates[w*7])} — ${short(dates[w*7+6])}`]);
 const calendar=days.map((d,i)=>{
  const n=week*7+i,marked=Object.values(state.entries).some(e=>e.date===dates[n]&&(e.done||e.sets.some(filled)));
  return `<button data-act="date" data-value="${n}" class="${i===day?'active':''} ${marked?'marked':''}" aria-label="${d}"><b>${dates[n].slice(8)}</b><small>${weekdays[i]}</small></button>`;
 }).join('');
 const groups=blocks.map(b=>{
  const group=items.filter(e=>e.block===b);if(!group.length)return '';
  return `<details data-group="${b}" ${openBlocks.has(b)?'open':''}><summary>${b}<span>${group.length} упр.</span></summary>${group.map(exercise).join('')}</details>`;
 }).join('');
 return `<div class="layout"><aside class="card">${cycleSelect()}<label>Тренировочная неделя<select id="week">${options(weeks,week)}</select></label>
 <div class="week">${calendar}</div><div id="completion">${completion()}</div>
 ${cycles(state).some(c=>c.start<=today&&today<=c.end)&&date!==today?button('Сегодня','jump',today):''}</aside>
 <section><small class="kicker">НЕДЕЛЯ ${week+1} / ${weeks.length}</small><h2>${days[day]}, ${dateLabel(date)}</h2>
 ${groups||(planNow().length?'<section class="card">День отдыха</section>':`<section class="card"><h3>Пустой план</h3><p>Если дневник уже есть на другом устройстве, войдите в тот же аккаунт.</p><div class="actions">${syncConfig?button('Синхронизация','syncOpen'):''}${button('Открыть план','tab',2)}</div></section>`)}</section></div>`;
}
function oneSet(id,position){
 const item=dayItems().find(e=>e.id===id),date=dates[index],entry=state.entries[key(date,id)];
 const count=setCount(item,entry);
 const i=position??Array.from({length:count},(_,n)=>n).find(n=>!readySet(entry?.sets[n],item.block))??count-1;
 const previous=lastWorkout(state,item,date)?.sets[i]??history(state,id,date).reverse().map(e=>e.sets[i]).find(set=>set&&filled(set));
 const base=entry?.sets[i]||{};
 quick={id,i,count,date,base:structuredClone(base)};
 const fields=metrics[item.block].map(k=>{
  const step={load:0.5,distance:0.1}[k]||1;
  return `<label for="q-${k}">${labels[k]}</label><div class="stepper">
  ${button('−','step',-step)}<input id="q-${k}" name="${k}" inputmode="decimal" value="${escape(base[k]||(k==='load'?entry?.pendingLoads?.[i]:''))}" placeholder="${escape(previous?.[k]||'—')}">${button('＋','step',step)}</div>`;
 }).join('');
 show(`<form id="quick"><small class="kicker">ПОДХОД ${i+1} ИЗ ${count}</small><h2>${escape(item.name)}</h2>
 <p>План · ${summary(item)}</p>${previous?`<p class="ref">Ранее · ${setText(previous)}</p>${button('Повторить прошлый результат','repeat')}`:''}
 ${fields}<p id="quickError" role="status"></p><div class="actions">
 ${i?button('Назад','quickPrev'):''}<button class="primary" type="submit">${i+1<count?'Записать и дальше':'Завершить упражнение'}</button></div></form>`);
 quick.previous=previous;
}
let measure='',resolution='day',weekA,weekB,filtersExpanded=false;
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const num=n=>n==null?'—':fmt.format(n);
function delta(a,b){
 if(a==null||b==null)return '—';
 const difference=Number((b-a).toFixed(3));
 return (difference>0?'+':'')+num(difference);
}
const weekName=w=>`Неделя ${w.index+1} · ${short(w.date)} — ${short(w.end)}`;
function chart(data){
 const across=data.byCycle;
 const weekly=across||resolution==='week'&&data.weeks.length>1;
 const points=weekly?data.weeks:data.days.filter(d=>d.days!==null);
 const metric=data.keys.includes(measure)?measure:data.keys.find(k=>data.summary[k]!=null)||'sets';
 const available=points.filter(p=>p[metric]!=null);
 const suffix=measures[metric][1];
 const metricSelector=`<label class="chart-metric">Показатель<select id="measure">${options(data.keys.map(k=>[k,measures[k][0]]),metric)}</select></label>`;
 const periods=across||data.weeks.length<2?'':`<div class="period-switch">${button('По дням','period','day',weekly?'':'active')}${button('По неделям','period','week',weekly?'active':'')}</div>`;
 const first=available[0],last=available.at(-1);
 const context=({
  load:'Максимальный вес с выполненными повторениями. Рядом указано число повторений с этим весом.',
  volume:'Сумма произведений веса и повторений в одном подходе. Учитывается указанный вес от 0 кг.',
  hold:'Самое долгое удержание за выбранный день или неделю.',
  practice:'Сумма записанных минут практики.',
  bestReps:'Наибольшее число повторений в одном подходе.',
  height:'Максимальная записанная высота опоры.',
  sets:'Учитываются подходы с числовым результатом, включая записи без отметки о выполнении.',
  done:'Учитываются отметки «Выполнено» по упражнениям.',
  days:'Дни с результатами или отметками о выполнении.'
 })[metric]||'Сумма значений за день или неделю.';
 const title=data.selected?.name||data.group||'Все тренировки';
 let body='';
 if(last){
  const max=Math.max(0,...available.map(d=>d[metric])),min=Math.min(0,...available.map(d=>d[metric]));
  const range=max-min||1,zero=100*(-min)/range;
  const name=p=>across?'Цикл '+(p.index+1):weekly?'Нед. '+(p.index+1):short(p.date);
  const info=p=>metric==='load'?` × ${num(p.loadReps)}`:'';
  const columns=points.map(p=>{
   const n=p[metric],h=100*Math.abs(n??0)/range;
   const val=n==null?'—':num(n)+info(p);
   const attrs=n==null?'disabled':`data-act="${weekly?'inspectWeek':'jump'}" data-value="${weekly?p.index:p.date}"`;
   const hint=across?period({start:p.date,end:p.end}):weekly?weekName(p):dateLabel(p.date);
   return `<button class="column ${p===last?'latest':''}" ${attrs} aria-label="${hint} · ${measures[metric][0]} · ${val}" title="${hint} · ${val}">
   <span class="chart-value">${val}</span>
   <span class="track">${n==null?'':`<span class="ink" style="height:${h}%;bottom:${n<0?zero-h:zero}%;"></span>`}</span>
   <span class="axis">${name(p)}</span></button>`;
  }).join('');
  body=`<div class="chart-readout">
   <div><small>${name(last)} · последнее значение</small><strong>${num(last[metric])} ${suffix}${metric==='load'?` × ${num(last.loadReps)}`:''}</strong></div>
   ${first!==last?`<div><small>${across?`К циклу ${first.index+1}`:weekly?`К неделе ${first.index+1}`:`С ${name(first)}`}</small><strong>${delta(first[metric],last[metric])} ${suffix}</strong></div>`:'<small>Пока одно значение</small>'}
  </div>
  <div class="plot" role="group" aria-label="${measures[metric][0]}" style="--zero:${zero}%">${columns}</div>
  <p class="muted">${across?'Выберите столбец для сравнения с предыдущим циклом.':weekly?'Нажмите на столбец для сравнения недель.':'Нажмите на столбец, чтобы открыть тренировку.'}</p>`;
 }else body='<p class="empty-chart">Пока нет значений для этого показателя.</p>';
 return `<section class="card trends"><small class="kicker">ДИНАМИКА</small><h3>${escape(title)}</h3>
 ${metricSelector}${periods}${body}<p class="chart-key">${across?(metric.endsWith('Mean')?'Среднее за дни с записью этого показателя.':context.replace('день или неделю','цикл')):context}</p>
 ${!data.selected&&!data.group?'<p class="chart-key">В фильтрах выберите «Стойка на руках» для удержаний или конкретное силовое упражнение для рабочих весов.</p>':''}</section>`;
}
function comparisonTable(data){
 const {weeks,keys,byCycle}=data;

 if(weeks.length<2)return byCycle?'<section class="card"><h3>Сравнение циклов</h3><p>Сравнение появится после создания второго цикла.</p></section>':'';
 const last=weeks.filter(w=>w.days!==null).at(-1)?.index??0;
 const b=weeks[weekB]||weeks[Math.max(1,last)],a=weeks[weekA]||weeks[Math.max(0,b.index-1)];
 weekA=a.index;weekB=b.index;
 const choices=weeks.map(w=>[w.index,byCycle?`№ ${w.index+1} · ${period({start:w.date,end:w.end})}`:weekName(w)]);
 const select=(title,id,w)=>`<label>${title}<select id="${id}">${options(choices,w.index)}</select></label>`;
 const cells=keys.map(k=>`<tr><th scope="row">${measures[k][0]}</th><td>${num(a[k])}</td><td>${num(b[k])}</td><td>${delta(a[k],b[k])}</td></tr>`).join('');
 return `<section class="card comparison" id="weeks"><small class="kicker">${byCycle?'ПО ЦИКЛАМ':'ПО НЕДЕЛЯМ'}</small><h3>Сравнение ${byCycle?'циклов':'недель'}</h3>
 ${select(byCycle?'Первый цикл':'Первая неделя','weekA',a)}${select(byCycle?'Второй цикл':'Вторая неделя','weekB',b)}
 <table><thead><tr><th>Показатель</th><th>№ ${a.index+1}</th><th>№ ${b.index+1}</th><th aria-label="Разница">Δ</th></tr></thead><tbody>${cells}</tbody></table>
 <p class="muted">Δ — ${byCycle?'второй цикл минус первый':'вторая неделя минус первая'}. Прочерк означает отсутствие данных.</p>
 ${[a,b].some(w=>w.end>=today)?'<p class="chart-key">В сравнении есть незавершённый период. Итоги учитывают только внесённые записи.</p>':''}</section>`;
}
let progressPage='graphs';
const fullDate=date=>date.split('-').reverse().join('.');
function recordTitle({kind,condition,interval}){
 const value=num(condition);
 switch(kind){
  case 'load':return 'Максимальный рабочий вес';
  case 'hold':return 'Лучшее удержание';
  case 'distance':return 'Интервал '+interval+' · '+(condition==null?'время не указано':value+' мин');
  case 'reps':return 'Повторения · '+(condition==null?'вес не указан':value+' кг');
  case 'compression':return 'Повторения · '+(condition==null?'высота не указана':'опора '+value+' см');
 }
}
function recordValue(point,kind){
 if(!point)return '—';
 return num(point.value)+' '+(kind==='compression'?'повт.':measures[kind][1])+(kind==='load'?' × '+num(point.reps):'');
}
function recordDiff(record){
 const {previous,last,kind}=record;
 if(!previous)return '';
 if(kind==='load'&&last.value===previous.value)return delta(previous.reps,last.reps)+' повт.';
 return delta(previous.value,last.value)+' '+(kind==='compression'?'повт.':measures[kind][1]);
}
function resultLink(point,kind,caption){
 return `<button type="button" class="result-link" data-act="resultDay" data-value="${point.date}" data-entry-id="${escape(point.id)}">
 <span>${caption}</span><b>${recordValue(point,kind)}</b><small>${fullDate(point.date)} ↗</small></button>`;
}
function recordLine(record){
 const {status,kind,best,last,previous}=record;
 const badge={record:'Новый рекорд',tie:'Повтор рекорда',below:'Ниже рекорда',first:'Первая запись'}[status];
 return `<div class="record-line" data-status="${status}">
 <div class="row"><strong>${recordTitle(record)}</strong><small class="record-badge">${badge}</small></div>
 ${previous?`<div class="record-pair">${resultLink(previous,kind,'Прошлый раз')}${resultLink(last,kind,'Последний раз')}</div>
 <div class="row change-readout"><span>Изменение</span><strong>${recordDiff(record)}</strong></div>`:resultLink(last,kind,'Результат')}
 ${best!==last?`<button class="best-link" type="button" data-act="resultDay" data-value="${best.date}" data-entry-id="${escape(best.id)}">Рекорд · ${recordValue(best,kind)} · ${fullDate(best.date)} ↗</button>`:''}
 </div>`;
}
function recordsView(){
 const groups=personalRecords(state,dates[0],dates.at(-1),filterBlock,filterExercise);
 const count=groups.filter(g=>g.items.some(r=>r.status==='record')).length;
 const cards=groups.map(group=>{
  const [main,...rest]=group.items;
  return `<section class="card record-card"><small class="kicker">${escape(group.item.block)}</small>
   <div class="row"><h3>${escape(group.item.name)}</h3>${button('График','recordGraph',group.key,'trend-link')}</div>
   ${recordLine(main)}
   ${rest.length?`<details class="other-records"><summary>Другие результаты <span>${rest.length}</span></summary>${rest.map(recordLine).join('')}</details>`:''}</section>`;
 }).join('');
 return `<section class="card book-intro"><h3>Личные рекорды</h3>
 ${groups.length?`<p>Упражнений с новым рекордом · <b>${count}</b></p>`:'<p>Пока нет подходящих результатов. Запишите повторения, удержание или дистанцию.</p>'}
 <p class="muted">Сравниваем лучшие подходы за день с учётом прошлых циклов. Нажмите на дату, чтобы открыть запись.</p>
 </section><div class="record-grid">${cards}</div>`;
}
function progress(){
 const across=progressPage==='cycles';
 const data=across?cycleAnalytics(state,filterBlock,filterExercise):analytics(state,dates,planNow(),filterBlock,filterExercise);
 if(!data.selected)filterExercise='';
 const counts=[[data.summary.days||0,'Дней с результатами'],[data.exercises,'Упражнений'],[data.summary.sets||0,'Подходов']];
 const choices=data.choices.map(([id,e])=>[id,e.name+(filterBlock?'':' · '+e.block)]);
 const filters=`<section class="card overview">
 <div class="row"><div><h2>Прогресс</h2><small class="mobile-period">${across?'Все циклы':short(dates[0])+' — '+short(dates.at(-1))}</small></div>
 <button class="toggle-filters" data-act="toggleFilters" aria-expanded="${filtersExpanded}" aria-controls="progressFilters">${filtersExpanded?'Свернуть':'Фильтры'} ${filtersExpanded?'▴':'▾'}</button></div>
 <div id="progressFilters" class="filters ${filtersExpanded?'expanded':''}">${across?'<div class="scope-note">Все циклы<br><small>Сопоставление по названию и блоку</small></div>':cycleSelect()}
 <label>Блок<select id="filterBlock">${options([['','Все блоки'],...blocks.slice(1).map(b=>[b,b])],filterBlock)}</select></label>
 <label>Упражнение<select id="filterExercise">${options([['','Все упражнения'],...choices],filterExercise)}</select></label></div>
 <div class="stats">${counts.map(([n,s])=>`<div><b>${n}</b>${s}</div>`).join('')}</div></section>`;
 const modes=`<div class="period-switch progress-pages" role="group" aria-label="Вид прогресса">
 ${[['graphs','Графики'],['cycles','Циклы'],['records','Рекорды']].map(([value,label])=>`<button data-act="progressPage" data-value="${value}" aria-pressed="${progressPage===value}" class="${progressPage===value?'active':''}">${label}</button>`).join('')}</div>`;
 if(across)return filters+modes+`<div class="analytics">${chart(data)}${comparisonTable(data)}</div>
 <section class="card cycle-list"><h3>По циклам</h3><p class="muted">Средние значения учитывают только дни с записью соответствующего показателя.</p>
 ${data.weeks.slice().reverse().map(w=>`<div class="row"><div><strong>Цикл ${w.index+1} · ${period({start:w.date,end:w.end})}</strong><br><small>${w.days?'Дней с результатами · '+w.days:'Нет записей по фильтру'}</small></div>${w.days?button('График','cycleChart',w.date):''}</div>`).join('')}</section>`;
 if(progressPage==='records')return filters+modes+recordsView();
 const journal=data.days.slice().reverse().map(({date,entries})=>
 `<div class="row group"><strong>${days[dates.indexOf(date)%7]}, ${dateLabel(date)}</strong>${button('Открыть день','jump',date)}</div>`+
 entries.map(e=>`<article><small>${escape(e.snapshot.block)}</small><h3>${escape(e.snapshot.name)}</h3>
 ${e.sets.map((set,i)=>filled(set)?`<p>Подход ${i+1} · ${setText(set)}</p>`:'').join('')}
 ${e.done?'Выполнено':''}<p>${escape(e.note)}</p></article>`).join('')).join('');
 return filters+modes+`<div class="analytics">${chart(data)}${comparisonTable(data)}</div>
 <section class="card log"><h3>Дневник</h3>${journal||'<p class="muted">Записей пока нет.</p>'}</section>`;
}
function planView(){
 if(builder.open)return builder.html();
 const plan=planNow(),items=plan.filter(e=>e.day===editDay);
 return `<div class="layout"><aside class="card">${cycleSelect()}<button type="button" class="primary" data-build="launch">${builder.hasDraft?'Продолжить черновик':'Конструктор программ'}</button>${button('＋ Новый цикл','cycleNew')}${button('Из ChatGPT','incoming')}
 <h3>Дни недели</h3><div class="strip">${days.map((d,i)=>button(d+' · '+plan.filter(e=>e.day===i&&e.active).length,'editDay',i,i===editDay?'active':'')).join('')}</div>
 <small>Версия плана · ${version(active().versions.length-1)}</small>
 <div class="actions">${button('Сравнение','tab',4)}${button('Журнал','tab',5)}</div></aside>
 <section class="card">${active().versions.at(-1).source==='chatgpt'?`<div class="import-status row"><span>Из ChatGPT · ${version(active().versions.length-1)}</span>${button('Отменить импорт','undoProposal')}</div>`:''}<small class="kicker">ПЛАН · ${items.length} УПР.</small><h2>${days[editDay]}</h2>
 <div class="actions">${button('＋ Упражнение','new','','primary')}${button('Из библиотеки','pick')}</div>
 ${items.map((e,i)=>`<div class="list" draggable="true" data-order="${e.id}"><div><small>${escape(e.block)}</small><strong>${escape(e.name)}</strong><p class="muted">${summary(e)} ${escape(weekText(e))}${e.active?'':' · Отключено'}</p></div><div class="controls">${button('Изменить','edit',e.id)}${i?button('↑','up',e.id):''}${i<items.length-1?button('↓','down',e.id):''}${button('Удалить','remove',e.id)}</div></div>`).join('')}</section></div>`;
}
function compare(){
 const last=active().versions.length-1,choices=active().versions.map((_,i)=>[i,version(i)]);
 const a=comparison==='base'?0:comparison==='prev'?Math.max(0,last-1):Math.min(compareA??0,last),b=comparison==='custom'?Math.min(compareB??last,last):last;
 const diff=differences(active().versions[a].plan,active().versions[b].plan);
 return `<section class="card"><h2>Сравнение версий</h2><label>Что сравнить<select id="comparison">${options([['prev','Предыдущая и текущая версии'],['base','Исходная и текущая версии'],['custom','Выбрать версии']],comparison)}</select></label>${comparison==='custom'?`<div class="fields"><label>Из версии<select id="compareA">${options(choices,a)}</select></label><label>С версией<select id="compareB">${options(choices,b)}</select></label></div>`:''}<p>${version(a)} → ${version(b)}</p><hr>${diff.map(line=>`<p>${escape(line)}</p>`).join('')||'Изменений нет.'}</section>`;
}
function journal(){return `<section class="card"><h2>Журнал изменений</h2>${active().versions.map((v,i)=>`<article><h3>${version(i)}${v.source==='builder'?' · Конструктор':v.source==='chatgpt'?' · ChatGPT':v.source==='undo'?' · Отмена импорта':''} · ${new Date(v.time).toLocaleString('ru')}</h3>${i?differences(active().versions[i-1].plan,v.plan).map(l=>`<p>${escape(l)}</p>`).join(''):'Исходная программа'}</article>`).reverse().join('')}</section>`}
function render(){
 pendingRedraw=false;
 if(!cycles(state).some(c=>c.start===selected))selectCycle();
 $('nav').innerHTML=tabs.slice(0,4).map((t,i)=>`<button data-act="tab" data-value="${i}" aria-current="${i===(tab>3?2:tab)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[i]}"/></svg> ${t}</button>`).join('');
 view.innerHTML=[workout,progress,planView,libraryView,compare,journal][tab]();
 if(tab===1&&$('.plot'))$('.plot').scrollLeft=$('.plot').scrollWidth;
 if(tab>3)view.insertAdjacentHTML('afterbegin','<div class="actions">'+button('← К плану','tab',2)+button(tab===4?'Журнал':'Сравнение','tab',tab===4?5:4)+'</div>');
}
function show(html){for(const a of modal.querySelectorAll('a[download]'))URL.revokeObjectURL(a.href);modal.scrollTop=0;$('#dialogBody').innerHTML=html;if(!modal.open)modal.showModal()}
function cloudState(updated){
 const changed=!sameValue(diaryData(state),diaryData(updated));
 const firstTransfer=!state.versions[0].plan.length&&state.versions.length===1&&!state.settings.cycles;
 state=updated;
 if(!changed)return;
 if(firstTransfer)selectCycle();
 if(view.contains(document.activeElement)&&document.activeElement.matches('input,textarea')){
  pendingRedraw=true;
 }else render();
}
view.addEventListener('focusout',()=>setTimeout(()=>{
 if(pendingRedraw&&!view.contains(document.activeElement))render();
}));

function describeConflict({path,here,there}){
 const [section,record,part,set,field]=path;
 if(section==='settings'&&record==='library')return 'Библиотека · '+part;
 if(section==='settings'&&record==='cycles')return 'Планы следующих циклов';
 if(section==='entries'){
  const [date,id]=record.split('|');
  const name=state.entries[record]?.snapshot.name||planNow().find(item=>item.id===id)?.name||id;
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
  body+='<p>После входа дневник будет сохранён в вашем облачном хранилище.</p><form id="syncLogin" novalidate><label>Электронная почта<input type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></label><label>Пароль<input type="password" name="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required></label><label><input id="showLoginPassword" type="checkbox"> Показать пароль</label><button type="submit" class="primary">Войти</button><div id="loginResult" role="alert"></div></form>';
 }else{
  body+='<p>'+escape(email)+'</p>'+button('Сменить пароль','passwordPanel');
  if(conflicts.length){
   body+='<form id="syncConflicts">'+conflicts.map((item,i)=>`<fieldset><legend>${escape(describeConflict(item))}</legend><details><summary>На этом устройстве</summary><pre>${escape(conflictValue(item.here))}</pre></details><details><summary>В облаке</summary><pre>${escape(conflictValue(item.there))}</pre></details><label>Оставить<select name="choice${i}" required>${options([['','Выберите'],['local','На этом устройстве'],['cloud','В облаке']],'')}</select></label></fieldset>`).join('')+'<button class="primary">Сохранить выбор</button></form>';
  }else{
   body+='<div class="actions">'+button('Синхронизировать сейчас','syncNow')+button('Выйти','syncOut')+'</div>';
  }
 }
 show('<section id="syncPanel"><h2>Синхронизация</h2>'+body+button('Проверить связь','checkConnection')+'<div role="status" id="connectionResult"></div><p><a id="localBackup">Скачать копию с устройства (JSON)</a></p><small>Версия 2.6.5</small></section>');
 reflectSync();
 download($('#localBackup'),JSON.stringify(diaryData(state),null,2),'json');
}
function reflectSync(){
 const control=$('#syncPanel [data-act="syncNow"]');
 if(!control)return;
 control.disabled=syncStatus.kind==='working';
 control.textContent=control.disabled?'Синхронизация…':'Синхронизировать сейчас';
}
function cloudStatus(next){
 const previous=syncStatus;
 syncStatus=next;
 const control=$('#syncControl');
 control.dataset.status=next.kind;
 control.textContent=next.kind==='conflict'?'Разрешить расхождения':next.kind==='ready'?'Синхронизировано':next.kind==='offline'?'Без сети':'Синхронизация';
 control.title=next.message;
 $('#syncNotice').textContent=next.message;
 if(!$('#syncPanel')||!modal.open)return;
 if(previous?.email!==next.email||!sameValue(previous?.conflicts,next.conflicts))showSync();
 else $('#syncMessage').textContent=next.message;
 reflectSync();
}
document.addEventListener('submit',async ev=>{
 const form=ev.target;
 if(!['syncLogin','syncConflicts'].includes(form.id))return;
 ev.preventDefault();
 const data=new FormData(form);
 const submit=form.querySelector('button');
 if(submit.disabled)return;
 const login=form.id==='syncLogin';
 const result=login?form.querySelector('#loginResult'):$('#syncMessage');
 submit.disabled=true;
 try{
  if(login){
   const email=data.get('email').trim(),password=data.get('password');
   if(!email||form.elements.email.validity.typeMismatch)throw Error('Укажите полный адрес электронной почты.');
   if(!password)throw Error('Введите пароль.');
   form.querySelector('input:focus')?.blur();
   form.elements.password.type='password';
   form.querySelector('#showLoginPassword').checked=false;
   submit.textContent='Входим…';
   result.textContent='Ожидаем ответ сервиса…';
   await sync.signIn(email,password);
  }
  else await sync.run(syncStatus.conflicts.map((item,i)=>({...item,side:data.get('choice'+i)})));
 }catch(error){
  if(result?.isConnected){
   result.textContent=error.message;
   result.scrollIntoView({block:'nearest'});
  }
 }finally{submit.disabled=false;if(login)submit.textContent='Войти'}
});
document.addEventListener('submit',async ev=>{
 const form=ev.target;
 if(!['quick','newCycle','cardForm'].includes(form.id))return;
 ev.preventDefault();
 const data=Object.fromEntries(new FormData(form)),submit=form.querySelector('button.primary');
 submit.disabled=true;
 try{
  if(form.id==='quick'){
   const {id,i,count,base,date}=quick;
   if(date!==dates[index])throw Error('День изменился. Откройте подход заново.');
   if(!readySet(data,dayItems().find(e=>e.id===id).block)||Object.values(data).some(v=>v&&!/^-?\d+([.,]\d+)?$/.test(v))){
    $('#quickError').textContent='Укажите числовой результат. Для силовых и компрессии нужны повторения.';return;
   }
   await record(id,entry=>{
    if(!sameValue(entry.sets[i]||{},base))throw Error('Подход изменился. Откройте его заново.');
    while(entry.sets.length<=i)entry.sets.push({});
    entry.sets[i]={...base,...data};
    if(entry.pendingLoads)delete entry.pendingLoads[i];
    (entry.checked??={})[i]=true;
    if(i+1===count)changeCheck(entry,dayItems().find(e=>e.id===id),'all');
   });
   if(i+1<count){oneSet(id,i+1);return}
  }else if(form.id==='newCycle'){
   await change(s=>addCycle(s,data.start,Number(data.weeks),data.source),false);
   selectCycle(data.start);render();
  }else{
   const item={id:pendingLibrary?.id||crypto.randomUUID(),day:0,active:true,feeling:'',...data,name:data.name.trim()};
   if(!item.name||item.link&&!safeLink(item.link))throw Error('Проверьте название и ссылку.');
   const k=libraryKey(item);
   await change(s=>{
    const found=library(s,selected).find(e=>libraryKey(e)===k);
    if(!pendingLibrary&&found)throw Error('Такая карточка уже есть в библиотеке.');
    if(pendingLibrary&&!sameValue(found,pendingLibrary))throw Error('Карточка изменилась. Откройте её снова.');
    (s.settings.library??={})[k]=item;
   },false);
   search=item.name;libraryBlock=item.block;render();
  }
  modal.close();
 }catch(err){alert(err.message)}finally{submit.disabled=false}
});
function editor(item){
 editingCycle=selected;
 editBaseline=structuredClone(item);
 show(`<form id="editor"><h2>${item.id?'Редактирование':'Новое упражнение'} · ${days[item.day]}</h2><label>Название<input name="name" required value="${escape(item.name)}"></label><label>Тренировочный блок<select name="block">${options(blocks.map(b=>[b,b]),item.block)}</select></label>${targetFields(item)}${['technique','feeling'].map(k=>`<label>${properties[k]}<textarea name="${k}">${escape(item[k])}</textarea></label>`).join('')}<label><input name="active" type="checkbox" ${item.active?'checked':''}> Включено в программу</label><button class="primary">Сохранить</button></form>`);
}
document.addEventListener('submit',async ev=>{
 if(ev.target.id!=='editor')return;ev.preventDefault();
 const form=new FormData(ev.target),base=editBaseline;
 const item={...base,...Object.fromEntries(form),active:form.has('active'),name:form.get('name').trim(),id:base.id||crypto.randomUUID()};
 if(!item.name||editingCycle!==selected){alert('Проверьте название и выбранный цикл.');return}
 try{await editPlan(plan=>{
 const i=plan.findIndex(e=>e.id===base.id);
 if(base.id && JSON.stringify(plan[i])!==JSON.stringify(base))throw Error('Упражнение изменено в другой вкладке. Откройте его снова.');
 if(i<0)plan.push(item);else plan[i]=item;
 });if(tab===3){tab=2;render();window.scrollTo(0,0)}modal.close()}catch(e){alert(e.message)}
});
function record(id,transform,redraw=true){
 const date=dates[index],snapshot=dayItems().find(e=>e.id===id);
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
view.addEventListener('keydown',e=>{
 if(e.key!=='Enter'||!e.target.dataset.metric||e.isComposing)return;
 e.preventDefault();
 const inputs=[...e.target.closest('article').querySelectorAll('[data-metric]')];
 const next=inputs[inputs.indexOf(e.target)+1];
 if(next){next.focus();next.select()}else e.target.blur();
});
document.addEventListener('input',e=>{
 const field=e.target;
 if(field.id==='search'){search=field.value;$('#catalog').innerHTML=cards();return}
 if(field.hasAttribute('data-note')){
  const note=field.value;
  record(field.closest('article').dataset.entry,entry=>{entry.note=note},false).catch(fail);return;
 }
 if(!field.dataset.metric)return;
 resetSuggestion(field);
 const i=Number(field.dataset.set),k=field.dataset.metric,v=field.value;
 const article=field.closest('article');
 record(article.dataset.entry,entry=>writeMetric(entry,i,k,v),false).then(()=>updateCard(article)).catch(fail);
});
document.addEventListener('change',async e=>{try{
 const el=e.target,v=el.value;
 if(el.id==='showLoginPassword'){el.form.elements.password.type=el.checked?'text':'password';return}
 if(el.hasAttribute('data-done')){const checked=el.checked;await record(el.closest('article').dataset.entry,entry=>{entry.done=checked;delete entry.checked},false);updateCard(el.closest('article'));return}
 if(el.id==='proposalFile'){
  if(!el.files.length)return;
  const file=el.files[0];
  $('#proposalText').value='';
  $('#proposalError').textContent='';
  if(file.size>262144){$('#proposalError').textContent='Выберите файл до 256 КБ.';return}
  const area=$('#proposalText');
  const text=await file.text();
  if(area.isConnected&&el.files[0]===file)area.value=text;
  return;
 }
 if(el.id==='restore'){
  if(!el.files.length)return;
  const data=JSON.parse(await el.files[0].text());if(!validBackup(data))throw Error('Файл не является резервной копией этого цикла.');
  const question=syncStatus?.email?'Заменить дневник резервной копией и применить изменения при синхронизации?':'Заменить дневник на этом устройстве данными резервной копии?';
  if(!confirm(question))return;
  state=await transaction(db,s=>({...diaryData(data),sync:s.sync}));clearUndo();
  selectCycle();filterBlock=filterExercise='';modal.close();render();statusText();sync?.schedule();return;
 }
 switch(el.id){
 case 'from':case 'to':case 'includeExchange':case 'includeNotes':preview();return;
 case 'targetDay':editDay=Number(v);return;
 case 'libraryBlock':libraryBlock=v;break;
 case 'cycle':selectCycle(v);filterBlock=filterExercise='';break;
 case 'week':index=Number(v)*7+index%7;break;
 case 'filterBlock':filterBlock=v;filterExercise=measure='';weekA=weekB=undefined;break;
 case 'filterExercise':filterExercise=v;measure='';weekA=weekB=undefined;filtersExpanded=false;break;
 case 'measure':measure=v;if(v==='days')resolution='week';break;
 case 'weekA':if(weekB===Number(v))weekB=weekA;weekA=Number(v);break;
 case 'weekB':if(weekA===Number(v))weekA=weekB;weekB=Number(v);break;
 case 'comparison':comparison=v;break;
 case 'compareA':compareA=Number(v);break;
 case 'compareB':compareB=Number(v);break;
 default:return;
 }render()
 }catch(err){fail(err);if(modal.open)alert(err.message)}});
modal.addEventListener('close',()=>{proposal=null;for(const a of modal.querySelectorAll('a[download]'))URL.revokeObjectURL(a.href)});
$('#close').onclick=()=>modal.close();
$('#backup').onclick=async()=>{state=await transaction(db);exportPanel()};
document.addEventListener('click',async e=>{const b=e.target.closest('[data-act]');if(!b)return;
 const {act,value}=b.dataset;
 try{switch(act){
 case 'theme':themeDialog();return;
 case 'setTheme':setTheme(value,true);modal.close();return;
 case 'outgoing':exportPanel();return;
 case 'incoming':importPanel();return;
 case 'checkProposal':previewProposal();return;
 case 'editProposal':importPanel(proposal.text);return;
 case 'applyProposal':await commitProposal(b);return;
 case 'undoProposal':await undoProposal();return;
 case 'advance':advance(value);return;
 case 'history':{
  const list=b.closest('article').querySelector('.ref');
  list.hidden=!list.hidden;
  b.setAttribute('aria-expanded',String(!list.hidden));
  b.textContent=b.textContent.slice(0,-1)+(list.hidden?'▾':'▴');
  return;
 }
 case 'offer':offerPrevious(b.closest('article'));return;
 case 'copyLoads':case 'checkAll':case 'checkRow':{
  const article=b.closest('article');
  let message='';
  try{
   await record(article.dataset.entry,(entry,item)=>{
    if(act==='copyLoads'){
     const n=copyLoads(entry,item);
     if(!n)throw Error('Введите вес выше пустого поля.');
     message='Вес скопирован. Для записи укажите повторения.';
    }else{
     if(act==='checkAll'&&!entry.sets.some(s=>readySet(s,item.block)))throw Error('Сначала введите результат подхода.');
     const offers=act==='checkRow'?[...b.closest('.set-row').querySelectorAll('[data-offer]')]:[];
     if(offers.length)confirmSuggestions(entry,item,+value,Object.fromEntries(offers.map(f=>[f.dataset.metric,f.dataset.offer])));
     else changeCheck(entry,item,act==='checkAll'?'all':Number(value));
    }
   },false);
   updateCard(article,message);
  }catch(err){
   article.querySelector('[data-hint]').textContent=err.message;
  }
  return;
 }
 case 'cycleNew':newCycle();return;
 case 'pick':search=libraryBlock='';tab=3;window.scrollTo(0,0);break;
 case 'deleteCard':
  if(confirm('Удалить сохранённую карточку? Упражнения из плана останутся в библиотеке.')){
   await change(s=>{
    if(!sameValue(s.settings.library?.[value],pendingLibrary))throw Error('Карточка изменилась. Откройте её снова.');
    delete s.settings.library[value];
   });
   modal.close();
  }
  return;
 case 'createCard':cardEditor();return;
 case 'card':case 'useCard':{
  const item=library(state,selected).find(e=>libraryKey(e)===value);
  if(!item)throw Error('Карточка изменилась. Откройте библиотеку снова.');
  if(act==='card')cardEditor(item);
  else{
   const {name,block,sets,goal,seconds,technique}=item;
   editor({name,block,sets,goal,seconds,technique,day:editDay,active:true,feeling:''});
  }
  return;
 }
 case 'oneSet':oneSet(value);return;
 case 'quickPrev':oneSet(quick.id,quick.i-1);return;
 case 'repeat':{
  for(const field of modal.querySelectorAll('.stepper input'))field.value=quick.previous[field.name]??'';
  return;
 }
 case 'step':{
  const field=b.parentElement.querySelector('input');
  const n=Number((field.value||quick.previous?.[field.name]||'0').replace(',','.'))+Number(value);
  field.value=String(Number((Number.isFinite(n)?n:0).toFixed(3))).replace('.',',');return;
 }
 case 'range':{
  const week=Math.floor(index/7)*7;
  $('#from').value=value==='week'?dates[week]:value==='cycle'?selected:state.cycle[0];
  $('#to').value=value==='week'?dates[week+6]:value==='cycle'?active().end:cycles(state).at(-1).end;
  preview();return;
 }
 case 'copy':{
  try{await navigator.clipboard.writeText($('#preview').value);$('#result').textContent='Скопировано. Вставьте текст в чат.'}
  catch{$('#preview').select();$('#result').textContent='Выделенный текст можно скопировать вручную.'}
  return;
 }

 case 'tab':
  builder.leave();
  if(tab===0&&[2,3].includes(Number(value)))editDay=index%7;
  tab=Number(value);render();window.scrollTo(0,0);return;
 case 'progressPage':
  if(progressPage!==value){weekA=weekB=undefined;if(measure.endsWith('Mean'))measure=measure.slice(0,-4)}
  progressPage=value;render();return;
 case 'cycleChart':{
  const filters=[filterBlock,filterExercise,measure.replace(/Mean$/,'')];
  selectCycle(value);
  [filterBlock,filterExercise,measure]=filters;
  progressPage='graphs';render();window.scrollTo(0,0);return;
 }
 case 'recordGraph':{
  filterExercise=value;
  filterBlock='';
  resolution='day';measure='';progressPage='graphs';filtersExpanded=false;
  weekA=weekB=undefined;
  render();window.scrollTo(0,0);return;
 }
 case 'resultDay':{
  const c=cycles(state).find(c=>c.start<=value&&value<=c.end);
  const target=state.entries[key(value,b.dataset.entryId)];
  if(!c||!target)return;
  if(!dates.includes(value))selectCycle(c.start);
  openBlocks.add(target.snapshot.block);
  tab=0;index=dates.indexOf(value);render();
  const article=view.querySelector(`article[data-entry="${target.id}"]`);
  if(article){
   article.closest('details').open=true;
   article.scrollIntoView({block:'start'});
  }else window.scrollTo(0,0);
  return;
 }
 case 'toggleFilters':{
  filtersExpanded=!filtersExpanded;
  b.setAttribute('aria-expanded',String(filtersExpanded));
  b.textContent=filtersExpanded?'Свернуть ▴':'Фильтры ▾';
  $('#progressFilters').classList.toggle('expanded',filtersExpanded);
  return;
 }
 case 'trend':{
  progressPage='graphs';filtersExpanded=false;
  const e=dayItems().find(item=>item.id===value);
  if(!e)return;
  const item=state.entries[key(dates[index],value)]?.snapshot||e;
  filterBlock=item.block;filterExercise=libraryKey(item);
  measure='';resolution='day';weekA=weekB=undefined;
  tab=1;render();window.scrollTo(0,0);return;
 }
 case 'period':resolution=value;if(value==='day'&&measure==='days')measure='sets';render();return;
 case 'inspectWeek':{
  if(!$('#weeks'))return;
  weekB=Math.max(1,Number(value));
  weekA=weekB-1;
  render();$('#weeks').scrollIntoView({block:'start'});return;
 }
 case 'jump':{
  if(!dates.includes(value))selectCycle();
  const target=tab===1&&filterExercise?Object.values(state.entries).find(e=>e.date===value&&libraryKey(e.snapshot)===filterExercise):null;
  if(tab===1&&(target||filterBlock))openBlocks.add(target?.snapshot.block||filterBlock);
  tab=0;index=dates.indexOf(value);render();
  const dest=target&&view.querySelector(`article[data-entry="${target.id}"]`);
  if(dest){
   dest.closest('details').open=true;dest.scrollIntoView({block:'start'});
  }else window.scrollTo(0,0);
  return;
 }
 case 'date':index=Number(value);break;
 case 'editDay':editDay=Number(value);break;
 case 'new':editor({day:editDay,active:true,block:'Силовая часть',sets:'1'});return;
 case 'edit':editor(planNow().find(e=>e.id===value));return;
 case 'deleteSet':await deleteSet(b,Number(value));return;
 case 'restoreSet':await restoreSet();return;
 case 'set':await record(value,(entry,item)=>{while(entry.sets.length<Math.max(1,Number(item.sets)))entry.sets.push({});entry.sets.push({});if(entry.done){entry.checked=Object.fromEntries(entry.sets.flatMap((set,i)=>filled(set)?[[i,true]]:[]));entry.done=false}});return;
 case 'remove':if(confirm('Удалить упражнение из плана? Записанные результаты сохранятся.'))await editPlan(p=>{const i=p.findIndex(e=>e.id===value);if(i>=0)p.splice(i,1)});return;
 case 'up':case 'down':{const list=planNow().filter(e=>e.day===editDay),i=list.findIndex(e=>e.id===value);await reorder(value,list[i+(act==='up'?-1:1)].id);return}
 case 'syncOpen':showSync();return;
 case 'passwordPanel':{
  const email=syncStatus.email;
  show(`<h2>Сменить пароль дневника</h2><p>${escape(email)}</p>
  <p>На других устройствах может потребоваться повторный вход. Сохраните локальные копии записей перед сменой.</p>
  <form id="accountPassword">
  <label>Новый пароль<input type="password" autocomplete="new-password" name="newPass" minlength="12" required placeholder="От 12 символов"></label>
  <label>Повторите пароль<input type="password" autocomplete="new-password" name="again" required></label>
  <p role="alert"></p>
  <details><summary>Если сервис запросил код</summary><button type="button" id="getNonce">Получить код по почте</button>
  <label>Код подтверждения<input name="nonce" autocomplete="one-time-code" inputmode="numeric"></label></details>
  <button type="submit" class="primary">Сохранить новый пароль</button></form>`);
  const form=$('#accountPassword'),info=form.querySelector('p'),get=$('#getNonce');
  async function perform(sendCode){
   const fields=form.elements;
   if(!sendCode&&fields.newPass.value!==fields.again.value){info.textContent='Пароли не совпадают.';return}
   const submit=form.querySelector('[type=submit]');
   if(submit.disabled)return;
   submit.disabled=get.disabled=true;
   info.textContent=sendCode?'Запрашиваем код…':'Сохраняем…';
   try{
    await sync.passwordAction(email,sendCode?undefined:fields.newPass.value,fields.nonce.value.trim());
    if(!form.isConnected)return;
    if(sendCode)info.textContent='Проверьте почту и введите код ниже.';
    else show('<h2>Пароль дневника изменён</h2><p>Теперь войдите на телефоне с новым паролем.</p>'+button('К синхронизации','syncOpen'));
   }catch(err){
    info.textContent=err.message;
    if(err.message.includes('код'))form.querySelector('details').open=true;
   }finally{submit.disabled=get.disabled=false}
  }
  get.onclick=()=>perform(true);
  form.onsubmit=event=>{event.preventDefault();perform(false)};
  return;
 }
 case 'checkConnection':{
  const result=$('#connectionResult');
  b.disabled=true;
  result.textContent='Проверяем связь без отправки данных дневника…';
  try{result.textContent=await sync.checkConnection()}finally{b.disabled=false}
  return;
 }
 case 'syncNow':await sync.run();return;
 case 'syncOut':await sync.signOut();return;

 }render()}catch(err){fail(err);alert(err.message)}
});
async function start(){
 db=await database();state=await transaction(db);
 if(!state)state=await transaction(db,s=>s||initial());
 selectCycle();render();statusText();
 if(syncConfig){
  $('#syncControl').hidden=false;
  sync=createSync(syncConfig,db,{onState:cloudState,onStatus:cloudStatus});
  sync.start();
 }
 if('serviceWorker' in navigator){await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;offline=true;statusText()}
}
const builder=createBuilder({getState:()=>state,active,render,change,
 finish(start){selectCycle(start);editDay=0;tab=2;render();window.scrollTo(0,0)},
 modal,show,escape,options,summary,period,targetFields});
start().catch(fail);
