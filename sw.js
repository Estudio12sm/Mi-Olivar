// Al publicar cambios, sube este número.
const V = 'olivar-v13';
const BASE = ['./', 'index.html', 'estilo.css', 'config.js', 'nube.js', 'app.js', 'cuentas.js', 'lectura.js', 'lib/zxing.js', 'lib/zxing.wasm', 'lib/capacitor.js', 'lib/social-login.js', 'manifest.webmanifest',
  'lib/leaflet.js', 'lib/leaflet.css', 'lib/images/layers.png', 'lib/images/layers-2x.png',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(V).then(c => c.addAll(BASE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('olivar-') && k !== V).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) e.respondWith(propio(e.request));
});

// App: primero internet (para recibir cambios); si tarda más de 3 s o no hay, la copia guardada.
async function propio(req) {
  // Los lectores de facturas (8 MB) se guardan aparte y se descargan una sola vez.
  if (req.url.includes('/lib/ocr/')) { const l = await caches.open('lectores-1'), g = await l.match(req.url); if (g) return g; const r = await fetch(req); if (r.ok) l.put(req.url, r.clone()); return r; }
  const c = await caches.open(V);
  const red = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
  red.catch(() => {});
  const guardado = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await c.match('index.html'));
  if (!guardado) return red;
  return Promise.race([red, new Promise(ok => setTimeout(() => ok(guardado), 3000))]).catch(() => guardado);
}
