'use strict';
/* ===== Datos (IndexedDB) ===== */
const TABLAS = ['fincas', 'arboles', 'incidencias', 'gastos', 'fotos'];
const S = Object.fromEntries(TABLAS.map(t => [t, new Map()]));
let db;
const ESTADOS = {
  sano: ['Sano', '#5f8f2f'], vigilar: ['Vigilar', '#e0a100'], enfermo: ['Enfermo', '#d0342c'],
  roto: ['Roto', '#8b3fa8'], seco: ['Seco', '#4a3b2a']
};
const PROBLEMAS = ['No sé qué es', 'Repilo', 'Mosca del olivo', 'Prays (polilla)', 'Tuberculosis', 'Verticilosis (se seca)', 'Cochinilla / negrilla', 'Rama rota', 'Falta de agua', 'Golpe de maquinaria', 'Robo o daños', 'Otro'];
const CATEGORIAS = ['Abono / fertilizante', 'Tratamientos', 'Gasoil', 'Jornales', 'Agua y riego', 'Maquinaria y reparaciones', 'Poda', 'Recolección', 'Plantones', 'Seguros e impuestos', 'Otros'];

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nid = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
const vivos = t => [...S[t].values()].filter(r => !r.borrado);
const uno = (t, id) => { const r = S[t].get(id); return r && !r.borrado ? r : null; };
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fecha = f => String(f || '').split('-').reverse().join('/');
const eur = n => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(n || 0);
const cmp = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } } };

