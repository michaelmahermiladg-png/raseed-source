Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
const root = new URL(self.registration.scope);
const shell = new URL('index.html',root).href;
const assets = new Set([
  'app.mjs','backup.mjs','cloud.mjs','cloud-config.mjs','engine.mjs','forms.mjs','install.mjs','store.mjs',
  'style.css','ui.mjs','views.mjs','manifest.webmanifest','icons/raseed-192.png','icons/raseed-512.png'
].map(path=>new URL(path,root).href));
const cacheName = 'raseed-app-v2:'+root.pathname;

function isAppResponse(response, html) {
  return response.ok && !response.redirected &&
    (response.headers.get('content-type')||'').includes('text/html')===html;
}

self.addEventListener('install',event=>{
  event.waitUntil((async ()=>{
    const cache=await caches.open(cacheName);
    await cache.addAll([shell,...assets]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET') return;
  const url=new URL(request.url);
  url.search='';
  const page=request.mode==='navigate'&&(url.href===root.href||url.href===shell);
  if(!page&&!assets.has(url.href)) return;

  event.respondWith((async ()=>{
    const cache=await caches.open(cacheName);
    const key=page?shell:url.href;
    try {
      const response=await fetch(new Request(request,{cache:'no-cache'}));
      if(isAppResponse(response,page)) {
        try {await cache.put(key,response.clone());} catch { /* Online response is still available. */ }
      }
      return response;
    } catch {
      return (await cache.match(key))||Response.error();
    }
  })());
});