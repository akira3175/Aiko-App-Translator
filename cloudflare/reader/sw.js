const cacheName='aiko-reader-v1';
const shell=['/','/reader.js','/editor.js','/media.js','/reader.css','/diff.js','/manifest.webmanifest','/icon.svg','/assets/favicon-48.png','/features/favicon.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(k=>k.startsWith('aiko-reader-')&&k!==cacheName).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.destination==='image'&&url.origin!==location.origin&&url.protocol==='https:'){
    if(url.searchParams.has('_aiko_retry'))return;
    e.respondWith((async()=>{
      const cache=await caches.open('reader-public-images');
      const hit=await cache.match(e.request);
      if(hit)return hit;
      const res=await fetch(e.request);
      if(res.ok||res.type==='opaque')await cache.put(e.request,res.clone()).catch(()=>{});
      return res;
    })());
    return;
  }
  if(e.request.method==='GET'&&url.origin===location.origin&&shell.includes(url.pathname))
    e.respondWith(caches.open(cacheName).then(c=>c.match(url.pathname)).then(hit=>hit||fetch(e.request)));
});
