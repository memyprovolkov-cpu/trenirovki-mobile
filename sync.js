import {transaction,validBackup} from './model.js';
import {diaryData,mergeDiary,sameValue} from './sync-merge.js';

const table = '/rest/v1/workout_diaries';
const storageKey = 'trenirovki-sync-session';

export function createSync(config, db, {onState, onStatus}) {
  const available = !!(config?.url && config?.key);
  const namespace = config?.url ?? '';
  let timer;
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
  const lock = fn => navigator.locks.request('trenirovki-sync',fn);

  async function request(path, options = {}) {
    const headers = {apikey:config.key};
    if (options.token) headers.Authorization = 'Bearer ' + options.token;
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.returnRow) headers.Prefer = 'return=representation';
    const response = await fetch(config.url + path, {
      method:options.method, headers, body:options.body && JSON.stringify(options.body),
      signal:AbortSignal.timeout(12000), cache:'no-store'
    });
    if (!response.ok) {
      const error = new Error('Сервис вернул ошибку ' + response.status);
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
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
    return lock(async () => {
      const user = session();
      if (!user) return;
      if (!navigator.onLine) { status('offline','Записи сохраняются на устройстве.'); return; }
      status('working','Синхронизация…');
      savedChoices = [...choices,...savedChoices];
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
        throw new Error('Дневник обновляется на другом устройстве.');
      } catch {
        if (session()) status('error','Копия сохранена на устройстве. Синхронизация повторится.');
      }
    });
  }

  function schedule(delay = 650) {
    if (!available || !session()) return;
    clearTimeout(timer);
    timer = setTimeout(()=>run(),delay);
  }
  function start() {
    if (!available) { status('unavailable','Хранилище пока не подключено.'); return; }
    if (!session()) status('signed-out','Войдите на обоих устройствах для синхронизации.');
    schedule(0);
    setInterval(() => { if (!document.hidden) schedule(0); },30000);
    window.addEventListener('online',()=>schedule(0));
    window.addEventListener('offline',()=>{ if (session()) status('offline','Записи сохраняются на устройстве.'); });
    document.addEventListener('visibilitychange',()=>{ if (!document.hidden) schedule(0); });
  }

  async function signIn(email,password) {
    await lock(async () => {
      const login = await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
      const state = await transaction(db);
      if (state.sync?.owner && state.sync.owner !== JSON.stringify([namespace,login.user.id])) {
        throw new Error('Этот дневник связан с другой учётной записью.');
      }
      save(login);
    });
    await run();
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
  return {start, schedule, run, signIn, signOut};
}
