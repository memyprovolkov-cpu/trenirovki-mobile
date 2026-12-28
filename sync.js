import {transaction,validBackup} from './model.js';
import {diaryData,mergeDiary,sameValue} from './sync-merge.js';

const table = '/rest/v1/workout_diaries';
const storageKey = 'trenirovki-sync-session';

export function createSync(config, db, {onState, onStatus}) {
  const available = !!(config?.url && config?.key);
  const namespace = config?.url ?? '';
  let timer,inFlight,dirty=false;
  let waitingSince=0;
  let conflicts = [];
  let savedChoices = [];

  const session = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return saved?.url === namespace ? saved : null;
    } catch { return null; }
  };
  const save = value => localStorage.setItem(storageKey,JSON.stringify({...value,url:namespace}));
  const status = (kind,message) => onStatus({kind,message,email:session()?.user?.email,conflicts});
  const busyMessage='Синхронизация занята. Закройте другие окна «Тренировок» на этом устройстве и повторите действие.';
  async function lock(fn) {
    if (!navigator.locks?.request) throw Error('Обновите браузер и откройте приложение в обычном окне.');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try {
      return await navigator.locks.request('trenirovki-sync',{signal:controller.signal},()=>{
        clearTimeout(timer);
        return fn();
      });
    } catch (error) {
      if(controller.signal.aborted)throw Error(busyMessage);
      throw error;
    } finally {clearTimeout(timer)}
  }

  function explain(error) {
    if (error.name==='QuotaExceededError') return 'Недостаточно места на устройстве. Освободите место, сохранив данные приложения.';
    if (error.name==='InvalidStateError'||error.name==='TransactionInactiveError') return 'Локальное хранилище недоступно. Закройте приложение и откройте снова.';
    if (error.network) return error.name==='TimeoutError'||error.name==='AbortError'
      ? 'Сервер не ответил вовремя. Попробуйте другую сеть.'
      : 'Нет соединения с облаком. Проверьте Wi-Fi или мобильную сеть.';
    if (error.status===429) return 'Слишком много запросов (429). Повторите через минуту.';
    if (error.status===401) return 'Сеанс не принят (401). Войдите снова в тот же аккаунт.';
    if (error.status===403) return 'Доступ к облаку отклонён (403).';
    if (error.status===413) return 'Превышен размер запроса (413).';
    if (error.status) return 'Сервис вернул ошибку '+error.status+'.';
    if (error.name==='SyntaxError') return 'Сервер вернул неожиданный ответ.';
    if (error.name==='RevisionError') return 'Дневник изменился во время передачи. Повторите синхронизацию.';
    return 'Ошибка приложения ('+(['TypeError','RangeError','SecurityError','UnknownError'].includes(error.name)?error.name:'другая')+').';
  }

  async function request(path, options = {}) {
    const stage = path.startsWith('/auth/') ? 'Вход' : options.body ? 'Отправка' : 'Загрузка';
    try {
      return await send(path,options);
    } catch (error) {
      // Only retry reads. A timed-out write may already have reached the server.
      if (!options.method && error.network && navigator.onLine && !document.hidden) {
        await new Promise(resolve=>setTimeout(resolve,900));
        try { return await send(path,options); } catch (retry) { error=retry; }
      }
      error.stage=stage;
      throw error;
    }
  }

  async function send(path, options) {
    const headers = {apikey:config.key};
    if (options.token) headers.Authorization = 'Bearer ' + options.token;
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.returnRow) headers.Prefer = 'return=representation';
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),25000);
    const body=options.body && JSON.stringify(options.body);
    let response,content;
    try {
      response=await fetch(config.url+path,{
        method:options.method,headers,body,signal:controller.signal,cache:'no-store'
      });
      if(response.status!==204 && (response.ok || path.startsWith('/auth/')))content=await response.text();
    } catch (error) {
      error.network=true;
      throw error;
    } finally { clearTimeout(timeout); }
    if (!response.ok) {
      const error = new Error('Сервис вернул ошибку ' + response.status);
      error.status = response.status;
      if(content){
        try {
          const info=JSON.parse(content);
          error.authCode=info.error_code||info.code;
        } catch { /* Keep the HTTP status for non-JSON responses. */ }
      }
      throw error;
    }
    return response.status === 204 || (path==='/auth/v1/reauthenticate'&&!content) ? null : JSON.parse(content);
  }

  async function accessToken(user, force = false) {
    if (!force && user.expires_at * 1000 > Date.now() + 60000) return user.access_token;
    try {
      const renewed = await request('/auth/v1/token?grant_type=refresh_token',{
        method:'POST',body:{refresh_token:user.refresh_token}
      });
      save(renewed);
      return renewed.access_token;
    } catch (error) {
      if ([400,401,403].includes(error.status)) {
        localStorage.removeItem(storageKey);
        status('signed-out','Войдите снова для синхронизации.');
      }
      throw error;
    }
  }

  function run(choices = []) {
    if (!available || !session()) return Promise.resolve();
    if(inFlight){
      if(choices.length)return inFlight.then(()=>run(choices));
      return inFlight;
    }
    clearTimeout(timer);
    savedChoices=[...choices,...savedChoices];
    // Don't queue more work behind a slow read or another tab.
    if(!navigator.locks?.request){
      status('error','Обновите браузер и откройте приложение в обычном окне.');
      return Promise.resolve();
    }
    inFlight=navigator.locks.request('trenirovki-sync',{ifAvailable:true},async held=>{
      const user = session();
      if(!user)return;
      if(!held){
        waitingSince ||= Date.now();
        const blocked=Date.now()-waitingSince>15000;
        status('waiting',blocked?'Закройте другие окна «Тренировок» на этом устройстве. Повторим автоматически.':'Ожидаем другую вкладку. Повторим автоматически.');
        if(!document.hidden)schedule(blocked?5000:1500);
        return;
      }
      waitingSince=0;
      if (!navigator.onLine) { status('offline','Записи сохраняются на устройстве.'); return; }
      status('working','Синхронизация…');

      try {
        const owner = JSON.stringify([namespace,user.user.id]);
        let token = await accessToken(user);
        const rowPath = table + '?user_id=eq.' + encodeURIComponent(user.user.id);
        for (let attempt = 0; attempt < 4; attempt++) {
          const snapshot = await transaction(db);
          if (snapshot.sync?.owner && snapshot.sync.owner !== owner) {
            status('error','Этот дневник связан с другой учётной записью.');
            return;
          }
          let rows;
          try { rows = await request(rowPath + '&select=revision,payload',{token}); }
          catch (error) {
            if (error.status !== 401) throw error;
            token = await accessToken(session(),true);
            rows = await request(rowPath + '&select=revision,payload',{token});
          }
          const [row] = rows;
          if (row && (!validBackup(row.payload) || !/^[0-9a-f-]{36}$/.test(row.revision))) {
            status('error','Несовместимая версия дневника в хранилище.');
            return;
          }
          const local = diaryData(snapshot);
          const base = snapshot.sync?.base;
          if (!row && base) {
            status('error','Копия в хранилище исчезла. Дневник сохранён на устройстве.');
            return;
          }
          const merged = row ? mergeDiary(base,local,row.payload,savedChoices) : {data:local,conflicts:[]};
          conflicts = merged.conflicts;
          if (conflicts.length) {
            status('conflict','Выберите, какие значения сохранить.');
            return;
          }
          if (!validBackup(merged.data)) {
            status('error','Проверьте даты циклов и записей. Данные сохранены на устройстве.');
            return;
          }
          if (!row || !sameValue(merged.data,row.payload)) {
            const revision = crypto.randomUUID();
            const payload = {revision,payload:merged.data};
            try {
              const result = await request(row ? rowPath + '&revision=eq.' + row.revision : table,{
                method:row ? 'PATCH' : 'POST',
                token,
                body:row ? payload : {...payload,user_id:user.user.id},
                returnRow:true
              });
              if (result.length !== 1) continue;
            } catch (error) {
              if (error.status === 409) continue;
              throw error;
            }
          }
          let concurrentConflict = false;
          const updated = await transaction(db,current => {
            const next = mergeDiary(local,diaryData(current),merged.data);
            if (next.conflicts.length || !validBackup(next.data)) {
              concurrentConflict = true;
              return current;
            }
            return {...next.data,sync:{owner,base:structuredClone(merged.data)}};
          });
          onState(updated);
          savedChoices = [];
          if (concurrentConflict || !sameValue(diaryData(updated),merged.data)) {
            schedule();
            status('working','Сохраняются новые изменения…');
          } else {
            status('ready','Синхронизировано · ' + new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}));
          }
          return;
        }
        throw new DOMException('','RevisionError');
      } catch (error) {
        if (session()) status('error',(error.stage||'Обработка дневника')+' · '+explain(error)+' Копия на устройстве.');
      }
    }).catch(error=>status('error',explain(error))).finally(()=>{
      inFlight=null;
      if(dirty){dirty=false;schedule()}
    });
    return inFlight;
  }

  function schedule(delay = 650) {
    if (!available || !session()) return;
    if(inFlight&&delay===0)return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(inFlight)dirty=true;
      else run();
    },delay);
  }
  function start() {
    if (!available) { status('unavailable','Хранилище пока не подключено.'); return; }
    if (!session()) status('signed-out','Войдите на обоих устройствах для синхронизации.');
    schedule(0);
    setInterval(() => { if (!document.hidden) schedule(0); },30000);
    window.addEventListener('pageshow',event=>{ if(event.persisted)schedule(0); });
    window.addEventListener('online',()=>schedule(0));
    window.addEventListener('offline',()=>{ if (session()) status('offline','Записи сохраняются на устройстве.'); });
    document.addEventListener('visibilitychange',()=>{ if (!document.hidden) schedule(0); });
  }

  async function checkConnection() {
    try {
      const settings=await send('/auth/v1/settings',{});
      return settings?.external?.email?'Связь с сервисом входа есть. Вход по почте включён.':'Сервис не подтвердил доступность входа по почте.';
    } catch(error) {return explain(error)}
  }

  async function signIn(email,password) {
    try {
      await lock(async () => {
      const login = await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
      if (!login?.user?.id || !login.access_token || !login.refresh_token) throw Error('Сервис не подтвердил вход. Повторите попытку.');
      const state = await transaction(db);
      if (state.sync?.owner && state.sync.owner !== JSON.stringify([namespace,login.user.id])) {
        throw new Error('Этот дневник связан с другой учётной записью.');
      }
      save(login);
      if(!session())throw Error('Браузер не сохранил вход. Разрешите хранение данных сайта.');
      status('working','Вход выполнен. Подключаем дневник…');
      });
    } catch(error) {
      if(error.authCode==='invalid_credentials')throw Error('Почта или пароль не подошли. Сверьте адрес в разделе «Синхронизация» на компьютере и введите пароль дневника вручную.');
      if(error.authCode==='email_not_confirmed')throw Error('Адрес почты не подтверждён. Проверьте письмо для подтверждения аккаунта.');
      if(error.authCode==='user_banned')throw Error('Доступ к аккаунту ограничен администратором.');
      if(error.authCode==='email_provider_disabled')throw Error('Вход по почте отключён в настройках сервиса.');
      if(error.status===400)throw Error('Вход отклонён (400). Сервис не уточнил причину.');
      if(error.status===401)throw Error('Сервис отклонил запрос входа (401).');
      if(error.name==='SecurityError')throw Error('Браузер ограничил доступ к хранилищу сайта.');
      if(error.name==='Error'&&!error.stage)throw error;
      throw Error(explain(error));
    }
    await run();
  }
  async function passwordAction(email, password, nonce) {
    return lock(async()=>{
      const user=session();
      if(!user?.user?.id||!email||user.user.email!==email)throw Error('Аккаунт изменился. Откройте синхронизацию снова.');
      const token=await accessToken(user);
      try {
        if(password===undefined){
          await send('/auth/v1/reauthenticate',{token,method:'GET'});
          return;
        }
        const updated=await send('/auth/v1/user',{token,method:'PUT',body:{password,...(nonce?{nonce}:{})}});
        if(updated?.id!==user.user.id)throw Error('Нет подтверждения изменения.');
      } catch(e) {
        const messages=new Map([
          ['same_password','Новый пароль совпадает с текущим. Выберите другой.'],
          ['weak_password','Выберите более сложный пароль.'],
          ['reauthentication_needed','Подтвердите смену пароля. Запросите код ниже.'],
          ['reauthentication_not_valid','Код не подошёл или истёк. Запросите новый.']
        ]);
        if(e.network&&password!==undefined)throw Error('Ответ не получен. Проверьте новый пароль на телефоне перед повторной сменой.');
        throw Error(messages.get(e.authCode)||explain(e));
      }
    });
  }

  async function signOut() {
    await lock(async () => {
      const user = session();
      localStorage.removeItem(storageKey);
      conflicts = [];
      savedChoices = [];
      if (user && navigator.onLine) {
        try { await request('/auth/v1/logout?scope=local',{method:'POST',token:user.access_token}); }
        catch { /* The device has already discarded its session. */ }
      }
      status('signed-out','Вы вышли. Дневник сохранён на устройстве.');
    });
  }
  return {start, schedule, run, signIn, signOut, passwordAction, checkConnection};
}