function abrirDB() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('mi-olivar', 1);
    r.onupgradeneeded = () => { TABLAS.forEach(t => r.result.createObjectStore(t, { keyPath: 'id' })); r.result.createObjectStore('blobs'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
const pide = r => new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
const tabla = (t, modo = 'readonly') => db.transaction(t, modo).objectStore(t);
function escribe(t, lista) {
  return new Promise((ok, mal) => {
    const tx = db.transaction(t, 'readwrite'); lista.forEach(r => tx.objectStore(t).put(r));
    tx.oncomplete = ok; tx.onerror = tx.onabort = () => mal(tx.error);
  });
}
let nCambios = 0; // apuntes tocados por la persona (no por la sincronización)
async function guarda(t, r, interno) {
  r = { ...r, id: r.id || nid(), mod: Date.now() };
  await escribe(t, [r]); S[t].set(r.id, r); if (!interno) marcaPendiente(); return r;
}
const borra = (t, id) => { const r = S[t].get(id); return r && guarda(t, { ...r, borrado: true }); };
const leeBlob = id => pide(tabla('blobs').get(id));
const ponBlob = (id, b) => pide(tabla('blobs', 'readwrite').put(b, id));
const quitaBlob = id => pide(tabla('blobs', 'readwrite').delete(id));

/* ===== Utilidades ===== */
let tAviso;
function aviso(m, ms = 3500) { const a = $('#aviso'); a.textContent = m; a.classList.add('on'); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove('on'), ms); }
function numero(v) {
  v = String(v || '').replace(/[€\s]/g, '');
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  return v === '' ? null : Number(v);
}
function coords(v) {
  const m = String(v || '').trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)$/);
  if (!m) return null;
  const lat = +m[1].replace(',', '.'), lng = +m[2].replace(',', '.');
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
const situado = a => Number.isFinite(a?.lat) && Number.isFinite(a?.lng);
function metros(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(x));
}
function rumbo(a, b) {
  const r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(((Math.atan2(y, x) / r + 360) % 360) / 45) % 8];
}
const dist = m => m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(m) + ' m';
const inicioCampana = () => +(ls.get('mesCampana') || 10);
function campana(f) {
  const [a, m] = String(f).split('-').map(Number), i = inicioCampana();
  if (i === 1) return String(a);
  const y = m >= i ? a : a - 1; return `${y}/${String(y + 1).slice(2)}`;
}
const nomFinca = id => uno('fincas', id)?.nombre || 'Sin finca';
function nomArbol(a) {
  const p = []; if (a.fila) p.push('Fila ' + a.fila); if (a.numero) p.push('nº ' + a.numero);
  return p.join(', ') || a.especie || 'Árbol sin número';
}
const abiertas = id => vivos('incidencias').filter(i => i.arbol === id && !i.resuelta);
const punto = e => `<span class="punto" style="background:${(ESTADOS[e] || ESTADOS.sano)[1]}"></span>`;
const opciones = (l, v) => l.map(o => { const [k, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(k)}"${k === (v ?? '') ? ' selected' : ''}>${esc(t)}</option>`; }).join('');
const opFincas = (v, vacio) => opciones([['', vacio], ...vivos('fincas').sort((a, b) => cmp(a.nombre, b.nombre)).map(f => [f.id, f.nombre])], v);
function errorGPS(e) {
  return e?.code === 1 ? 'No hay permiso de ubicación. En iPhone: Ajustes > Privacidad y seguridad > Localización > Safari (y Mi Olivar si aparece) > Al usar la app.'
    : 'No consigo la ubicación. Sal a cielo abierto y prueba otra vez.';
}
// Escucha el GPS unos segundos y se queda con la lectura más precisa.
function situar(cada) {
  let mejor = null, id, t, fin = false;
  const p = new Promise((ok, mal) => {
    if (!navigator.geolocation) return mal({});
    const acaba = e => { if (fin) return; fin = true; navigator.geolocation.clearWatch(id); clearTimeout(t); mejor ? ok(mejor) : mal(e || {}); };
    p_acaba = acaba;
    t = setTimeout(acaba, 15000);
    id = navigator.geolocation.watchPosition(q => {
      if (fin) return;
      const c = { lat: q.coords.latitude, lng: q.coords.longitude, precision: Math.round(q.coords.accuracy) };
      if (!mejor || c.precision < mejor.precision) { mejor = c; cada?.(c); }
      if (c.precision <= 4) acaba();
    }, e => { if (e.code === 1) acaba(e); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  });
  return p;
}
let p_acaba = null;

/* ===== Fotos ===== */
async function reduce(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('foto')), 'image/jpeg', .82));
  } finally { URL.revokeObjectURL(url); }
}
async function guardaFotos(input, de, nombre) {
  let mal = 0;
  for (const f of input?.files || []) {
    try { const b = await reduce(f), id = nid(); await ponBlob(id, b); await guarda('fotos', { id, de, nombre, fecha: hoy() }); }
    catch { mal++; }
  }
  if (mal) aviso(`${mal} foto(s) no se han podido guardar.`, 6000);
}
const fotosDe = id => vivos('fotos').filter(f => f.de === id);
const htmlFotos = id => { const f = fotosDe(id); return f.length ? `<div class="fotos">${f.map(x => `<button type="button" data-act="verfoto" data-id="${esc(x.id)}" data-foto="${esc(x.id)}" aria-label="Ver foto">…</button>`).join('')}</div>` : ''; };
async function blobFoto(id) {
  let b = await leeBlob(id); if (b) return b;
  const f = uno('fotos', id); if (!f?.drive || !token() || !navigator.onLine) return null;
  b = await (await drive(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.drive)}?alt=media`)).blob();
  await ponBlob(id, b); return b;
}
let urls = [];
async function pintaFotos() {
  for (const el of document.querySelectorAll('[data-foto]')) {
    const b = await blobFoto(el.dataset.foto).catch(() => null);
    if (!b) { el.textContent = 'En la nube'; continue; }
    const u = URL.createObjectURL(b); urls.push(u); const i = new Image(); i.src = u; i.alt = 'Foto'; el.replaceChildren(i);
  }
}
const campoFotos = t => `<label>${t}<input type="file" name="fotos" accept="image/*" multiple></label>`;

/* ===== Vistas ===== */
let limpia = null;
const V = {};
V.inicio = () => {
  const prob = vivos('incidencias').filter(i => !i.resuelta && uno('arboles', i.arbol)).sort((a, b) => cmp(b.fecha, a.fecha));
  const c = campana(hoy()), g = vivos('gastos').filter(x => campana(x.fecha) === c);
  return `<button class="gordo" data-act="problema">Árbol con problema: estoy aquí</button>
  <p class="suave" style="margin-top:8px">Ponte junto al tronco. Guarda el sitio, la foto y lo que le pasa.</p>
  <h2>Pendientes de mirar (${prob.length})</h2>
  ${prob.length ? `<ul class="lista">${prob.map(i => { const a = uno('arboles', i.arbol); return `<li><a href="#/arbol/${esc(a.id)}">${punto(a.estado)}<span class="cre"><b>${esc(i.tipo)}</b><small>${esc(nomFinca(a.finca))} · ${esc(nomArbol(a))} · ${fecha(i.fecha)}</small></span></a></li>`; }).join('')}</ul>`
      : '<div class="vacio">Ningún árbol pendiente.</div>'}
  <h2>Gastado en la campaña ${c}</h2>
  <p class="total">${eur(g.reduce((s, x) => s + x.importe, 0))}</p>
  <div class="fila"><button class="pri" data-act="gasto">Apuntar gasto</button><a class="btn" href="#/gastos">Ver gastos</a></div>`;
};
let filtro = { finca: '', estado: '', texto: '' };
const filtraArboles = () => vivos('arboles').filter(a => (!filtro.finca || a.finca === filtro.finca)
  && (!filtro.estado || (filtro.estado === 'mal' ? a.estado !== 'sano' : a.estado === filtro.estado)));
const selEstado = () => opciones([['', 'Todos los estados'], ['mal', 'Con problema'], ...Object.entries(ESTADOS).map(([k, v]) => [k, v[0]])], filtro.estado);
V.arboles = () => {
  const fs = vivos('fincas').sort((a, b) => cmp(a.nombre, b.nombre));
  return `<div class="fila"><button class="pri" data-act="arbol">Añadir árbol</button><button data-act="finca">Añadir finca</button></div>
  <h2>Fincas</h2>
  ${fs.length ? `<ul class="lista">${fs.map(f => { const n = vivos('arboles').filter(a => a.finca === f.id), m = n.filter(a => a.estado !== 'sano').length; return `<li><button class="it" data-act="finca" data-id="${esc(f.id)}"><span class="cre"><b>${esc(f.nombre)}</b><small>${[f.hectareas && esc(String(f.hectareas).replace('.', ',')) + ' ha', f.arbolesTotal && esc(f.arbolesTotal) + ' árboles en total', n.length + ' con ficha', m && m + ' con problema', f.sigpac && 'SIGPAC ' + esc(f.sigpac)].filter(Boolean).join(' · ')}</small></span></button></li>`; }).join('')}</ul>` : '<div class="vacio">Empieza por crear tu primera finca.</div>'}
  <h2>Árboles con ficha</h2>
  <p class="suave">No hace falta meterlos todos: basta con los que quieras vigilar.</p>
  <div class="fila"><select data-filtro="finca" aria-label="Finca">${opFincas(filtro.finca, 'Todas las fincas')}</select><select data-filtro="estado" aria-label="Estado">${selEstado()}</select></div>
  <div id="larb">${listaArboles()}</div>`;
};
function listaArboles() {
  const l = filtraArboles().sort((a, b) => cmp(nomFinca(a.finca), nomFinca(b.finca)) || cmp(a.fila || '', b.fila || '') || cmp(a.numero || '', b.numero || ''));
  return l.length ? `<ul class="lista">${l.map(a => `<li><a href="#/arbol/${esc(a.id)}">${punto(a.estado)}<span class="cre"><b>${esc(nomArbol(a))}</b><small>${esc(nomFinca(a.finca))} · ${(ESTADOS[a.estado] || ESTADOS.sano)[0]}${situado(a) ? '' : ' · sin ubicación'}</small></span></a></li>`).join('')}</ul>` : '<div class="vacio">No hay árboles que coincidan.</div>';
}
V.arbol = id => {
  const a = uno('arboles', id); if (!a) return '<div class="vacio">Este árbol ya no existe.</div>';
  const inc = vivos('incidencias').filter(i => i.arbol === id).sort((x, y) => cmp(y.fecha, x.fecha) || y.mod - x.mod);
  const sitio = situado(a) ? `${a.lat.toFixed(6)}, ${a.lng.toFixed(6)}` : '';
  return `<p class="suave">${esc(nomFinca(a.finca))}</p><p style="display:flex;gap:10px;align-items:center;font-size:22px;font-weight:700">${punto(a.estado)}${(ESTADOS[a.estado] || ESTADOS.sano)[0]}</p>
  <p>${[a.especie, a.variedad, a.plantado && 'Plantado en ' + a.plantado].filter(Boolean).map(esc).join(' · ')}</p>
  ${a.notas ? `<p style="white-space:pre-line">${esc(a.notas)}</p>` : ''}
  ${sitio ? `<p class="suave">${sitio}${a.precision ? ` (margen de unos ${+a.precision} m)` : ''}</p>
  <div class="fila"><a class="btn pri" href="#/ir/${esc(id)}">Llévame hasta él</a><a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}">Ruta en coche</a><button data-act="copiar" data-v="${sitio}">Copiar coordenadas</button></div>` : '<p class="vacio">Sin ubicación. Pulsa «Editar» para ponerla.</p>'}
  ${htmlFotos(id)}
  <div class="fila"><button data-act="incidencia" data-arbol="${esc(id)}">Anotar problema</button><button data-act="arbol" data-id="${esc(id)}">Editar</button></div>
  <h2>Historial</h2>
  ${inc.length ? inc.map(i => `<article class="inc"><span class="et ${i.resuelta ? '' : 'mal'}">${i.resuelta ? 'Resuelto ' + fecha(i.resuelta) : 'Pendiente'}</span> <span class="suave">${fecha(i.fecha)}</span><p><b>${esc(i.tipo)}</b></p>${i.descripcion ? `<p>${esc(i.descripcion)}</p>` : ''}${i.remedio ? `<p class="suave">Qué se ha hecho: ${esc(i.remedio)}</p>` : ''}${htmlFotos(i.id)}<div class="fila"><button data-act="resolver" data-id="${esc(i.id)}">${i.resuelta ? 'Volver a abrir' : 'Marcar resuelto'}</button><button data-act="incidencia" data-id="${esc(i.id)}" data-arbol="${esc(id)}">Editar</button></div></article>`).join('') : '<div class="vacio">Sin problemas anotados.</div>'}`;
};
let fg = { camp: null, finca: '' };
const gastosFiltrados = () => vivos('gastos').filter(g => (!fg.camp || campana(g.fecha) === fg.camp) && (!fg.finca || g.finca === fg.finca)).sort((a, b) => cmp(b.fecha, a.fecha) || b.mod - a.mod);
V.gastos = () => {
  const act = campana(hoy()); fg.camp ??= act;
  const cs = [...new Set([act, ...vivos('gastos').map(g => campana(g.fecha))])].sort((a, b) => cmp(b, a));
  const l = gastosFiltrados(), tot = l.reduce((s, g) => s + g.importe, 0);
  const grupo = f => { const m = new Map(); l.forEach(g => m.set(f(g), (m.get(f(g)) || 0) + g.importe)); return [...m].sort((a, b) => b[1] - a[1]); };
  const tablaG = g => `<ul class="lista">${g.map(([k, v]) => `<li><div class="it"><span class="cre">${esc(k)}<div class="barra"><i style="width:${tot > 0 ? Math.max(0, Math.round(v / tot * 100)) : 0}%"></i></div></span><span class="num">${eur(v)}</span></div></li>`).join('')}</ul>`;
  return `<div class="fila"><button class="pri" data-act="gasto">Apuntar gasto</button><button data-act="csv"${l.length ? '' : ' disabled'}>Pasar a Excel</button></div>
  <div class="fila"><select data-fg="camp" aria-label="Campaña">${opciones([...cs.map(c => [c, 'Campaña ' + c]), ['', 'Todas las campañas']], fg.camp)}</select><select data-fg="finca" aria-label="Finca">${opFincas(fg.finca, 'Todas las fincas')}</select></div>
  <p class="total">${eur(tot)}</p>
  ${l.length ? `<h2>Por tipo</h2>${tablaG(grupo(g => g.categoria))}${fg.finca ? '' : `<h2>Por finca</h2>${tablaG(grupo(g => g.finca ? nomFinca(g.finca) : 'General'))}`}
  <h2>Apuntes</h2><ul class="lista">${l.map(g => `<li><button class="it" data-act="gasto" data-id="${esc(g.id)}"><span class="cre"><b>${esc(g.concepto || g.categoria)}</b><small>${fecha(g.fecha)} · ${esc(g.categoria)} · ${esc(g.finca ? nomFinca(g.finca) : 'General')}${g.cantidad ? ' · ' + esc(g.cantidad) : ''}${fotosDe(g.id).length ? ' · con foto' : ''}</small></span><span class="num">${eur(g.importe)}</span></button></li>`).join('')}</ul>` : '<div class="vacio">No hay gastos en esta selección.</div>'}`;
};
V.ajustes = () => `<h2 style="margin-top:0">Google Drive</h2>
  ${GOOGLE_CLIENT_ID ? `<p>${ls.get('conectado') ? `Conectado. Última copia: ${ls.get('ultima') ? new Date(+ls.get('ultima')).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'todavía ninguna'}.` : 'Conecta tu cuenta para ver lo mismo en el iPhone y en el ordenador.'}</p>
  <p class="suave">Todo va a una carpeta «Mi Olivar» de tu Drive. La app solo puede ver los archivos que crea ella. Google pide volver a entrar cada cierto tiempo: basta con pulsar el botón de arriba.</p>
  <div class="fila"><button class="pri" data-act="sync">${ls.get('conectado') ? 'Sincronizar ahora' : 'Conectar con Google Drive'}</button>${ls.get('conectado') ? '<button data-act="desconectar">Desconectar</button>' : ''}</div>`
    : '<p class="vacio">Google Drive todavía no está activado en esta instalación. Los datos se guardan solo en este dispositivo.</p>'}
  <h2>Campaña</h2><label>La campaña empieza en<select data-camp>${opciones(['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map((m, i) => [String(i + 1), m]), String(inicioCampana()))}</select></label>
  <h2>Copia de seguridad</h2><p class="suave">Descarga fincas, árboles, problemas y gastos en un archivo. Las fotos no van dentro.</p>
  <div class="fila"><button data-act="exportar">Descargar copia</button><button data-act="importar">Recuperar copia</button></div>
  <h2>Poner la app en el móvil</h2>
  <p><b>iPhone:</b> ábrela en Safari, pulsa Compartir y «Añadir a pantalla de inicio». Hazlo antes de meter datos: Safari y la app instalada guardan por separado.</p>
  <p><b>Android:</b> ábrela en Chrome, menú de tres puntos, «Instalar aplicación».</p>
  <p class="suave">El registro oficial de tratamientos fitosanitarios se hace en el cuaderno digital de tu comunidad autónoma. Esta app no lo sustituye.</p>
  <p class="suave">Mapas: © Instituto Geográfico Nacional de España. Versión 1.0</p>`;

/* ===== Mapa ===== */
function capas(m) {
  const w = (cap, capa, fmt) => L.tileLayer(`https://www.ign.es/wmts/${cap}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${capa}&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${fmt}`, { maxNativeZoom: 19, maxZoom: 21, attribution: '© IGN España' });
  const foto = w('pnoa-ma', 'OI.OrthoimageCoverage', 'image/jpeg').addTo(m);
  L.control.layers({ 'Foto aérea': foto, 'Callejero': w('ign-base', 'IGNBaseTodo', 'image/jpeg') }, null, { position: 'topright' }).addTo(m);
}
const circulo = a => L.circleMarker([a.lat, a.lng], { radius: a.estado === 'sano' ? 7 : 11, color: '#fff', weight: 2, fillColor: (ESTADOS[a.estado] || ESTADOS.sano)[1], fillOpacity: 1 });
const yo = p => L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 });
V.mapa = () => `<div class="barmapa"><select data-filtro="finca" aria-label="Finca">${opFincas(filtro.finca, 'Todas las fincas')}</select><select data-filtro="estado" aria-label="Estado">${selEstado()}</select><button data-act="yo">Dónde estoy</button></div><div id="mapa"></div>`;
let mapa, grupoM, vistaM;
function montaMapa() {
  mapa = L.map('mapa', { preferCanvas: true }); capas(mapa); grupoM = L.layerGroup().addTo(mapa);
  pintaMapa(true);
  mapa.on('moveend', () => vistaM = [mapa.getCenter(), mapa.getZoom()]);
  mapa.on('click', e => {
    const { lat, lng } = e.latlng;
    L.popup().setLatLng(e.latlng).setContent(`${lat.toFixed(6)}, ${lng.toFixed(6)}<br><button data-act="arbol" data-sitio="${lat.toFixed(6)}, ${lng.toFixed(6)}">Nuevo árbol aquí</button>`).openOn(mapa);
  });
  limpia = () => { mapa.remove(); mapa = null; };
}
function pintaMapa(encuadra) {
  grupoM.clearLayers(); const l = filtraArboles().filter(situado);
  l.forEach(a => circulo(a).bindPopup(`<b>${esc(nomArbol(a))}</b><br>${esc(nomFinca(a.finca))} · ${(ESTADOS[a.estado] || ESTADOS.sano)[0]}${abiertas(a.id).map(i => '<br>' + esc(i.tipo)).join('')}<br><a class="btn" href="#/arbol/${esc(a.id)}">Abrir ficha</a>`).addTo(grupoM));
  if (!encuadra) return;
  if (vistaM && encuadra === true) mapa.setView(...vistaM);
  else if (l.length) mapa.fitBounds(l.map(a => [a.lat, a.lng]), { padding: [50, 50], maxZoom: 18 });
  else mapa.setView([39.8, -3.7], 6);
}
V.ir = id => { const a = uno('arboles', id); return situado(a) ? `<div class="guia"><p class="total" id="gd">Buscando GPS…</p><p id="gt" style="margin:4px 0">${esc(nomArbol(a))}, ${esc(nomFinca(a.finca))}</p><p class="suave" id="gp" style="margin:0"></p></div><div id="mapa"></div>` : '<div class="vacio" style="margin:16px">Este árbol no tiene ubicación.</div>'; };
function montaGuia(id) {
  const a = uno('arboles', id); if (!situado(a)) return;
  const m = L.map('mapa'); capas(m); m.setView([a.lat, a.lng], 18); circulo(a).addTo(m);
  let mio, linea, w;
  if (navigator.geolocation) w = navigator.geolocation.watchPosition(q => {
    const p = { lat: q.coords.latitude, lng: q.coords.longitude }, d = metros(p, a), pr = q.coords.accuracy, cerca = d <= Math.max(5, Math.min(pr, 12));
    $('#gd').textContent = cerca ? 'Estás al lado' : `${dist(d)} al ${rumbo(p, a)}`;
    $('#gp').textContent = cerca ? `Compara con la foto y el número. Margen del GPS: ${Math.round(pr)} m.` : `Margen del GPS: ${Math.round(pr)} m`;
    if (!mio) { mio = yo(p).addTo(m); linea = L.polyline([p, a], { color: '#1a73e8', weight: 4, dashArray: '8 8' }).addTo(m); m.fitBounds([p, a], { padding: [40, 40], maxZoom: 19 }); }
    else { mio.setLatLng(p); linea.setLatLngs([p, a]); }
  }, e => { $('#gd').textContent = 'Sin GPS'; $('#gp').textContent = errorGPS(e); }, { enableHighAccuracy: true, maximumAge: 2000 });
  limpia = () => { if (w != null) navigator.geolocation.clearWatch(w); m.remove(); };
}

/* ===== Navegación ===== */
const TIT = { inicio: 'Mi Olivar', mapa: 'Mapa', arboles: 'Fincas y árboles', gastos: 'Gastos', ajustes: 'Ajustes', ir: 'Ir al árbol' };
function ruta() { const [, v, id] = location.hash.split('/'); return [V[v] ? v : 'inicio', id ? decodeURIComponent(id) : '']; }
function pinta(arriba) {
  const [v, id] = ruta(), m = $('#vista');
  limpia?.(); limpia = null; urls.forEach(URL.revokeObjectURL); urls = [];
  m.className = v === 'mapa' || v === 'ir' ? 'lleno' : '';
  m.innerHTML = V[v](id);
  $('#titulo').textContent = v === 'arbol' ? (uno('arboles', id) ? nomArbol(uno('arboles', id)) : 'Árbol') : TIT[v];
  const on = { arbol: 'arboles', ir: 'arboles' }[v] || v;
  document.querySelectorAll('#nav a').forEach(a => { const s = a.hash === '#/' + on; a.classList.toggle('on', s); s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  if (v === 'mapa') montaMapa(); if (v === 'ir') montaGuia(id);
  if (arriba) scrollTo(0, 0);
  pintaFotos();
}

/* ===== Formularios ===== */
const dlg = $('#dlg'); let alGuardar = null;
function abre(html, fn) { dlg.innerHTML = html; alGuardar = fn; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; pintaFotosDlg(); }
function pintaFotosDlg() { if (dlg.querySelector('[data-foto]')) pintaFotos(); }
const cierra = () => { p_acaba?.(); dlg.close(); };
dlg.addEventListener('close', () => { p_acaba?.(); dlg.innerHTML = ''; alGuardar = null; });
const pie = (id, act) => `<div class="pie"><button type="button" data-act="cerrar">Cancelar</button>${id ? `<button type="button" class="mal" data-act="${act}" data-id="${esc(id)}">Borrar</button>` : ''}<button class="pri">Guardar</button></div>`;
dlg.addEventListener('submit', async e => {
  e.preventDefault(); if (!alGuardar) return;
  const b = e.target.querySelector('.pie .pri'); b.disabled = true;
  try { const r = await alGuardar(Object.fromEntries(new FormData(e.target)), e.target); if (r !== false) { cierra(); pinta(); } }
  catch (x) { console.error(x); aviso('No se ha podido guardar. Puede que no quede espacio en el dispositivo.', 6000); }
  b.disabled = false;
});
const campoSitio = v => `<label>Coordenadas<input name="sitio" inputmode="text" autocomplete="off" placeholder="37.123456, -3.654321" value="${esc(v)}"></label><div class="fila"><button type="button" data-act="aqui">Usar donde estoy</button><span class="suave" id="prec"></span></div>`;

function fFinca(id) {
  const f = uno('fincas', id) || {};
  abre(`<form><h2>${f.id ? 'Editar finca' : 'Nueva finca'}</h2><label>Nombre<input name="nombre" required maxlength="80" value="${esc(f.nombre)}"></label>
  <div class="dos"><label>Hectáreas<input name="hectareas" inputmode="decimal" value="${esc(f.hectareas == null ? '' : String(f.hectareas).replace('.', ','))}"></label><label>Nº de árboles<input name="arbolesTotal" type="number" min="0" value="${esc(f.arbolesTotal)}"></label></div>
  <label>Referencia SIGPAC<input name="sigpac" placeholder="Provincia-municipio-polígono-parcela" value="${esc(f.sigpac)}"></label><label>Notas<textarea name="notas">${esc(f.notas)}</textarea></label>${pie(f.id, 'borrafinca')}</form>`,
    async d => {
      const h = numero(d.hectareas); if (Number.isNaN(h)) { aviso('Revisa las hectáreas.'); return false; }
      await guarda('fincas', { ...f, nombre: d.nombre.trim(), hectareas: h, arbolesTotal: d.arbolesTotal ? +d.arbolesTotal : null, sigpac: d.sigpac.trim(), notas: d.notas.trim() });
    });
}
function fArbol(id, sitio) {
  const a = uno('arboles', id) || { especie: 'Olivo', estado: 'sano', finca: filtro.finca || (vivos('fincas').length === 1 ? vivos('fincas')[0].id : '') };
  abre(`<form><h2>${a.id ? 'Editar árbol' : 'Nuevo árbol'}</h2><label>Finca<select name="finca">${opFincas(a.finca, 'Sin finca')}</select></label>
  <div class="dos"><label>Fila<input name="fila" value="${esc(a.fila)}"></label><label>Número<input name="numero" value="${esc(a.numero)}"></label><label>Especie<input name="especie" value="${esc(a.especie)}"></label><label>Variedad<input name="variedad" placeholder="Picual…" value="${esc(a.variedad)}"></label><label>Año de plantación<input name="plantado" type="number" min="1000" max="2100" value="${esc(a.plantado)}"></label><label>Estado<select name="estado">${opciones(Object.entries(ESTADOS).map(([k, v]) => [k, v[0]]), a.estado)}</select></label></div>
  ${campoSitio(sitio || (situado(a) ? `${a.lat.toFixed(6)}, ${a.lng.toFixed(6)}` : ''))}
  <label>Notas<textarea name="notas">${esc(a.notas)}</textarea></label>${campoFotos('Añadir fotos')}${pie(a.id, 'borraarbol')}</form>`,
    async (d, form) => {
      const c = coords(d.sitio); if (d.sitio.trim() && !c) { aviso('Las coordenadas no son válidas. Ejemplo: 37.123456, -3.654321', 6000); return false; }
      const igual = c && situado(a) && metros(a, c) < .5;
      const r = await guarda('arboles', { ...a, finca: d.finca, fila: d.fila.trim(), numero: d.numero.trim(), especie: d.especie.trim(), variedad: d.variedad.trim(), plantado: d.plantado, estado: d.estado, notas: d.notas.trim(), lat: c?.lat ?? null, lng: c?.lng ?? null, precision: +form.dataset.precision || (igual ? a.precision : null) });
      await guardaFotos(form.fotos, r.id, nomFinca(r.finca) + ' ' + nomArbol(r));
    });
}
const camposInc = i => `<label>Qué le pasa<select name="tipo">${opciones(PROBLEMAS, i.tipo || PROBLEMAS[0])}</select></label><label>Detalles<textarea name="descripcion" placeholder="Qué se ve, en qué parte del árbol…">${esc(i.descripcion)}</textarea></label>`;
const estadoPor = (tipo, antes) => /rota|Golpe|Robo/.test(tipo) ? 'roto' : /agua/.test(tipo) ? 'vigilar' : antes && antes !== 'sano' ? antes : 'enfermo';
function fIncidencia(id, arbol) {
  const i = uno('incidencias', id) || { arbol, fecha: hoy() }, a = uno('arboles', arbol);
  abre(`<form><h2>${i.id ? 'Editar problema' : 'Anotar problema'}</h2>${camposInc(i)}<label>Qué se ha hecho<textarea name="remedio">${esc(i.remedio)}</textarea></label><label>Fecha<input type="date" name="fecha" required value="${esc(i.fecha)}"></label>
  ${campoFotos('Añadir fotos')}${pie(i.id, 'borrainc')}</form>`, async (d, form) => {
    const r = await guarda('incidencias', { ...i, tipo: d.tipo, descripcion: d.descripcion.trim(), remedio: d.remedio.trim(), fecha: d.fecha });
    if (!i.id) await guarda('arboles', { ...uno('arboles', arbol), estado: estadoPor(d.tipo, a.estado) });
    await guardaFotos(form.fotos, r.id, nomArbol(a) + ' ' + d.tipo);
  });
}
// El botón rojo: GPS + problema + foto en una sola pantalla.
function fProblema() {
  let pos = null;
  const fincaDef = filtro.finca || (vivos('fincas').length === 1 ? vivos('fincas')[0].id : '');
  abre(`<form><h2>Árbol con problema</h2><div class="gps" id="gps">Buscando el GPS… quédate junto al tronco unos segundos.</div>
  <div id="quien"><input type="hidden" name="cual" value=""></div>
  <div id="nuevo"><label>Finca<select name="finca">${opFincas(fincaDef, 'Sin finca')}</select></label><div class="dos"><label>Fila<input name="fila"></label><label>Número<input name="numero"></label></div></div>
  ${camposInc({})}${campoFotos('Fotos')}<div id="mano" hidden><label>Coordenadas a mano<input name="sitio" placeholder="37.123456, -3.654321"></label></div>${pie()}</form>`,
    async (d, form) => {
      const c = coords(d.sitio) || pos; let a = uno('arboles', d.cual);
      if (!a && !c) { $('#mano').hidden = false; aviso('Falta la ubicación: espera al GPS o escribe las coordenadas.', 6000); return false; }
      const estado = estadoPor(d.tipo, a?.estado);
      a = await guarda('arboles', a ? { ...a, estado } : { finca: d.finca, fila: d.fila.trim(), numero: d.numero.trim(), especie: 'Olivo', estado, lat: c.lat, lng: c.lng, precision: c.precision || null });
      const i = await guarda('incidencias', { arbol: a.id, tipo: d.tipo, descripcion: d.descripcion.trim(), fecha: hoy() });
      await guardaFotos(form.fotos, i.id, nomArbol(a) + ' ' + d.tipo);
      aviso('Guardado. Lo tienes en «Pendientes» y en el mapa.');
    });
  situar(p => { pos = p; const g = $('#gps'); if (g) g.textContent = `Afinando… margen de ${p.precision} m`; }).then(p => {
    pos = p; const g = $('#gps'); if (!g) return;
    g.textContent = `Ubicación guardada, margen de ${p.precision} m.${p.precision > 10 ? ' Es poco preciso: pon fila y número si los sabes.' : ''}`;
    const cerca = vivos('arboles').filter(situado).map(a => [a, metros(a, p)]).filter(x => x[1] <= Math.max(12, Math.min(p.precision, 25))).sort((x, y) => x[1] - y[1]).slice(0, 6);
    if (cerca.length) $('#quien').innerHTML = `<label>¿Es uno de estos?<select name="cual" data-cual>${opciones([['', 'No, es un árbol nuevo'], ...cerca.map(([a, m]) => [a.id, `${nomArbol(a)}, a ${dist(m)}`])], '')}</select></label>`;
  }).catch(e => { const g = $('#gps'); if (g) { g.textContent = errorGPS(e); $('#mano').hidden = false; } });
}
function fGasto(id) {
  const g = uno('gastos', id) || { fecha: hoy(), categoria: CATEGORIAS[0], finca: fg.finca };
  abre(`<form><h2>${g.id ? 'Editar gasto' : 'Apuntar gasto'}</h2><div class="dos"><label>Importe (€)<input name="importe" inputmode="decimal" required placeholder="0,00" value="${g.importe == null ? '' : String(g.importe).replace('.', ',')}"></label><label>Fecha<input type="date" name="fecha" required value="${esc(g.fecha)}"></label></div>
  <label>Tipo<select name="categoria">${opciones(CATEGORIAS, g.categoria)}</select></label><label>Concepto<input name="concepto" placeholder="Qué has comprado" value="${esc(g.concepto)}"></label>
  <div class="dos"><label>Cantidad<input name="cantidad" placeholder="500 kg" value="${esc(g.cantidad)}"></label><label>Proveedor<input name="proveedor" value="${esc(g.proveedor)}"></label></div>
  <label>Finca<select name="finca">${opFincas(g.finca, 'General (todas)')}</select></label>${g.id ? htmlFotos(g.id) : ''}${campoFotos('Foto de la factura o ticket')}${pie(g.id, 'borragasto')}</form>`,
    async (d, form) => {
      const n = numero(d.importe); if (n == null || !Number.isFinite(n)) { aviso('Revisa el importe.'); return false; }
      const r = await guarda('gastos', { ...g, importe: Math.round(n * 100) / 100, fecha: d.fecha, categoria: d.categoria, concepto: d.concepto.trim(), cantidad: d.cantidad.trim(), proveedor: d.proveedor.trim(), finca: d.finca });
      await guardaFotos(form.fotos, r.id, 'Factura ' + d.fecha + ' ' + (d.concepto.trim() || d.categoria));
    });
}

/* ===== Acciones ===== */
const borraFotos = async de => { for (const f of fotosDe(de)) { await borra('fotos', f.id); await quitaBlob(f.id); } };
function descarga(nombre, texto, tipo) {
  const u = URL.createObjectURL(new Blob([texto], { type: tipo })), a = document.createElement('a');
  a.href = u; a.download = nombre; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
const A = {
  problema: () => fProblema(), finca: d => fFinca(d.id), arbol: d => fArbol(d.id, d.sitio), gasto: d => fGasto(d.id),
  incidencia: d => fIncidencia(d.id, d.arbol), cerrar: cierra,
  async aqui(d, b) {
    const o = $('#prec'), form = b.closest('form'); b.disabled = true; o.textContent = 'Buscando GPS…';
    try { const p = await situar(q => { o.textContent = `Afinando: ${q.precision} m`; }); if (!dlg.open) return; form.sitio.value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`; form.dataset.precision = p.precision; o.textContent = `Margen de ${p.precision} m`; }
    catch (e) { o.textContent = errorGPS(e); } b.disabled = false;
  },
  async yo(d, b) {
    b.disabled = true;
    try { const p = await situar(); if (mapa) { yo(p).addTo(mapa).bindPopup(`Estás aquí (margen ${p.precision} m)`); mapa.setView([p.lat, p.lng], 18); } } catch (e) { aviso(errorGPS(e), 8000); }
    b.disabled = false;
  },
  async copiar(d) { try { await navigator.clipboard.writeText(d.v); aviso('Coordenadas copiadas.'); } catch { aviso(d.v, 8000); } },
  async resolver(d) {
    const i = uno('incidencias', d.id); if (!i) return; await guarda('incidencias', { ...i, resuelta: i.resuelta ? '' : hoy() });
    const a = uno('arboles', i.arbol); if (a) await guarda('arboles', { ...a, estado: abiertas(a.id).length ? (a.estado === 'sano' ? 'enfermo' : a.estado) : 'sano' }); pinta();
  },
  async borrafinca(d) {
    if (vivos('arboles').some(a => a.finca === d.id) || vivos('gastos').some(g => g.finca === d.id)) return aviso('Esta finca tiene árboles o gastos. Muévelos o bórralos antes.', 6000);
    if (confirm('¿Borrar esta finca?')) { await borra('fincas', d.id); if (filtro.finca === d.id) filtro.finca = ''; if (fg.finca === d.id) fg.finca = ''; cierra(); pinta(); }
  },
  async borraarbol(d) {
    if (!confirm('¿Borrar este árbol con su historial y sus fotos?')) return;
    for (const i of vivos('incidencias').filter(x => x.arbol === d.id)) { await borraFotos(i.id); await borra('incidencias', i.id); }
    await borraFotos(d.id); await borra('arboles', d.id); cierra(); location.hash = '#/arboles';
  },
  async borrainc(d) {
    if (!confirm('¿Borrar este problema y sus fotos?')) return; const i = uno('incidencias', d.id);
    await borraFotos(d.id); await borra('incidencias', d.id);
    const a = uno('arboles', i.arbol); if (a && !abiertas(a.id).length) await guarda('arboles', { ...a, estado: 'sano' }); cierra(); pinta();
  },
  async borragasto(d) { if (confirm('¿Borrar este gasto?')) { await borraFotos(d.id); await borra('gastos', d.id); cierra(); pinta(); } },
  async verfoto(d) {
    const b = await blobFoto(d.id).catch(() => null); if (!b) return aviso('Esta foto está en Drive. Conéctate y pulsa el botón de arriba para verla.', 6000);
    const u = URL.createObjectURL(b); abre(`<img class="grande" alt="Foto" src="${u}"><div class="pie"><button class="mal" data-act="borrafoto" data-id="${esc(d.id)}">Borrar foto</button><button class="pri" data-act="cerrar">Cerrar</button></div>`);
  },
  async borrafoto(d) { if (confirm('¿Borrar esta foto?')) { await borra('fotos', d.id); await quitaBlob(d.id); cierra(); pinta(); } },
  csv() {
    // Un texto que empiece por = + - @ se escribe como texto para que Excel no lo ejecute.
    const q = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const f = [['Fecha', 'Campaña', 'Tipo', 'Concepto', 'Cantidad', 'Proveedor', 'Finca', 'Importe'].map(q).join(';')];
    gastosFiltrados().forEach(g => f.push([fecha(g.fecha), campana(g.fecha), g.categoria, g.concepto, g.cantidad, g.proveedor, g.finca ? nomFinca(g.finca) : 'General'].map(q).join(';') + ';' + g.importe.toFixed(2).replace('.', ',')));
    descarga(`gastos-${(fg.camp || 'todos').replace('/', '-')}.csv`, '\ufeff' + f.join('\r\n'), 'text/csv;charset=utf-8');
  },
  exportar() { descarga(`mi-olivar-${hoy()}.json`, JSON.stringify(paquete()), 'application/json'); },
  importar() {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => { try { const n = await mezcla(JSON.parse(await i.files[0].text())); if (n) marcaPendiente(); pinta(); aviso(n ? `Recuperados ${n} apuntes.` : 'La copia no traía nada más nuevo que lo que ya tienes.'); } catch { aviso('Ese archivo no es una copia de Mi Olivar.', 6000); } }; i.click();
  },
  sync: () => token() ? sincroniza(true) : conecta(),
  desconectar() { ls.set('token', null); ls.set('caduca', null); ls.set('conectado', null); aviso('Desconectado. Los datos siguen en este dispositivo.'); estadoNube(); pinta(); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault();
  Promise.resolve(A[b.dataset.act]?.({ ...b.dataset }, b)).catch(x => { console.error(x); aviso('Algo ha fallado. Prueba otra vez.'); });
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.filtro) { filtro[t.dataset.filtro] = t.value; if (mapa) pintaMapa('nuevo'); else $('#larb').innerHTML = listaArboles(); }
  else if (t.dataset.fg) { fg[t.dataset.fg] = t.value; pinta(); }
  else if ('camp' in t.dataset) { ls.set('mesCampana', t.value); fg.camp = null; }
  else if ('cual' in t.dataset) $('#nuevo').hidden = !!t.value;
});

/* ===== Google Drive ===== */
const API = 'https://www.googleapis.com/drive/v3/files', SUBE = 'https://www.googleapis.com/upload/drive/v3/files';
let ocupado = false, tSync;
const token = () => +ls.get('caduca') > Date.now() + 60000 ? ls.get('token') : null;
const aquiURL = () => location.origin + location.pathname.replace(/index\.html$/, '');
const paquete = () => ({ app: 'mi-olivar', version: 1, ...Object.fromEntries(TABLAS.map(t => [t, [...S[t].values()]])) });
function conecta() {
  if (!GOOGLE_CLIENT_ID) return aviso('Google Drive aún no está activado. Los datos se guardan en este dispositivo.', 5000);
  if (!navigator.onLine) return aviso('Sin internet. Todo queda guardado aquí hasta que vuelva.', 5000);
  const st = nid(); ls.set('estado', st); ls.set('volver', location.hash);
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, redirect_uri: aquiURL(), response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.file', state: st, include_granted_scopes: 'true' });
}
function vuelveDeGoogle() {
  const h = new URLSearchParams(location.hash.slice(1)); if (!h.has('state')) return;
  const bien = h.get('state') === ls.get('estado'); ls.set('estado', null);
  history.replaceState(null, '', aquiURL() + (ls.get('volver') || '')); ls.set('volver', null);
  if (bien && h.get('access_token')) {
    if (!(h.get('scope') || '').includes('drive.file')) return setTimeout(() => aviso('Falta dar permiso para Google Drive. Conecta otra vez y marca la casilla.', 8000));
    ls.set('token', h.get('access_token')); ls.set('caduca', Date.now() + (+h.get('expires_in') || 3600) * 1000); ls.set('conectado', '1');
  } else setTimeout(() => aviso('No se ha completado la conexión con Google.', 6000));
}
async function drive(url, op = {}) {
  const r = await fetch(url, { ...op, headers: { ...op.headers, Authorization: 'Bearer ' + token() } });
  if (r.status === 401) { ls.set('token', null); ls.set('caduca', null); }
  if (!r.ok) throw Object.assign(new Error('Drive ' + r.status), { status: r.status });
  return r;
}
const busca = async q => (await (await drive(API + '?' + new URLSearchParams({ q: q + ' and trashed=false', fields: 'files(id)', orderBy: 'createdTime', spaces: 'drive', pageSize: '100' }))).json()).files;
async function sube(meta, cuerpo, id) {
  const lim = 'olivar' + nid();
  const b = new Blob([`--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${lim}\r\nContent-Type: ${cuerpo.type}\r\n\r\n`, cuerpo, `\r\n--${lim}--`]);
  return (await (await drive(`${SUBE}${id ? '/' + id : ''}?uploadType=multipart&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + lim }, body: b })).json()).id;
}
// Por cada apunte gana la versión modificada más tarde.
async function mezcla(p) {
  if (p?.app !== 'mi-olivar') throw new Error('formato'); let n = 0;
  for (const t of TABLAS) {
    const nuevos = (Array.isArray(p[t]) ? p[t] : []).filter(r => r && typeof r.id === 'string' && Number.isFinite(r.mod) && !(S[t].get(r.id)?.mod >= r.mod));
    if (!nuevos.length) continue;
    await escribe(t, nuevos); nuevos.forEach(r => S[t].set(r.id, r)); n += nuevos.length;
    if (t === 'fotos') for (const r of nuevos) if (r.borrado) await quitaBlob(r.id);
  }
  return n;
}
async function sincroniza(manual) {
  if (ocupado) return; if (!navigator.onLine) { if (manual) aviso('Sin internet. Todo queda guardado aquí.'); return estadoNube(); }
  if (!token()) return estadoNube();
  ocupado = true; estadoNube(); const n0 = nCambios; let cambios = 0;
  try {
    const carpeta = (await busca("name='Mi Olivar' and mimeType='application/vnd.google-apps.folder'"))[0]?.id
      || (await (await drive(API + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Mi Olivar', mimeType: 'application/vnd.google-apps.folder' }) })).json()).id;
    const datos = await busca(`name='datos.json' and '${carpeta}' in parents`);
    for (const d of datos) cambios += await mezcla(await (await drive(`${API}/${d.id}?alt=media`)).json());
    for (const f of [...S.fotos.values()]) {
      if (f.borrado) {
        if (f.drive && !f.quitada) { try { await drive(`${API}/${f.drive}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' }); } catch (e) { if (e.status !== 404) throw e; } await guarda('fotos', { ...f, quitada: true }, true); }
      } else if (!f.drive) {
        const b = await leeBlob(f.id); if (!b) continue;
        const id = await sube({ name: `${f.fecha} ${f.nombre || 'Foto'}.jpg`.replace(/[\\/:*?"<>|]/g, '-'), parents: [carpeta] }, b);
        const ahora = S.fotos.get(f.id); await guarda('fotos', { ...ahora, drive: id }, true);
      }
    }
    const json = new Blob([JSON.stringify(paquete())], { type: 'application/json' });
    if (datos.length) await sube({}, json, datos[0].id); else await sube({ name: 'datos.json', parents: [carpeta] }, json);
    ls.set('ultima', Date.now()); if (nCambios === n0) ls.set('pend', null);
    // Deja en el móvil las fotos de los problemas abiertos, para verlas sin cobertura.
    const ab = new Set(vivos('incidencias').filter(i => !i.resuelta).map(i => i.id));
    for (const f of vivos('fotos').filter(f => ab.has(f.de) && f.drive).slice(-40)) await blobFoto(f.id).catch(() => { });
    if (manual) aviso('Todo sincronizado con Google Drive.');
  } catch (e) {
    console.error(e);
    if (manual || !token()) aviso(e.status === 401 ? 'Google pide entrar otra vez. Pulsa el botón de arriba.' : e.status === 403 ? 'Google Drive no lo permite. Mira si la API de Drive está activada o si queda espacio.' : 'No se ha podido sincronizar. Los datos siguen guardados aquí.', 7000);
  }
  ocupado = false; estadoNube(); if (!dlg.open && (cambios || ruta()[0] === 'ajustes') && !['mapa', 'ir'].includes(ruta()[0])) pinta();
}
function programaSync() { clearTimeout(tSync); tSync = setTimeout(() => { if (ocupado) programaSync(); else if (token() && ls.get('pend')) sincroniza(); }, 4000); }
function marcaPendiente() { nCambios++; ls.set('pend', Date.now()); estadoNube(); programaSync(); }
function estadoNube() {
  const b = $('#nube'), p = ls.get('pend');
  b.textContent = ocupado ? 'Sincronizando…' : !GOOGLE_CLIENT_ID ? 'Solo aquí' : !ls.get('conectado') ? 'Conectar Drive' : !token() ? (p ? 'Subir cambios' : 'Actualizar') : p ? 'Pendiente' : 'Al día';
  b.classList.toggle('pend', !ocupado && !!GOOGLE_CLIENT_ID && !!ls.get('conectado') && !!p);
}

/* ===== Arranque ===== */
(async () => {
  try {
    db = await abrirDB(); db.onversionchange = () => db.close();
    for (const t of TABLAS) (await pide(tabla(t).getAll())).forEach(r => S[t].set(r.id, r));
  } catch (e) { console.error(e); $('#vista').innerHTML = '<div class="vacio">Este navegador no deja guardar datos. Sal del modo privado y vuelve a abrir la app.</div>'; return; }
  vuelveDeGoogle(); addEventListener('hashchange', () => { if (dlg.open) cierra(); pinta(true); });
  pinta(true); estadoNube(); navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
  addEventListener('online', () => sincroniza()); document.addEventListener('visibilitychange', () => { if (!document.hidden) { estadoNube(); sincroniza(); } });
  sincroniza();
})();
