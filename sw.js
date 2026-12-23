// Al publicar cambios, sube este número.
const V = 'olivar-v1', TESELAS = 'teselas-v1', MAX = 1500;
const BASE = ['./', 'index.html', 'estilo.css', 'config.js', 'app.js', 'manifest.webmanifest',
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
  if (u.hostname === 'www.ign.es') e.respondWith(tesela(e.request));
  else if (u.origin === location.origin) e.respondWith(propio(e.request));
});

// App: primero internet (para recibir cambios); si tarda más de 3 s o no hay, la copia guardada.
async function propio(req) {
  const c = await caches.open(V);
  const red = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
  red.catch(() => {});
  const guardado = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await c.match('index.html'));
  if (!guardado) return red;
  return Promise.race([red, new Promise(ok => setTimeout(() => ok(guardado), 3000))]).catch(() => guardado);
}

// Mapa: las zonas ya vistas quedan guardadas para el campo sin cobertura.
async function tesela(req) {
  const c = await caches.open(TESELAS), hay = await c.match(req.url);
  if (hay) return hay;
  try {
    const r = await fetch(req.url, { mode: 'cors' });
    if (r.ok) {
      await c.put(req.url, r.clone());
      if (Math.random() < .02) { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - MAX))) c.delete(x); }
    }
    return r;
  } catch { return fetch(req); }
}
