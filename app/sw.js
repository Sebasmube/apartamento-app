const V = 'apto-1.4.2';
const BASE = ['./', 'index.html', 'estilos.css', 'manifest.webmanifest', 'uvr.json', 'icons/180.png', 'icons/192.png', 'js/ui.js', 'js/motor.js', 'js/datos.js', 'js/almacen.js', 'js/nube.js', 'js/diccionario.js', 'js/config.js', 'js/inflacion.js', 'js/lector.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'vendor/qrcode.mjs', 'vendor/jsQR.js'];
// Los lectores de PDF y QR pesan mucho y casi nunca cambian: se copian de la versión anterior y no frenan la actualización.
const PESADOS = BASE.filter(u => u.startsWith('vendor/')), LIVIANOS = BASE.filter(u => !u.startsWith('vendor/'));
const pesados = async () => { const c = await caches.open(V); await Promise.all(PESADOS.map(async u => { if (await c.match(u)) return; const r = await caches.match(u) || await fetch(u).catch(() => null); if (r?.ok) await c.put(u, r.clone()); })); };
const antigua = k => { const m = /^apto-(\d+)\.(\d+)\.(\d+)$/.exec(k); return !!m && (+m[1] * 1e4 + +m[2] * 100 + +m[3]) < 10402; };
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(V); await c.addAll(LIVIANOS.map(u => new Request(u, { cache: 'reload' })));
  await Promise.all(PESADOS.map(async u => { const r = await caches.match(u); if (r) await c.put(u, r); })); await self.skipWaiting();
})()));
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const k = (await caches.keys()).filter(x => x !== V), vieja = k.some(antigua); await Promise.all(k.map(x => caches.delete(x))); await self.clients.claim();
    // Hasta la 1.4.1 la pantalla abierta no se recargaba por sí misma.
    if (vieja) for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate?.(w.url).catch(() => {});
  })());
});
self.addEventListener('message', e => { if (e.data === 'completar') e.waitUntil(pesados()); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('.ics')) return;
  if (u.pathname.endsWith('uvr.json')) return e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put('uvr.json', k)); } return r; }).catch(() => caches.match('uvr.json')));
  e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
