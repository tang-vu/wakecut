const CACHE='wakecut-v1-01';
const core=['./','index.html','style.css','physics.js','store.js','course.js','sound.js','draw.js','game.js','assets/hero.png','assets/sky.png','assets/mark.svg','assets/type/Barlow-SemiBold.ttf','assets/type/Barlow-ExtraBold.ttf','assets/type/BarlowCondensed-BlackItalic.ttf'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(core))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('wakecut-v1-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method==='GET'&&e.request.url.startsWith(self.registration.scope)){
   e.respondWith(caches.open(CACHE).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)));
 }
});
