const V = 'apto-1.4.0';
const BASE = ['./', 'index.html', 'estilos.css', 'manifest.webmanifest', 'uvr.json', 'icons/180.png', 'icons/192.png', 'js/ui.js', 'js/motor.js', 'js/datos.js', 'js/almacen.js', 'js/nube.js', 'js/diccionario.js', 'js/config.js', 'js/inflacion.js', 'js/lector.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'vendor/qrcode.mjs', 'vendor/jsQR.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(BASE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('.ics')) return;
  if (u.pathname.endsWith('uvr.json')) return e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put('uvr.json', k)); } return r; }).catch(() => caches.match('uvr.json')));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
