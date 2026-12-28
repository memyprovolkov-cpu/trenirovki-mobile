const cacheName='trenirovki-shell-v02.6.1';
const shell=['./','./index.html','./style.css','./app.js','./builder.js','./analytics.js','./model.js','./export.js','./exchange.js','./manifest.webmanifest','./icon.svg','./sync.js','./sync-merge.js','./sync-config.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell.map(path=>new Request(path,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('trenirovki-shell-') && k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(!shell.some(path=>new URL(path,self.registration.scope).href===url.href))return;
  event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(event.request)) || fetch(event.request)));
});
