// Red primero (datos frescos al abrir); sin conexión, lo último guardado. Solo archivos propios.
const C = 'sv-v20';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // siempre pregunta al servidor si hay versión nueva (sin usar la copia del navegador); sin red, lo guardado
  const pedir = e.request.mode === 'navigate' ? fetch(u.href, {cache: 'no-cache'}) : fetch(new Request(e.request, {cache: 'no-cache'}));
  e.respondWith(pedir.then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request)));
});
