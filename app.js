'use strict';
/* ===== Datos (IndexedDB) ===== */
const TABLAS = ['fincas', 'arboles', 'incidencias', 'gastos', 'fotos', 'tipos', 'ingresos', 'productos'];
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
    const r = indexedDB.open('mi-olivar', 3);
    r.onupgradeneeded = () => { const d = r.result, hay = d.objectStoreNames; TABLAS.forEach(t => hay.contains(t) || d.createObjectStore(t, { keyPath: 'id' })); hay.contains('blobs') || d.createObjectStore('blobs'); };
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
let tAviso; const cajaAviso = $('#aviso');
// Con un formulario abierto el aviso va dentro de él: si no, quedaría tapado.
function aviso(m, ms = 3500) { const a = cajaAviso, d = $('#dlg'); (d.open ? d : document.body).append(a); a.textContent = m; a.classList.add('on'); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove('on'), ms); }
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
const punto = k => { const e = est(k); return e.icono ? `<img class="ico" alt="" style="border-color:${e.color}" src="${e.icono}">` : `<span class="punto" style="background:${e.color}"></span>`; };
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

/* ===== Tipos de gasto y de problema: los de serie más los que cree la persona =====
   Solo se guardan los nuevos y los cambiados. Cada apunte lleva el nombre escrito: al renombrar se actualizan todos. */
const CLASES = {
  estado: { base: Object.values(ESTADOS).map(e => e[0]), tabla: 'arboles', campo: 'estado', titulo: 'Estados del árbol', uso: ['árbol', 'árboles'] },
  gasto: { base: CATEGORIAS, tabla: 'gastos', campo: 'categoria', titulo: 'Tipos de gasto', uso: ['gasto', 'gastos'] },
  ingreso: { base: ['Venta de aceituna', 'Venta de aceite', 'Subvención / PAC', 'Otros'], tabla: 'ingresos', campo: 'tipo', titulo: 'Tipos de ingreso', uso: ['ingreso', 'ingresos'] },
  documento: { base: ['Factura', 'Escritura / catastro', 'Seguro', 'Subvención / PAC', 'Análisis de suelo u hoja', 'Contrato', 'Maquinaria', 'Otros'], tabla: 'fotos', campo: 'clase', titulo: 'Tipos de documento', uso: ['documento', 'documentos'] },
  problema: { base: PROBLEMAS, tabla: 'incidencias', campo: 'tipo', titulo: 'Tipos de problema', uso: ['problema', 'problemas'] }
};
function tipos(c) {
  const b = CLASES[c].base.map((nombre, i) => S.tipos.get(`${c}-${i}`) || { id: `${c}-${i}`, clase: c, nombre });
  const fin = c === 'estado' ? null : b.pop(), suyos = [...S.tipos.values()].filter(t => t.clase === c && !b.includes(t) && t !== fin).sort((x, y) => cmp(x.nombre, y.nombre));
  return [...b, ...suyos, fin].filter(t => t && !t.borrado);
}
/* Estados: el árbol guarda una clave fija («sano», «roto»… o el id del estado nuevo), así cambiar el nombre no toca los árboles.
   «sano» es el estado normal: se puede renombrar, pero no borrar. */
const CLAVES_EST = Object.keys(ESTADOS);
const claveEst = t => t.id.startsWith('estado-') ? CLAVES_EST[+t.id.slice(7)] : t.id;
function est(k) {
  const i = CLAVES_EST.indexOf(k), t = S.tipos.get(i >= 0 ? 'estado-' + i : k);
  if (i < 0 && !t) return est('sano');
  const c = /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : i >= 0 ? ESTADOS[k][1] : '#d0342c';
  return { clave: k, nombre: t?.nombre || ESTADOS[k][0], color: c, icono: iconoOk(t), mal: k !== 'sano' && t?.mal !== false };
}
const estados = () => tipos('estado').map(t => est(claveEst(t)));
const esMal = a => est(a.estado).mal;
const iconoOk = t => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(t?.icono) ? t.icono : '';
const iconoTipo = (c, n) => { const i = iconoOk(tipos(c).find(t => t.nombre === n)); return i ? `<img class="ico" alt="" src="${i}">` : ''; };
const valorTipo = (c, t) => c === 'estado' ? claveEst(t) : t.nombre;
async function hazIcono(file, L = 128) {
  const u = URL.createObjectURL(file);
  try {
    const i = new Image(); i.src = u; await i.decode();
    const l = Math.min(i.naturalWidth, i.naturalHeight), c = document.createElement('canvas'); c.width = c.height = L;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, L, L);
    x.drawImage(i, (i.naturalWidth - l) / 2, (i.naturalHeight - l) / 2, l, l, 0, 0, L, L); return c.toDataURL('image/jpeg', .8);
  } finally { URL.revokeObjectURL(u); }
}
const cuantos = (c, n) => `${n} ${CLASES[c].uso[n === 1 ? 0 : 1]}`;
const nombresTipo = c => tipos(c).map(t => t.nombre);
const usos = (c, n) => vivos(CLASES[c].tabla).filter(x => x[CLASES[c].campo] === n);
const repetido = (c, n, id) => tipos(c).find(t => t.id !== id && t.nombre.toLowerCase() === n.toLowerCase());
function campoTipo(c, nombre, etiqueta, v) {
  const l = nombresTipo(c); if (v && !l.includes(v)) l.unshift(v);
  return `<label>${etiqueta}<select name="${nombre}" data-tipo>${opciones([...l, ['+', '＋ Crear uno nuevo…']], v || l[0])}</select></label><label data-nuevo hidden>Nombre del tipo nuevo<input name="tipoNuevo" maxlength="60" autocomplete="off"></label>`;
}
// Devuelve el tipo elegido; si es nuevo, lo crea. false = falta el nombre.
async function tipoElegido(c, v, nuevo) {
  if (v !== '+') return v; nuevo = nuevo.trim();
  if (!nuevo) { aviso('Escribe el nombre del tipo nuevo.'); return false; }
  const ya = repetido(c, nuevo); if (ya) return ya.nombre;
  await guarda('tipos', { clase: c, nombre: nuevo }); return nuevo;
}
function fTipo(c, id) {
  const E = c === 'estado', t = tipos(c).find(x => x.id === id) || { clase: c, nombre: '' }, n = t.id ? usos(c, valorTipo(c, t)).length : 0, ico = iconoOk(t);
  const e = E ? (t.id ? est(claveEst(t)) : { color: '#1f6fb2', mal: true }) : {}, fijo = E && t.id && e.clave === 'sano', nom = E ? 'estado' : 'tipo';
  const nota = n ? `En uso en ${cuantos(c, n)}. Si cambias el nombre, también cambia ahí. ${fijo ? '' : 'Si lo borras, lo ya apuntado lo conserva.'}` : '';
  abre(`<form><h2>${t.id ? 'Editar' : 'Crear'} ${nom}</h2><label>Nombre<input name="nombre" required maxlength="60" autocomplete="off" value="${esc(t.nombre)}"></label>
  ${E ? `<label>Color en el mapa<input type="color" name="color" value="${e.color}"></label>${fijo ? '<p class="suave" style="margin-top:12px">Es el estado normal: el que se pone al marcar un problema como resuelto. Puedes cambiarle el nombre, pero no borrarlo.</p>' : `<label class="marcar"><input type="checkbox" name="mal"${e.mal ? ' checked' : ''}> Cuenta como árbol con problema</label>`}` : ''}
  ${ico ? `<div class="fila"><img class="ico gr" alt="Icono actual" src="${ico}"><label class="marcar" style="margin:0"><input type="checkbox" name="quitar"> Quitar esta foto</label></div>` : ''}
  ${enAndroid() ? '<label>Hacer la foto del icono<input type="file" name="camara" accept="image/*" capture="environment"></label>' : ''}<label>${enAndroid() ? 'O elegirla de la galería' : 'Foto para el icono (opcional)'}<input type="file" name="icono" accept="image/*"></label>
  ${nota ? `<p class="suave" style="margin-top:12px">${nota}</p>` : ''}<div class="pie"><button type="button" data-act="cerrar">Cancelar</button>${t.id && !fijo ? `<button type="button" class="mal" data-act="borratipo" data-c="${c}" data-id="${esc(t.id)}">Borrar</button>` : ''}<button class="pri">Guardar</button></div></form>`,
    async (d, form) => {
      const nombre = d.nombre.trim(); if (!nombre || nombre === '+') { aviso('Escribe un nombre.'); return false; }
      if (repetido(c, nombre, t.id)) { aviso('Ya hay uno con ese nombre.'); return false; }
      const f = form.camara?.files[0] || form.icono.files[0]; let icono = d.quitar ? '' : ico;
      if (f) try { icono = await hazIcono(f); } catch { aviso('Esa foto no se puede usar. Prueba con otra.'); return false; }
      const l = !E && t.id && nombre !== t.nombre ? usos(c, t.nombre) : [];
      await guarda('tipos', { ...t, nombre, icono, ...(E ? { color: d.color, mal: !fijo && !!d.mal } : {}) });
      for (const x of l) await guarda(CLASES[c].tabla, { ...x, [CLASES[c].campo]: nombre });
      if (c === 'gasto' && t.id) for (const x of vivos('productos').filter(x => x.categoria === t.nombre)) await guarda('productos', { ...x, categoria: nombre });
    });
}

/* ===== Fotos ===== */
async function reduce(file, lado = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('foto')), 'image/jpeg', .82));
  } finally { URL.revokeObjectURL(url); }
}
// Solo estos formatos, y el tipo sale siempre de esta tabla (nunca del archivo): nada que el navegador pueda ejecutar.
const FORMATOS = { jpg: 'image/jpeg', pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', txt: 'text/plain', csv: 'text/csv' };
const extDe = f => FORMATOS[f?.ext] ? f.ext : 'jpg';
const MAX_MB = 25;
async function prepara(file, lado) {
  const e = file.name.split('.').pop().toLowerCase(), ext = e !== 'jpg' && FORMATOS[e] ? e : file.type === 'application/pdf' ? 'pdf' : 'jpg';
  if (ext === 'jpg') return { b: await reduce(file, lado), ext };
  if (file.size > MAX_MB * 1048576) throw new Error('grande');
  return { b: new Blob([await file.arrayBuffer()], { type: FORMATOS[ext] }), ext };
}
async function guardaFotos(form, de, nombre) {
  let mal = 0;
  for (const f of [...(form.camara?.files || []), ...(form.fotos?.files || [])]) {
    try { const { b, ext } = await prepara(f), id = nid(); await ponBlob(id, b); await guarda('fotos', { id, de, nombre, ext, fecha: hoy() }); }
    catch { mal++; }
  }
  if (mal) aviso(`${mal} archivo(s) no se han podido guardar. Tienen que ser fotos o PDF de hasta ${MAX_MB} MB.`, 6000);
}
const fotosDe = id => vivos('fotos').filter(f => f.de === id);
const htmlFotos = id => { const f = fotosDe(id); return f.length ? `<div class="fotos">${f.map(x => extDe(x) !== 'jpg' ? `<button type="button" data-act="verfoto" data-id="${esc(x.id)}">Ver ${extDe(x).toUpperCase()}</button>` : `<button type="button" data-act="verfoto" data-id="${esc(x.id)}" data-foto="${esc(x.id)}" aria-label="Ver foto">…</button>`).join('')}</div>` : ''; };
async function blobFoto(id) {
  let b = await leeBlob(id); if (b) return b;
  const f = uno('fotos', id), m = modoNube(); if (!m || !f?.[m] || !navigator.onLine) return null;
  b = await nube().baja(f[m]);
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
// En la APK el selector solo enseña la galería: se añade un botón aparte para la cámara.
const campoFotos = (t, pdf) => `${enAndroid() ? '<label>Hacer una foto<input type="file" name="camara" accept="image/*" capture="environment"></label>' : ''}<label>${enAndroid() ? (pdf ? 'Elegir foto o PDF' : 'Elegir de la galería') : t}<input type="file" name="fotos" accept="image/*${pdf ? ',application/pdf' : ''}" multiple></label>`;

/* ===== Vistas ===== */
let limpia = null;
const V = {};
const botonesNube = () => `<p class="suave">Usa la misma cuenta en el móvil y en el ordenador y verás lo mismo en los dos. Es tu propia cuenta: nadie más ve tus datos.</p><div class="fila">${nubesActivas().map(m => `<button class="pri" data-act="elige" data-m="${m}">${NOMBRE_NUBE[m]}</button>`).join('')}</div>`;
V.inicio = () => {
  const prob = vivos('incidencias').filter(i => !i.resuelta && uno('arboles', i.arbol)).sort((a, b) => cmp(b.fecha, a.fecha));
  const c = campana(hoy()), g = vivos('gastos').filter(x => campana(x.fecha) === c);
  return `${!modoNube() && nubesActivas().length ? `<section class="inc"><h2 style="margin-top:0">Guarda tus datos en tu nube</h2>${botonesNube()}</section>` : ''}<button class="gordo" data-act="problema">Árbol con problema: estoy aquí</button>
  <p class="suave" style="margin-top:8px">Ponte junto al tronco. Guarda el sitio, la foto y lo que le pasa.</p>
  <h2>Pendientes de mirar (${prob.length})</h2>
  ${prob.length ? `<ul class="lista">${prob.map(i => { const a = uno('arboles', i.arbol); return `<li><a href="#/arbol/${esc(a.id)}">${punto(a.estado)}<span class="cre"><b>${esc(i.tipo)}</b><small>${esc(nomFinca(a.finca))} · ${esc(nomArbol(a))} · ${fecha(i.fecha)}</small></span></a></li>`; }).join('')}</ul>`
      : '<div class="vacio">Ningún árbol pendiente.</div>'}
  <h2>Gastado en la campaña ${c}</h2>
  <p class="total">${eur(g.reduce((s, x) => s + x.importe, 0))}</p>
  <div class="fila"><button class="pri" data-act="gasto">Apuntar gasto</button><button data-act="escanear">Escanear</button><a class="btn" href="#/estadisticas">Estadísticas</a></div>
  <h2>Documentos (${fotosDe('doc').length})</h2><div class="fila"><a class="btn" href="#/documentos">Ver documentos</a><button data-act="documento">Añadir documento</button></div>
  <p><a href="#/ayuda">Cómo se usa la app</a></p>`;
};
let filtro = { finca: '', estado: '', texto: '' };
const filtraArboles = () => vivos('arboles').filter(a => (!filtro.finca || a.finca === filtro.finca)
  && (!filtro.estado || (filtro.estado === 'mal' ? esMal(a) : a.estado === filtro.estado)));
const selEstado = () => opciones([['', 'Todos los estados'], ['mal', 'Con problema'], ...estados().map(e => [e.clave, e.nombre])], filtro.estado);
V.arboles = () => {
  const fs = vivos('fincas').sort((a, b) => cmp(a.nombre, b.nombre));
  return `<div class="fila"><button class="pri" data-act="arbol">Añadir árbol</button><button data-act="finca">Añadir finca</button><a class="btn" href="#/tipos/estado">Editar estados</a></div>
  <h2>Fincas</h2>
  ${fs.length ? `<ul class="lista">${fs.map(f => { const n = vivos('arboles').filter(a => a.finca === f.id), m = n.filter(a => esMal(a)).length; return `<li><button class="it" data-act="finca" data-id="${esc(f.id)}"><span class="cre"><b>${esc(f.nombre)}</b><small>${[f.hectareas && esc(String(f.hectareas).replace('.', ',')) + ' ha', f.arbolesTotal && esc(f.arbolesTotal) + ' árboles en total', n.length + ' con ficha', m && m + ' con problema', f.sigpac && 'SIGPAC ' + esc(f.sigpac)].filter(Boolean).join(' · ')}</small></span></button></li>`; }).join('')}</ul>` : '<div class="vacio">Empieza por crear tu primera finca.</div>'}
  <h2>Árboles con ficha</h2>
  <p class="suave">No hace falta meterlos todos: basta con los que quieras vigilar.</p>
  <div class="fila"><select data-filtro="finca" aria-label="Finca">${opFincas(filtro.finca, 'Todas las fincas')}</select><select data-filtro="estado" aria-label="Estado">${selEstado()}</select></div>
  <div id="larb">${listaArboles()}</div>`;
};
function listaArboles() {
  const l = filtraArboles().sort((a, b) => cmp(nomFinca(a.finca), nomFinca(b.finca)) || cmp(a.fila || '', b.fila || '') || cmp(a.numero || '', b.numero || ''));
  return l.length ? `<ul class="lista">${l.map(a => `<li><a href="#/arbol/${esc(a.id)}">${punto(a.estado)}<span class="cre"><b>${esc(nomArbol(a))}</b><small>${esc(nomFinca(a.finca))} · ${esc(est(a.estado).nombre)}${situado(a) ? '' : ' · sin ubicación'}</small></span></a></li>`).join('')}</ul>` : '<div class="vacio">No hay árboles que coincidan.</div>';
}
V.arbol = id => {
  const a = uno('arboles', id); if (!a) return '<div class="vacio">Este árbol ya no existe.</div>';
  const inc = vivos('incidencias').filter(i => i.arbol === id).sort((x, y) => cmp(y.fecha, x.fecha) || y.mod - x.mod);
  const sitio = situado(a) ? `${a.lat.toFixed(6)}, ${a.lng.toFixed(6)}` : '', hum = [...(a.humedad || [])].sort((x, y) => cmp(y.fecha, x.fecha));
  return `<p class="suave">${esc(nomFinca(a.finca))}</p><p style="display:flex;gap:10px;align-items:center;font-size:22px;font-weight:700">${punto(a.estado)}${esc(est(a.estado).nombre)}</p>
  <p>${[a.especie, a.variedad, a.plantado && 'Plantado en ' + a.plantado].filter(Boolean).map(esc).join(' · ')}</p>
  ${a.notas ? `<p style="white-space:pre-line">${esc(a.notas)}</p>` : ''}
  ${sitio ? `<p class="suave">${sitio}${a.precision ? ` (margen de unos ${+a.precision} m)` : ''}</p>
  <div class="fila"><a class="btn pri" href="#/ir/${esc(id)}">Llévame hasta él</a><a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}">Ruta en coche</a><button data-act="copiar" data-v="${sitio}">Copiar coordenadas</button></div>` : '<p class="vacio">Sin ubicación. Pulsa «Editar» para ponerla.</p>'}
  ${htmlFotos(id)}
  <div class="fila"><button data-act="incidencia" data-arbol="${esc(id)}">Anotar problema</button><button data-act="arbol" data-id="${esc(id)}">Editar</button></div>
  <h2>Humedad de la tierra</h2>
  ${hum.length ? `<ul class="lista">${hum.map(h => `<li><button class="it" data-act="humedad" data-arbol="${esc(id)}" data-id="${esc(h.id)}"><span class="cre"><b>${esc(String(h.valor).replace('.', ','))} %</b><small>${[fecha(h.fecha), h.prof && 'a ' + h.prof + ' cm', h.nota].filter(Boolean).map(esc).join(' · ')}</small></span><span class="suave">Editar</span></button></li>`).join('')}</ul>` : '<p class="suave">Mide junto a este árbol y junto a uno sano, a la misma profundidad, y compara.</p>'}
  <div class="fila"><button data-act="humedad" data-arbol="${esc(id)}">Medir humedad</button></div>
  <h2>Historial</h2>
  ${inc.length ? inc.map(i => `<article class="inc"><span class="et ${i.resuelta ? '' : 'mal'}">${i.resuelta ? 'Resuelto ' + fecha(i.resuelta) : 'Pendiente'}</span> <span class="suave">${fecha(i.fecha)}</span><p class="conico">${iconoTipo('problema', i.tipo)}<b>${esc(i.tipo)}</b></p>${i.descripcion ? `<p>${esc(i.descripcion)}</p>` : ''}${i.remedio ? `<p class="suave">Qué se ha hecho: ${esc(i.remedio)}</p>` : ''}${htmlFotos(i.id)}<div class="fila"><button data-act="resolver" data-id="${esc(i.id)}">${i.resuelta ? 'Volver a abrir' : 'Marcar resuelto'}</button><button data-act="incidencia" data-id="${esc(i.id)}" data-arbol="${esc(id)}">Editar</button></div></article>`).join('') : '<div class="vacio">Sin problemas anotados.</div>'}`;
};
let fg = { camp: null, finca: '' };
const gastosFiltrados = () => vivos('gastos').filter(g => (!fg.camp || campana(g.fecha) === fg.camp) && (!fg.finca || g.finca === fg.finca)).sort((a, b) => cmp(b.fecha, a.fecha) || b.mod - a.mod);
V.gastos = () => {
  const act = campana(hoy()); fg.camp ??= act;
  const cs = [...new Set([act, ...vivos('gastos').map(g => campana(g.fecha))])].sort((a, b) => cmp(b, a));
  const l = gastosFiltrados(), tot = l.reduce((s, g) => s + g.importe, 0);
  const grupo = f => { const m = new Map(); l.forEach(g => m.set(f(g), (m.get(f(g)) || 0) + g.importe)); return [...m].sort((a, b) => b[1] - a[1]); };
  const tablaG = g => `<ul class="lista">${g.map(([k, v]) => `<li><div class="it"><span class="cre">${esc(k)}<div class="barra"><i style="width:${tot > 0 ? Math.max(0, Math.round(v / tot * 100)) : 0}%"></i></div></span><span class="num">${eur(v)}</span></div></li>`).join('')}</ul>`;
  return `${subnav('gastos')}<div class="fila"><button class="pri" data-act="gasto">Apuntar gasto</button><button data-act="escanear">Escanear</button><button data-act="csv"${l.length ? '' : ' disabled'}>Pasar a Excel</button><a class="btn" href="#/tipos/gasto">Editar tipos</a></div>
  <div class="fila"><select data-fg="camp" aria-label="Campaña">${opciones([...cs.map(c => [c, 'Campaña ' + c]), ['', 'Todas las campañas']], fg.camp)}</select><select data-fg="finca" aria-label="Finca">${opFincas(fg.finca, 'Todas las fincas')}</select></div>
  <p class="total">${eur(tot)}</p>
  ${l.length ? `<h2>Por tipo</h2>${tablaG(grupo(g => g.categoria))}${fg.finca ? '' : `<h2>Por finca</h2>${tablaG(grupo(g => g.finca ? nomFinca(g.finca) : 'Común'))}`}
  <h2>Apuntes</h2><ul class="lista">${l.map(g => `<li><button class="it" data-act="gasto" data-id="${esc(g.id)}">${iconoTipo('gasto', g.categoria)}<span class="cre"><b>${esc(g.concepto || g.categoria)}</b><small>${fecha(g.fecha)} · ${esc(g.categoria)} · ${esc(g.finca ? nomFinca(g.finca) : 'Común')}${g.cantidad ? ' · ' + esc(g.cantidad) : ''}${fotosDe(g.grupo || g.id).length ? ' · con factura' : ''}</small></span><span class="num">${eur(g.importe)}</span></button></li>`).join('')}</ul>` : '<div class="vacio">No hay gastos en esta selección.</div>'}`;
};
let fd = { finca: '', clase: '', texto: '' };
function listaDocs() {
  const q = fd.texto.trim().toLowerCase(), l = fotosDe('doc').filter(d => (!fd.finca || d.finca === fd.finca) && (!fd.clase || d.clase === fd.clase) && (!q || `${d.nombre} ${d.notas || ''}`.toLowerCase().includes(q))).sort((a, b) => cmp(b.fecha, a.fecha) || b.mod - a.mod);
  return l.length ? `<ul class="lista">${l.map(d => `<li><button class="it" data-act="verfoto" data-id="${esc(d.id)}">${iconoTipo('documento', d.clase)}<span class="cre"><b>${esc(d.nombre)}</b><small>${fecha(d.fecha)} · ${esc(d.clase)} · ${esc(d.finca ? nomFinca(d.finca) : 'Común')}</small></span><span class="et">${extDe(d) === 'jpg' ? 'Foto' : extDe(d).toUpperCase()}</span></button></li>`).join('')}</ul>` : `<div class="vacio">${fotosDe('doc').length ? 'Ningún documento coincide.' : 'Guarda aquí escrituras, seguros, contratos, análisis o cualquier papel de las fincas, en foto o en PDF.'}</div>`;
}
V.documentos = () => `<div class="fila"><button class="pri" data-act="documento">Añadir documento</button><a class="btn" href="#/tipos/documento">Editar tipos</a></div>
  <div class="fila"><input type="search" data-busca placeholder="Buscar por nombre" aria-label="Buscar por nombre" value="${esc(fd.texto)}"></div>
  <div class="fila"><select data-fd="finca" aria-label="Finca">${opFincas(fd.finca, 'Todas las fincas')}</select><select data-fd="clase" aria-label="Tipo">${opciones([['', 'Todos los tipos'], ...new Set([...nombresTipo('documento'), ...fotosDe('doc').map(d => d.clase)])], fd.clase)}</select></div>
  <div id="ldoc">${listaDocs()}</div>
  <p class="suave" style="margin-top:12px">Las facturas de un gasto se guardan mejor dentro del propio gasto.</p>`;
V.ayuda = () => `<h2 style="margin-top:0">Para empezar</h2>
  <p>1. En <b>Árboles</b>, pulsa «Añadir finca» y crea las tuyas.</p><p>2. No hace falta meter todos los árboles: solo los que quieras vigilar.</p><p>3. Conecta tu nube con el botón de arriba a la derecha. Usa la misma cuenta en el móvil y en el ordenador.</p>
  <h2>Un árbol está mal</h2><p>1. Ponte junto al tronco y pulsa el <b>botón rojo</b> de Inicio.</p><p>2. Espera unos segundos a que afine el GPS.</p><p>3. Elige qué le pasa, haz la foto y guarda. Si sabes la fila y el número, ponlos: el GPS puede fallar unos metros.</p>
  <h2>Volver a ese árbol</h2><p>Ábrelo en «Pendientes de mirar» y pulsa <b>«Llévame hasta él»</b>. Verás los metros y la dirección. Cuando lo arregles, pulsa «Marcar resuelto».</p>
  <h2>Gastos y facturas</h2><p>En <b>Cuentas</b>, pulsa «Escanear» y apunta al QR de la factura o al código de barras del producto. Si no tiene código, elige ahí mismo una foto o el PDF y lee el total, la fecha y el proveedor. Revísalo siempre antes de guardar.</p><p>Con una <b>pistola</b> no hay que pulsar nada: abre la app y dispara.</p><p>En «Ingresos» van las ventas y las ayudas. En «Estadísticas» ves si la campaña da dinero.</p>
  <h2>Poner tus nombres y fotos</h2><p>En <b>Ajustes</b>, «Nombres e iconos», puedes cambiar los estados del árbol y los tipos de gasto, problema y documento: renombrar, crear, borrar y ponerles una foto. En «Icono de la app» cambias el dibujo de Mi Olivar por otro o por una foto tuya.</p>
  <h2>Sin cobertura</h2><p>Todo se guarda en el móvil y se sube cuando abras la app con internet. El mapa enseña sin cobertura solo las zonas que ya hayas visto: ábrelo antes en casa.</p>
  <h2>El botón de arriba</h2><p><b>Al día:</b> todo está en tu nube. <b>Pendiente</b> o <b>Subir cambios:</b> falta subir algo, púlsalo con internet. <b>Solo aquí:</b> los datos están únicamente en este aparato.</p>`;
V.tipos = c => {
  if (!CLASES[c]) return '<div class="vacio">Esta lista no existe.</div>';
  return `<p class="suave">Toca uno para cambiarle el nombre, ponerle una foto o borrarlo.</p><div class="fila"><button class="pri" data-act="tipo" data-c="${c}">Crear ${c === 'estado' ? 'estado' : 'tipo'}</button></div>
  <ul class="lista">${tipos(c).map(t => { const n = usos(c, valorTipo(c, t)).length; return `<li><button class="it" data-act="tipo" data-c="${c}" data-id="${esc(t.id)}">${c === 'estado' ? punto(claveEst(t)) : iconoTipo(c, t.nombre)}<span class="cre"><b>${esc(t.nombre)}</b>${n ? `<small>${cuantos(c, n)}</small>` : ''}</span><span class="suave">Editar</span></button></li>`; }).join('')}</ul>`;
};
V.ajustes = () => { const m = modoNube(), u = ls.get('ultima'); return `<h2 style="margin-top:0">Tu nube</h2>
  ${m ? `<p>${NOMBRE_NUBE[m]}. Última copia: ${u ? new Date(+u).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'todavía ninguna'}.</p>
  <p class="suave">Todo va a una carpeta «Mi Olivar» de tu cuenta. La app solo puede ver los archivos que crea ella.${enAndroid() || enPC() ? '' : ' De vez en cuando hay que volver a entrar: basta con pulsar el botón de arriba.'}</p>
  <div class="fila"><button class="pri" data-act="sync">Sincronizar ahora</button><button data-act="desconectar">Desconectar</button></div>`
    : nubesActivas().length ? botonesNube() : '<p class="vacio">La nube todavía no está activada en esta versión. Los datos se guardan solo en este dispositivo.</p>'}
  <h2>Campaña</h2><label>La campaña empieza en<select data-camp>${opciones(['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map((m, i) => [String(i + 1), m]), String(inicioCampana()))}</select></label>
  <label>Tu NIF<input data-minif autocomplete="off" value="${esc(ls.get('miNif') || '')}"></label><p class="suave">Para no confundirte con el proveedor al leer una factura.</p>
  <h2>Icono de la app</h2><div class="fila"><a class="btn" href="#/icono"><img class="ico" alt="" style="border-radius:10px;border:0;margin-right:10px" src="${iconoPropio() || 'icons/icon-192.png'}">Cambiar el icono</a></div>
  <h2>Nombres e iconos</h2><p class="suave">Cambia los nombres, crea los tuyos y ponles una foto.</p><div class="fila"><a class="btn" href="#/tipos/estado">Estados del árbol</a><a class="btn" href="#/tipos/gasto">Tipos de gasto</a><a class="btn" href="#/tipos/ingreso">Tipos de ingreso</a><a class="btn" href="#/tipos/problema">Tipos de problema</a><a class="btn" href="#/tipos/documento">Tipos de documento</a></div>
  <h2>Copia de seguridad</h2><p class="suave">Descarga fincas, árboles, problemas y gastos en un archivo. Las fotos y los documentos no van dentro: esos están en tu nube.</p>
  <div class="fila"><button data-act="exportar">Descargar copia</button><button data-act="importar">Recuperar copia</button></div>
  ${enAndroid() || enPC() ? '' : `<h2>Instalar la app</h2>
  <p><b>iPhone:</b> ábrela en Safari, pulsa Compartir y «Añadir a pantalla de inicio». Hazlo antes de meter datos: Safari y la app instalada guardan por separado.</p>
  <p><b>Ordenador:</b> en Chrome o Edge, icono de instalar en la barra de direcciones. En un Mac con Safari, Archivo > Añadir al Dock.</p>
  <p><b>Android:</b> ábrela en Chrome, menú de tres puntos, «Instalar aplicación».</p>`}
  <p class="suave">El registro oficial de tratamientos fitosanitarios se hace en el cuaderno digital de tu comunidad autónoma. Esta app no lo sustituye.</p>
  <p class="suave"><a href="privacidad.html">Privacidad</a>. Mapas: © Instituto Geográfico Nacional de España. Lectores: ZXing, Tesseract y PDF.js. Versión 2.2</p>`; };

/* ===== Icono de la app: uno de los preparados o una foto. Se guarda en «tipos» y viaja con la nube. ===== */
const DIBUJOS = {
  Olivo: ['#3d4f1f', '<path d="M47 48h6l2 32H45z" fill="#c9a36b"/><path d="M27 80h46" stroke="#c9a36b" stroke-width="3"/><g fill="#a9bf6a"><circle cx="50" cy="37" r="16"/><circle cx="36" cy="44" r="12"/><circle cx="64" cy="44" r="12"/><circle cx="42" cy="30" r="11"/><circle cx="58" cy="30" r="11"/></g><g fill="#2a3514"><ellipse cx="40" cy="40" rx="2.500" ry="3.500"/><ellipse cx="52" cy="32" rx="2.500" ry="3.500"/><ellipse cx="61" cy="42" rx="2.500" ry="3.500"/></g>'],
  Aceitunas: ['#e9edd8', '<path d="M14 82Q48 60 84 18" stroke="#6b4a26" stroke-width="4" fill="none"/><g fill="#7c9a4d"><ellipse cx="34" cy="50" rx="6" ry="18" transform="rotate(-20 34 50)"/><ellipse cx="54" cy="32" rx="6" ry="18" transform="rotate(-10 54 32)"/><ellipse cx="78" cy="42" rx="6" ry="17" transform="rotate(75 78 42)"/></g><g fill="#3f4f1c"><ellipse cx="50" cy="72" rx="12" ry="16"/><ellipse cx="72" cy="66" rx="11" ry="15"/></g><g fill="#fff" opacity=".45"><ellipse cx="46" cy="66" rx="3" ry="5"/><ellipse cx="68" cy="61" rx="3" ry="5"/></g>'],
  Tractor: ['#f3c14b', '<path d="M20 48h22V26h24l8 24h12v18H20z" fill="#b3261e"/><path d="M48 32h14l5 16H48z" fill="#dff1f8"/><path d="M28 48V34" stroke="#333" stroke-width="5"/><circle cx="68" cy="68" r="18" fill="#2b2b2b"/><circle cx="68" cy="68" r="8" fill="#f3c14b"/><circle cx="30" cy="74" r="12" fill="#2b2b2b"/><circle cx="30" cy="74" r="5" fill="#f3c14b"/>'],
  Aceite: ['#3d4f1f', '<path d="M50 14C62 34 76 46 76 62a26 26 0 0 1-52 0c0-16 14-28 26-48z" fill="#e8c23a"/><path d="M36 62a14 14 0 0 0 14 14" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".7"/>'],
  Campo: ['#9fd0ee', '<circle cx="72" cy="28" r="12" fill="#ffd34d"/><path d="M0 60Q30 40 60 56T100 52V100H0z" fill="#86a550"/><path d="M0 76Q40 60 100 74V100H0z" fill="#5c7a2e"/><g fill="#3d4f1f"><circle cx="24" cy="66" r="9"/><circle cx="48" cy="72" r="10"/><circle cx="76" cy="68" r="9"/></g><path d="M24 74v8M48 80v9M76 76v8" stroke="#6b4a26" stroke-width="4"/>'],
  Pino: ['#dfe9f1', '<path d="M46 72h8v18h-8z" fill="#6b4a26"/><path d="M50 10L70 40H30zM50 26L76 58H24zM50 44L82 76H18z" fill="#2f6b3c"/>'],
  Hoja: ['#5f8f2f', '<path d="M20 80C16 40 44 16 84 16 84 56 60 84 20 80z" fill="#eef5dc"/><path d="M20 82Q46 56 70 32" stroke="#5f8f2f" stroke-width="4" fill="none"/>']
};
const svgDibujo = n => { const [f, d] = DIBUJOS[n]; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="256" height="256"><rect width="100" height="100" fill="${f}"/>${d}</svg>`; };
const iconoPropio = () => iconoOk(uno('tipos', 'app-icono'));
const enIPhone = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const yaInstalada = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
function ponIcono() {
  const i = iconoPropio(), f = 'icons/icon-192.png';
  $('#logo').src = i || f;
  const cambia = (rel, u) => { const l = document.querySelector(`link[rel="${rel}"]`); if (l.getAttribute('href') !== u) l.href = u; };
  cambia('icon', i || f); cambia('apple-touch-icon', i || 'icons/icon-180.png');   // el iPhone lo coge al «Añadir a pantalla de inicio»
  if (enAndroid() && huella(i) !== (icoPantalla || huella(''))) iconoAndroid(true).catch(console.error);   // cambiado en otro aparato
  if (enPC() && (i || icoVentana)) iconoVentana(i || f).catch(console.error);
}
let icoVentana = '';
async function iconoVentana(u) {
  if (icoVentana === u) return; icoVentana = u;
  const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); x.drawImage(i, 0, 0, 64, 64);
  const T = window.__TAURI__; await T.window.getCurrentWindow().setIcon(await T.image.Image.new(new Uint8Array(x.getImageData(0, 0, 64, 64).data.buffer), 64, 64));
}
V.icono = () => { const i = iconoPropio(); return `<div class="conico"><img class="appico" alt="Icono actual" src="${i || 'icons/icon-192.png'}"><p class="suave" style="margin:0">Este es el icono de la app ahora. Al cambiarlo, cambia en todos tus aparatos conectados a la misma nube.</p></div>
  <h2>Elige uno</h2><div class="galeria"><button data-act="icono" data-n="" aria-label="El de siempre"><img alt="" src="icons/icon-192.png">El de serie</button>${Object.keys(DIBUJOS).map(n => `<button data-act="icono" data-n="${n}">${svgDibujo(n)}${n}</button>`).join('')}</div>
  <h2>O pon una foto tuya</h2>${enAndroid() ? '<label>Hacer una foto<input type="file" data-icono accept="image/*" capture="environment"></label>' : ''}<label>Elegir una foto<input type="file" data-icono accept="image/*"></label><p class="suave" style="margin-top:8px">Se usa el centro de la foto, en cuadrado.</p>
  <h2>En la pantalla del aparato</h2>${enAndroid() ? `<p>Al cambiarlo aquí cambia dentro de la app. El icono de la app en el móvil es siempre el de serie: Android no deja cambiarlo.</p><p>Si quieres, puedes añadir a la pantalla un <b>acceso directo</b> con tu imagen. Abre la misma app y cambia solo cuando cambies el icono aquí. Algunos móviles le ponen un marco blanco.</p><div class="fila"><button class="pri" data-act="iconopantalla">Añadir acceso directo</button></div><p class="suave"><b>No borres el icono de la app:</b> en muchos móviles, quitarlo de la pantalla la desinstala y se pierden los datos.</p><p class="suave">Si no aparece, da permiso en Ajustes del móvil, Aplicaciones, Mi Olivar, «Accesos directos en la pantalla de inicio».</p>`
    : enPC() ? '<p>Cambia en la ventana y en la barra de tareas mientras la app está abierta. El del escritorio lo cambia Windows: botón derecho, Propiedades, «Cambiar icono».</p>'
    : enIPhone() ? (yaInstalada() ? '<p>El iPhone coge el icono al instalar la app. Para cambiarlo hay que quitarla y volver a añadirla, y <b>se borran los datos de este iPhone</b>: hazlo solo si arriba pone «Al día».</p><p>Abre la dirección en Safari, elige allí el icono en Ajustes y pulsa Compartir, «Añadir a pantalla de inicio».</p>' : '<p>Elige aquí el icono y después pulsa Compartir, «Añadir a pantalla de inicio». El iPhone cogerá el que esté puesto en ese momento.</p>')
    : '<p>En el ordenador cambia dentro de la app y en la pestaña. El de la app instalada lo pone el navegador.</p>'}`; };
// Android: cambia el icono de la pantalla. Si aún no está puesto, lo pide una vez (salvo «solo»).
let icoPantalla = ls.get('icoPantalla') || '';
const huella = t => t.length + '-' + t.slice(-40);
async function iconoAndroid(solo) {
  const i = iconoPropio(), f = i || await hazIcono(await (await fetch('icons/icon-512.png')).blob(), 256);
  icoPantalla = huella(i); ls.set('icoPantalla', icoPantalla);
  return (await Capacitor.Plugins.IconoApp.poner({ nombre: 'Mi Olivar', imagen: f.split(',')[1], soloCambiar: !!solo }))?.hecho;
}
async function guardaIcono(icono) {
  await guarda('tipos', { ...(S.tipos.get('app-icono') || {}), id: 'app-icono', clase: 'app', nombre: 'Icono de la app', icono });
  let h = ''; if (enAndroid()) h = await iconoAndroid(true).catch(e => { console.error(e); return 'no'; });
  ponIcono(); pinta();
  aviso(h === 'cambiado' ? 'Icono cambiado, también en la pantalla del móvil.' : icono ? 'Icono cambiado.' : 'Vuelve el icono de siempre.', 3500);
}

/* ===== Mapa ===== */
let sinCopia = false;
const Teselas = L.TileLayer.extend({
  createTile(c, listo) {
    const i = document.createElement('img'), u = this.getTileUrl(c); i.alt = '';
    i.onload = () => { if (i.src.startsWith('blob:')) URL.revokeObjectURL(i.src); listo(null, i); }; i.onerror = () => listo(new Error('mapa'), i);
    tesela(u).then(b => { i.src = b ? URL.createObjectURL(b) : u; }, () => { i.src = u; }); return i;
  }
});
// Las zonas ya vistas quedan guardadas para el campo sin cobertura.
async function tesela(u) {
  if (sinCopia || !window.caches) return null;
  const c = await caches.open('teselas-v1'), hay = await c.match(u); if (hay) return hay.blob();
  try {
    const r = await fetch(u); if (!r.ok) return null;
    await c.put(u, r.clone());
    if (Math.random() < .02) c.keys().then(k => k.slice(0, Math.max(0, k.length - 1500)).forEach(x => c.delete(x)));
    return r.blob();
  } catch { if (navigator.onLine) sinCopia = true; return null; }
}
function capas(m) {
  const w = (cap, capa, fmt) => new Teselas(`https://www.ign.es/wmts/${cap}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${capa}&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${fmt}`, { maxNativeZoom: 19, maxZoom: 21, attribution: '© IGN España' });
  const foto = w('pnoa-ma', 'OI.OrthoimageCoverage', 'image/jpeg').addTo(m);
  L.control.layers({ 'Foto aérea': foto, 'Callejero': w('ign-base', 'IGNBaseTodo', 'image/jpeg') }, null, { position: 'topright' }).addTo(m);
}
const circulo = a => {
  const e = est(a.estado), l = e.mal ? 38 : 30;
  return e.icono ? L.marker([a.lat, a.lng], { icon: L.divIcon({ className: 'marca', iconSize: [l, l], popupAnchor: [0, -l / 2], html: `<img alt="" style="border-color:${e.color}" src="${e.icono}">` }) })
    : L.circleMarker([a.lat, a.lng], { radius: e.mal ? 11 : 7, color: '#fff', weight: 2, fillColor: e.color, fillOpacity: 1 });
};
const yo = p => L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 });
V.mapa = () => `<div class="barmapa"><select data-filtro="finca" aria-label="Finca">${opFincas(filtro.finca, 'Todas las fincas')}</select><select data-filtro="estado" aria-label="Estado">${selEstado()}</select></div><div id="mapa"></div><button class="pri flota" data-act="yo">Dónde estoy</button>`;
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
  l.forEach(a => circulo(a).bindPopup(`<b>${esc(nomArbol(a))}</b><br>${esc(nomFinca(a.finca))} · ${esc(est(a.estado).nombre)}${abiertas(a.id).map(i => '<br>' + esc(i.tipo)).join('')}<br><a class="btn" href="#/arbol/${esc(a.id)}">Abrir ficha</a>`).addTo(grupoM));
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
const TIT = { inicio: 'Mi Olivar', mapa: 'Mapa', arboles: 'Fincas y árboles', gastos: 'Gastos', ingresos: 'Ingresos', estadisticas: 'Estadísticas', productos: 'Productos', ajustes: 'Ajustes', documentos: 'Documentos', ayuda: 'Cómo se usa', icono: 'Icono de la app', ir: 'Ir al árbol' };
function ruta() { const [, v, id] = location.hash.split('/'); return [V[v] ? v : 'inicio', id ? decodeURIComponent(id) : '']; }
function pinta(arriba) {
  const [v, id] = ruta(), m = $('#vista');
  limpia?.(); limpia = null; urls.forEach(URL.revokeObjectURL); urls = [];
  m.className = v === 'mapa' || v === 'ir' ? 'lleno' : '';
  m.innerHTML = V[v](id);
  $('#titulo').textContent = v === 'arbol' ? (uno('arboles', id) ? nomArbol(uno('arboles', id)) : 'Árbol') : v === 'tipos' ? CLASES[id]?.titulo || 'Tipos' : TIT[v];
  const on = { arbol: 'arboles', ir: 'arboles', documentos: 'inicio', ayuda: 'inicio', icono: 'ajustes', ingresos: 'gastos', estadisticas: 'gastos', productos: 'gastos', tipos: id === 'gasto' || id === 'ingreso' ? 'gastos' : id === 'documento' ? 'inicio' : id === 'estado' ? 'arboles' : 'ajustes' }[v] || v;
  document.querySelectorAll('#nav a').forEach(a => { const s = a.hash === '#/' + on; a.classList.toggle('on', s); s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  if (v === 'mapa') montaMapa(); if (v === 'ir') montaGuia(id);
  if (arriba) scrollTo(0, 0);
  ponIcono(); pintaFotos();
}

/* ===== Formularios ===== */
const dlg = $('#dlg'); let alGuardar = null;
// Al ver un archivo desde un formulario, el formulario se aparta tal como está y luego se vuelve a él.
let vuelta = null;
function aparta() { if (!dlg.open || !dlg.querySelector('form')) return; vuelta = { nodos: [...dlg.childNodes].filter(n => n !== cajaAviso), fn: alGuardar, y: dlg.scrollTop }; }
function vuelve() { const v = vuelta; vuelta = null; if (!v) return cierra(); dlg.replaceChildren(...v.nodos); alGuardar = v.fn; dlg.scrollTop = v.y; }
function abre(html, fn) { paraCamara(); dlg.innerHTML = html; alGuardar = fn; if (!dlg.open) { dlg.showModal(); if (matchMedia('(hover:none)').matches) document.activeElement?.blur(); /* que no salte el teclado */ } dlg.scrollTop = 0; pintaFotosDlg(); }
function pintaFotosDlg() { if (dlg.querySelector('[data-foto]')) pintaFotos(); }
const cierra = () => { p_acaba?.(); dlg.close(); };
dlg.addEventListener('close', () => { p_acaba?.(); paraCamara(); document.body.append(cajaAviso); dlg.innerHTML = ''; alGuardar = vuelta = null; });
const pie = (id, act) => `<div class="pie"><button type="button" data-act="cerrar">Cancelar</button>${id ? `<button type="button" class="mal" data-act="${act}" data-id="${esc(id)}">Borrar</button>` : ''}<button class="pri">Guardar</button></div>`;
dlg.addEventListener('submit', async e => {
  e.preventDefault(); if (!alGuardar) return;
  const b = e.target.querySelector('.pie .pri'); b.disabled = true;
  try { const r = await alGuardar(Object.fromEntries(new FormData(e.target)), e.target); if (r !== false) { const otro = e.target.dataset.otro; cierra(); pinta(); if (otro) setTimeout(fEscaner, 60); } else delete e.target.dataset.otro; }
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
  <div class="dos"><label>Fila<input name="fila" value="${esc(a.fila)}"></label><label>Número<input name="numero" value="${esc(a.numero)}"></label><label>Especie<input name="especie" value="${esc(a.especie)}"></label><label>Variedad<input name="variedad" placeholder="Picual…" value="${esc(a.variedad)}"></label><label>Año de plantación<input name="plantado" type="number" min="1000" max="2100" value="${esc(a.plantado)}"></label></div>
  <fieldset class="chips"><legend>Estado</legend>${[...estados(), ...(estados().some(e => e.clave === est(a.estado).clave) ? [] : [est(a.estado)])].map(e => `<label><input type="radio" name="estado" value="${esc(e.clave)}"${e.clave === est(a.estado).clave ? ' checked' : ''}><span>${punto(e.clave)}${esc(e.nombre)}</span></label>`).join('')}</fieldset>
  ${campoSitio(sitio || (situado(a) ? `${a.lat.toFixed(6)}, ${a.lng.toFixed(6)}` : ''))}
  <label>Notas<textarea name="notas">${esc(a.notas)}</textarea></label>${campoFotos('Añadir fotos')}${pie(a.id, 'borraarbol')}</form>`,
    async (d, form) => {
      const c = coords(d.sitio); if (d.sitio.trim() && !c) { aviso('Las coordenadas no son válidas. Ejemplo: 37.123456, -3.654321', 6000); return false; }
      const igual = c && situado(a) && metros(a, c) < .5;
      const r = await guarda('arboles', { ...a, finca: d.finca, fila: d.fila.trim(), numero: d.numero.trim(), especie: d.especie.trim(), variedad: d.variedad.trim(), plantado: d.plantado, estado: d.estado, notas: d.notas.trim(), lat: c?.lat ?? null, lng: c?.lng ?? null, precision: +form.dataset.precision || (igual ? a.precision : null) });
      await guardaFotos(form, r.id, nomFinca(r.finca) + ' ' + nomArbol(r));
    });
}
const camposInc = i => `${campoTipo('problema', 'tipo', 'Qué le pasa', i.tipo)}<label>Detalles<textarea name="descripcion" placeholder="Qué se ve, en qué parte del árbol…">${esc(i.descripcion)}</textarea></label>`;
function estadoPor(tipo, antes) {
  const k = /rota|Golpe|Robo/.test(tipo) ? 'roto' : /agua/.test(tipo) ? 'vigilar' : antes && est(antes).mal ? antes : 'enfermo', l = estados();
  return (l.find(e => e.clave === k) || l.find(e => e.mal) || est('enfermo')).clave;   // por si ese estado se ha borrado
}
// Lecturas de humedad: van dentro de la ficha del árbol. Se escriben a mano, valen de cualquier medidor.
function fHumedad(arbol, id) {
  const l = uno('arboles', arbol)?.humedad || [], h = l.find(x => x.id === id) || { fecha: hoy(), prof: l.at(-1)?.prof ?? 20 };
  abre(`<form><h2>${h.id ? 'Editar medida' : 'Medir humedad'}</h2><p class="suave">Pincha en la tierra, al lado del árbol, y escribe lo que marca el medidor.</p>
  <div class="dos"><label>Humedad (%)<input name="valor" inputmode="decimal" required value="${esc(String(h.valor ?? '').replace('.', ','))}"></label><label>Profundidad (cm)<input name="prof" type="number" min="0" max="300" value="${esc(h.prof)}"></label></div>
  <label>Fecha<input type="date" name="fecha" required value="${esc(h.fecha)}"></label><label>Nota<input name="nota" maxlength="120" placeholder="Junto al gotero, después de llover…" value="${esc(h.nota)}"></label>
  <div class="pie"><button type="button" data-act="cerrar">Cancelar</button>${h.id ? `<button type="button" class="mal" data-act="borrahumedad" data-arbol="${esc(arbol)}" data-id="${esc(h.id)}">Borrar</button>` : ''}<button class="pri">Guardar</button></div></form>`,
    async d => {
      const v = numero(d.valor); if (v == null || !(v >= 0 && v <= 100)) { aviso('La humedad va de 0 a 100.'); return false; }
      const a = uno('arboles', arbol), n = { id: h.id || nid(), valor: v, prof: d.prof === '' ? '' : +d.prof, fecha: d.fecha, nota: d.nota.trim() };
      await guarda('arboles', { ...a, humedad: [...(a.humedad || []).filter(x => x.id !== n.id), n] });
    });
}
function fIncidencia(id, arbol) {
  const i = uno('incidencias', id) || { arbol, fecha: hoy() }, a = uno('arboles', arbol);
  abre(`<form><h2>${i.id ? 'Editar problema' : 'Anotar problema'}</h2>${camposInc(i)}<label>Qué se ha hecho<textarea name="remedio">${esc(i.remedio)}</textarea></label><label>Fecha<input type="date" name="fecha" required value="${esc(i.fecha)}"></label>
  ${campoFotos('Añadir fotos')}${pie(i.id, 'borrainc')}</form>`, async (d, form) => {
    const tp = await tipoElegido('problema', d.tipo, d.tipoNuevo); if (!tp) return false; d.tipo = tp;
    const r = await guarda('incidencias', { ...i, tipo: d.tipo, descripcion: d.descripcion.trim(), remedio: d.remedio.trim(), fecha: d.fecha });
    if (!i.id) await guarda('arboles', { ...uno('arboles', arbol), estado: estadoPor(d.tipo, a.estado) });
    await guardaFotos(form, r.id, nomArbol(a) + ' ' + d.tipo);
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
      const tp = await tipoElegido('problema', d.tipo, d.tipoNuevo); if (!tp) return false; d.tipo = tp;
      const estado = estadoPor(d.tipo, a?.estado);
      a = await guarda('arboles', a ? { ...a, estado } : { finca: d.finca, fila: d.fila.trim(), numero: d.numero.trim(), especie: 'Olivo', estado, lat: c.lat, lng: c.lng, precision: c.precision || null });
      const i = await guarda('incidencias', { arbol: a.id, tipo: d.tipo, descripcion: d.descripcion.trim(), fecha: hoy() });
      await guardaFotos(form, i.id, nomArbol(a) + ' ' + d.tipo);
      aviso('Guardado. Lo tienes en «Pendientes» y en el mapa.');
    });
  situar(p => { pos = p; const g = $('#gps'); if (g) g.textContent = `Afinando… margen de ${p.precision} m`; }).then(p => {
    pos = p; const g = $('#gps'); if (!g) return;
    g.textContent = `Ubicación guardada, margen de ${p.precision} m.${p.precision > 10 ? ' Es poco preciso: pon fila y número si los sabes.' : ''}`;
    const cerca = vivos('arboles').filter(situado).map(a => [a, metros(a, p)]).filter(x => x[1] <= Math.max(12, Math.min(p.precision, 25))).sort((x, y) => x[1] - y[1]).slice(0, 6);
    if (cerca.length) $('#quien').innerHTML = `<label>¿Es uno de estos?<select name="cual" data-cual>${opciones([['', 'No, es un árbol nuevo'], ...cerca.map(([a, m]) => [a.id, `${nomArbol(a)}, a ${dist(m)}`])], '')}</select></label>`;
  }).catch(e => { const g = $('#gps'); if (g) { g.textContent = errorGPS(e); $('#mano').hidden = false; } });
}
// «pre» trae lo leído de un QR o de un código de barras; «archivo», la foto de la factura.
function fGasto(id, pre, archivo) {
  const g = uno('gastos', id) || { fecha: hoy(), finca: fg.finca, ...pre }, cod = g.codigo, raiz = g.grupo || g.id, resto = g.id ? deFactura(raiz).filter(x => x.id !== g.id) : [];
  abre(`<form${g.id || pre ? '' : ' data-nuevogasto'}><h2>${g.id ? 'Editar gasto' : 'Apuntar gasto'}</h2>${g.id ? `<div class="fila">${botonesArchivo(raiz)}${resto.length ? `<button type="button" data-act="factura" data-id="${esc(raiz)}">Editar toda la factura</button>` : ''}</div>` : ''}${g.id || pre ? '' : '<button type="button" style="width:100%" data-act="escanear">Escanear factura o producto</button>'}${cod ? `<p class="suave">Código ${esc(cod)}</p><label>Producto<input name="concepto" required maxlength="80" value="${esc(g.concepto)}"></label><div class="dos"><label>Unidades<input name="unidades" inputmode="decimal" data-por="precioUd" value="${enComa(g.unidades)}"></label><label>Precio unidad (€)<input name="precioUd" inputmode="decimal" data-por="unidades" value="${enComa(g.precioUd)}"></label></div>` : ''}
  <div class="dos"><label>Importe (€)<input name="importe" inputmode="decimal" required placeholder="0,00" value="${enEuros(g.importe)}"></label><label>Fecha<input type="date" name="fecha" required value="${esc(g.fecha)}"></label></div>
  <label>Finca<select name="finca">${opFincas(g.finca, 'Común (todas las fincas)')}</select></label>${resto.length ? `<label class="marca"><input type="checkbox" name="todaFactura">Poner esta finca en toda la factura</label><p class="suave">La factura tiene ${resto.length + 1} conceptos. El proveedor, su NIF, la fecha y el número se cambian en todos a la vez.</p>` : ''}
  ${campoTipo('gasto', 'categoria', 'Tipo', g.categoria)}${cod ? '' : `<label>Concepto<input name="concepto" placeholder="Qué has comprado" value="${esc(g.concepto)}"></label>`}
  <div class="dos">${cod ? '' : `<label>Cantidad<input name="cantidad" placeholder="500 kg" value="${esc(g.cantidad)}"></label>`}<label>Proveedor<input name="proveedor" list="provs" value="${esc(g.proveedor)}"></label>${g.id || g.nif || g.numFactura ? `<label>Nº de factura<input name="numFactura" value="${esc(g.numFactura)}"></label><label>NIF del proveedor<input name="nif" autocomplete="off" value="${esc(g.nif)}"></label>` : ''}</div>
  <datalist id="provs">${[...new Set(vivos('gastos').map(x => x.proveedor).filter(Boolean))].sort(cmp).map(x => `<option value="${esc(x)}">`).join('')}</datalist>
  ${archivo ? '<p class="gps">La foto de la factura se guarda con el gasto.</p>' : ''}${campoFotos(archivo || g.id ? 'Añadir otra foto o PDF' : 'Factura o ticket (foto o PDF)', true)}${cod && !g.id ? '<div class="pie"><button type="button" style="flex:1" data-act="otro">Guardar y escanear otro</button></div>' : ''}${pie(g.id, 'borragasto')}</form>`,
    async (d, form) => {
      const n = numero(d.importe); if (n == null || !Number.isFinite(n)) { aviso('Revisa el importe.'); return false; }
      const ud = numero(d.unidades), pu = numero(d.precioUd); if ([ud, pu].some(x => x != null && !(x >= 0))) { aviso('Revisa las unidades y el precio.'); return false; }
      const cat = await tipoElegido('gasto', d.categoria, d.tipoNuevo); if (!cat) return false; d.categoria = cat;
      const r = await guarda('gastos', { ...g, importe: redondea(n), fecha: d.fecha, categoria: d.categoria, concepto: d.concepto.trim(), cantidad: cod ? (ud == null ? '' : nf(ud) + ' ud') : d.cantidad.trim(), proveedor: d.proveedor.trim(), finca: d.finca, ...(cod ? { unidades: ud, precioUd: pu ?? (ud > 0 ? redondea(n / ud, 4) : null) } : {}), ...(d.numFactura == null ? form.leido : { numFactura: d.numFactura.trim(), nif: limpiaNif(d.nif) }) });
      for (const x of resto) {
        const y = { ...x, proveedor: r.proveedor, fecha: r.fecha, numFactura: r.numFactura, nif: r.nif, finca: d.todaFactura ? r.finca : x.finca };
        if (['proveedor', 'fecha', 'numFactura', 'nif', 'finca'].some(k => (y[k] || '') !== (x[k] || ''))) await guarda('gastos', y);
      }
      if (cod && !vivos('gastos').some(x => x.codigo === cod && x.fecha > r.fecha)) await guarda('productos', { ...(S.productos.get(idProducto(cod)) || {}), id: idProducto(cod), codigo: cod, nombre: r.concepto, categoria: r.categoria, precio: r.precioUd, proveedor: r.proveedor, borrado: false });
      const nom = 'Factura ' + d.fecha + ' ' + (d.concepto.trim() || d.categoria);
      if (archivo) await guardaFotos({ fotos: { files: [].concat(archivo) } }, r.id, nom);
      await guardaFotos(form, r.grupo || r.id, nom);
    });
}

function fDocumento(id) {
  const d0 = uno('fotos', id) || { fecha: hoy(), finca: fd.finca };
  abre(`<form><h2>${d0.id ? 'Editar documento' : 'Añadir documento'}</h2>${d0.id ? '' : `${enAndroid() ? '<label>Hacer una foto<input type="file" name="camara" accept="image/*" capture="environment"></label>' : ''}<label>${enAndroid() ? 'O elegir un archivo' : 'Archivo (foto, PDF, Word o Excel)'}<input type="file" name="fotos" accept="image/*,${Object.keys(FORMATOS).filter(e => e !== 'jpg').map(e => '.' + e)},application/pdf"></label>`}
  <label>Nombre<input name="nombre" maxlength="80" placeholder="${d0.id ? '' : 'Si lo dejas vacío, el del archivo'}" value="${esc(d0.nombre)}"></label>${campoTipo('documento', 'clase', 'Tipo', d0.clase)}
  <div class="dos"><label>Fecha<input type="date" name="fecha" required value="${esc(d0.fecha)}"></label><label>Finca<select name="finca">${opFincas(d0.finca, 'Común (todas las fincas)')}</select></label></div><label>Notas<textarea name="notas">${esc(d0.notas)}</textarea></label>${pie(d0.id, 'borrafoto')}</form>`,
    async (d, form) => {
      const f = form.camara?.files[0] || form.fotos?.files[0]; let nuevo = {};
      if (!d0.id && !f) { aviso('Falta elegir el archivo o hacer la foto.'); return false; }
      const nombre = d.nombre.trim() || d0.nombre || f.name.replace(/\.[^.]+$/, '') || 'Documento';
      let x; if (f) try { x = await prepara(f, 2400); } catch (e) { aviso(e.message === 'grande' ? `Pesa demasiado: el máximo son ${MAX_MB} MB.` : 'Ese archivo no se puede guardar. Vale foto, PDF, Word o Excel.', 6000); return false; }
      const clase = await tipoElegido('documento', d.clase, d.tipoNuevo); if (!clase) return false;
      if (x) { nuevo = { id: nid(), de: 'doc', ext: x.ext }; await ponBlob(nuevo.id, x.b); }
      await guarda('fotos', { ...(uno('fotos', id) || {}), ...nuevo, nombre, clase, fecha: d.fecha, finca: d.finca, notas: d.notas.trim() });
    });
}

/* ===== Acciones ===== */
let abierto = null; // archivo que se está viendo, para enviarlo
const borraFotos = async de => { for (const f of fotosDe(de)) { await borra('fotos', f.id); await quitaBlob(f.id); } };
function descarga(nombre, texto, tipo) {
  if (enAndroid()) return comparteAndroid(nombre, new Blob([texto], { type: tipo }));
  const u = URL.createObjectURL(new Blob([texto], { type: tipo })), a = document.createElement('a');
  a.href = u; a.download = nombre; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
function tablaExcel(nombre, cab, filas) {
  // Un texto que empiece por = + - @ se escribe como texto para que Excel no lo ejecute.
  const q = v => { if (typeof v === 'number') return String(v).replace('.', ','); v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  return descarga(nombre, '\ufeff' + [cab, ...filas].map(f => f.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
}
const A = {
  tipo: d => fTipo(d.c, d.id),
  async borratipo(d) {
    const t = tipos(d.c).find(x => x.id === d.id); if (!t) return;
    if (tipos(d.c).length === 1) return aviso('Tiene que quedar al menos uno.');
    if (confirm(`¿Borrar «${t.nombre}» de la lista?`)) { await guarda('tipos', { ...t, borrado: true }); cierra(); pinta(); }
  },
  async icono(d) { return guardaIcono(d.n ? await hazIcono(new Blob([svgDibujo(d.n)], { type: 'image/svg+xml' }), 256) : ''); },
  async iconopantalla() {
    const h = await iconoAndroid(false).catch(() => 'no');
    aviso(h === 'cambiado' ? 'Ya estaba en la pantalla: actualizado.' : h === 'pedido' ? 'Acepta el aviso del móvil para ponerlo.' : 'Tu móvil no ha dejado crear el icono. Mira el permiso de «Accesos directos».', 7000);
  },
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
  humedad: d => fHumedad(d.arbol, d.id),
  async borrahumedad(d) {
    const a = uno('arboles', d.arbol); if (!a || !confirm('¿Borrar esta medida?')) return;
    await guarda('arboles', { ...a, humedad: a.humedad.filter(x => x.id !== d.id) }); cierra(); pinta();
  },
  async resolver(d) {
    const i = uno('incidencias', d.id); if (!i) return; await guarda('incidencias', { ...i, resuelta: i.resuelta ? '' : hoy() });
    const a = uno('arboles', i.arbol); if (a) await guarda('arboles', { ...a, estado: abiertas(a.id).length ? estadoPor('', a.estado) : esMal(a) ? 'sano' : a.estado }); pinta();
  },
  async borrafinca(d) {
    if (vivos('arboles').some(a => a.finca === d.id) || vivos('gastos').some(g => g.finca === d.id) || fotosDe('doc').some(g => g.finca === d.id) || vivos('ingresos').some(g => g.finca === d.id)) return aviso('Esta finca tiene árboles, gastos, ingresos o documentos. Muévelos o bórralos antes.', 6000);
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
    const a = uno('arboles', i.arbol); if (a && !abiertas(a.id).length) await guarda('arboles', { ...a, estado: esMal(a) ? 'sano' : a.estado }); cierra(); pinta();
  },
  async borragasto(d) { if (confirm('¿Borrar este gasto?')) {
    // Si otros gastos comparten su factura, la factura pasa al siguiente.
    const h = vivos('gastos').filter(g => g.grupo === d.id); if (h.length) { for (const f of fotosDe(d.id)) await guarda('fotos', { ...f, de: h[0].id }); for (const g of h) await guarda('gastos', { ...g, grupo: g === h[0] ? '' : h[0].id }); }
    await borraFotos(d.id); await borra('gastos', d.id); cierra(); pinta(); } },
  detalle: d => fDetalle(d.c, d.k), escanear: () => fEscaner(), unsolo: (d, b) => b.closest('form').unSolo(),
  otro(d, b) { const f = b.closest('form'); f.dataset.otro = '1'; if (!f.reportValidity()) return delete f.dataset.otro; f.requestSubmit(); },
  producto: d => fProducto(d.id), ingreso: d => fIngreso(d.id),
  async borraproducto(d) { if (confirm('¿Olvidar este producto? Los gastos ya apuntados se quedan.')) { await borra('productos', d.id); cierra(); pinta(); } },
  async borraingreso(d) { if (confirm('¿Borrar este ingreso?')) { await borraFotos(d.id); await borra('ingresos', d.id); cierra(); pinta(); } },
  barra(d, b) { const f = b.closest('figure'); f.querySelectorAll('.gr').forEach(x => x.classList.toggle('on', x === b)); f.querySelector('.dato').textContent = d.t; },
  csvi: () => tablaExcel(`ingresos-${(fi.camp || 'todos').replace('/', '-')}.csv`, ['Fecha', 'Campaña', 'Tipo', 'Finca', 'Comprador', 'Kilos', 'Precio por kilo', 'Rendimiento', 'Notas', 'Importe'], ingresosFiltrados().map(g => [fecha(g.fecha), campana(g.fecha), g.tipo, g.finca ? nomFinca(g.finca) : 'Común', g.comprador, g.kilos, g.precioKg, g.rendimiento, g.notas, g.importe])),
  async verfoto(d) {
    const f = uno('fotos', d.id); if (!f) return;
    let b = await blobFoto(d.id).catch(() => null); const ext = extDe(f), doc = f.de === 'doc';
    if (b) b = new Blob([b], { type: FORMATOS[ext] });
    const u = b && URL.createObjectURL(b), nom = `${f.nombre || 'Foto'}.${ext}`.replace(/[\\/:*?"<>|#%]/g, '-');
    if (u) urls.push(u);
    aparta();
    abre(`${doc ? `<h2>${esc(f.nombre)}</h2><p class="suave">${fecha(f.fecha)} · ${esc(f.clase)} · ${esc(f.finca ? nomFinca(f.finca) : 'Común')}</p>${f.notas ? `<p style="white-space:pre-line">${esc(f.notas)}</p>` : ''}` : ''}
    ${!b ? '<p class="vacio">El archivo está en la nube. Conéctate a internet, pulsa el botón de arriba y vuelve a abrirlo.</p>' : ext === 'jpg' ? `<img class="grande" alt="${esc(f.nombre || 'Foto')}" src="${u}">` : ext === 'pdf' ? '<div class="hojas"><p class="suave">Abriendo el PDF…</p></div>' : ''}
    <div class="fila">${!b ? '' : enAndroid() ? '<button class="pri" data-act="comparte">Abrir o enviar</button>' : `${ext === 'pdf' && !enPC() ? `<a class="btn pri" href="${u}" target="_blank">Abrir</a>` : ''}<a class="btn" href="${u}" download="${esc(nom)}">Descargar</a>${navigator.canShare?.({ files: [new File([b], nom, { type: b.type })] }) ? '<button data-act="comparte">Enviar</button>' : ''}`}</div>
    <div class="pie"><button class="mal" data-act="borrafoto" data-id="${esc(d.id)}">Borrar</button>${doc ? `<button data-act="documento" data-id="${esc(d.id)}">Editar</button>` : ''}<button class="pri" data-act="volver">${vuelta ? 'Volver' : 'Cerrar'}</button></div>`);
    abierto = b && { b, nom }; if (b && ext === 'pdf') pintaHojas(b);
  },
  comparte() {
    if (!abierto) return; const { b, nom } = abierto;
    if (enAndroid()) return comparteAndroid(nom, b);
    return navigator.share({ files: [new File([b], nom, { type: b.type })] }).catch(e => { if (e.name !== 'AbortError') throw e; });
  },
  documento: d => fDocumento(d.id),
  async borrafoto(d) { if (confirm('¿Borrar este archivo?')) { await borra('fotos', d.id); await quitaBlob(d.id); if (!vuelta) cierra(); else { vuelve(); dlg.querySelectorAll(`[data-act=verfoto][data-id="${CSS.escape(d.id)}"]`).forEach(x => x.remove()); } pinta(); } },
  volver: () => vuelve(),
  factura: d => fFactura(d.id), quitalinea: (d, b) => b.closest('form').quita(b.closest('fieldset')), otralinea: (d, b) => b.closest('form').otra(),
  async borrafactura(d) {
    const l = deFactura(d.id); if (!confirm(l.length > 1 ? `¿Borrar la factura entera, con sus ${l.length} conceptos?` : '¿Borrar este gasto?')) return;
    await borraFotos(d.id); for (const g of l) await borra('gastos', g.id); cierra(); pinta();
  },
  csv: () => tablaExcel(`gastos-${(fg.camp || 'todos').replace('/', '-')}.csv`, ['Fecha', 'Campaña', 'Tipo', 'Concepto', 'Cantidad', 'Proveedor', 'NIF', 'Factura', 'Finca', 'Importe'], gastosFiltrados().map(g => [fecha(g.fecha), campana(g.fecha), g.categoria, g.concepto, g.cantidad, g.proveedor, g.nif, g.numFactura, g.finca ? nomFinca(g.finca) : 'Común', g.importe])),
  exportar() { descarga(`mi-olivar-${hoy()}.json`, JSON.stringify(paquete()), 'application/json'); },
  importar() {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => { try { const n = await mezcla(JSON.parse(await i.files[0].text())); if (n) marcaPendiente(); pinta(); aviso(n ? `Recuperados ${n} apuntes.` : 'La copia no traía nada más nuevo que lo que ya tienes.'); } catch { aviso('Ese archivo no es una copia de Mi Olivar.', 6000); } }; i.click();
  },
  sync() {
    if (modoNube()) return sincroniza(true); const l = nubesActivas();
    if (!l.length) return aviso('La nube aún no está activada en esta versión. Los datos se guardan en este dispositivo.', 5000);
    abre(`<h2>¿Dónde quieres guardar tus datos?</h2>${botonesNube()}<div class="pie"><button data-act="cerrar">Ahora no</button></div>`);
  },
  async elige(d) {
    if (!navigator.onLine) return aviso('Hace falta internet para conectar la cuenta.');
    if (dlg.open) cierra(); ['token', 'caduca', 'refresco', 'cuenta', 'ultima'].forEach(k => ls.set(k, null)); ls.set('modo', d.m); ls.set('pend', Date.now()); await sincroniza(true);
  },
  desconectar() { ['token', 'caduca', 'refresco', 'cuenta', 'ultima', 'modo'].forEach(k => ls.set(k, null)); faltaPermiso = false; aviso('Desconectado. Los datos siguen en este dispositivo.'); estadoNube(); pinta(); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault();
  Promise.resolve(A[b.dataset.act]?.({ ...b.dataset }, b)).catch(x => { console.error(x); aviso('Algo ha fallado. Prueba otra vez.'); });
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.filtro) { filtro[t.dataset.filtro] = t.value; if (mapa) pintaMapa('nuevo'); else $('#larb').innerHTML = listaArboles(); }
  else if (t.dataset.fg) { fg[t.dataset.fg] = t.value; pinta(); }
  else if (t.dataset.fd) { fd[t.dataset.fd] = t.value; $('#ldoc').innerHTML = listaDocs(); }
  else if ('icono' in t.dataset) { if (t.files[0]) hazIcono(t.files[0], 256).then(guardaIcono).catch(() => aviso('Esa foto no se puede usar. Prueba con otra.')); }
  else if (t.dataset.fi) { fi[t.dataset.fi] = t.value; pinta(); }
  else if (t.dataset.fe) { fe[t.dataset.fe] = t.value; pinta(); }
  else if ('fotoqr' in t.dataset) { if (t.files[0]) leeArchivoEscaner([...t.files]); }
  else if ((t.name === 'fotos' || t.name === 'camara') && 'nuevogasto' in t.form.dataset) { if (t.files.length && !t.form.importe.value) leeEnFormulario([...t.files], t.form); }
  else if ('minif' in t.dataset) ls.set('miNif', limpiaNif(t.value));
  else if ('camp' in t.dataset) { ls.set('mesCampana', t.value); fg.camp = fi.camp = fe.camp = null; }
  else if ('tipo' in t.dataset) { const n = t.form.querySelector('[data-nuevo]'); n.hidden = t.value !== '+'; if (!n.hidden) n.querySelector('input').focus(); }
  else if ('cual' in t.dataset) $('#nuevo').hidden = !!t.value;
});

document.addEventListener('input', e => { if ('busca' in e.target.dataset) { fd.texto = e.target.value; $('#ldoc').innerHTML = listaDocs(); } });

/* ===== Sincronización (nube.js pone Google Drive u OneDrive) ===== */
let ocupado = false, faltaPermiso = false, tSync;
let otros = {}; // listas de una versión más nueva de la app: se conservan tal cual al volver a subir
const paquete = () => ({ ...otros, app: 'mi-olivar', version: 1, ...Object.fromEntries(TABLAS.map(t => [t, [...S[t].values()]])) });
// Por cada apunte gana la versión modificada más tarde.
async function mezcla(p) {
  if (p?.app !== 'mi-olivar') throw new Error('formato'); let n = 0;
  for (const k in p) if (Array.isArray(p[k]) && !TABLAS.includes(k)) otros[k] = p[k];
  for (const t of TABLAS) {
    const nuevos = (Array.isArray(p[t]) ? p[t] : []).filter(r => r && typeof r.id === 'string' && Number.isFinite(r.mod) && !(S[t].get(r.id)?.mod >= r.mod));
    if (!nuevos.length) continue;
    await escribe(t, nuevos); nuevos.forEach(r => S[t].set(r.id, r)); n += nuevos.length;
    if (t === 'fotos') for (const r of nuevos) if (r.borrado) await quitaBlob(r.id);
  }
  return n;
}
async function sincroniza(manual) {
  const m = modoNube(); if (ocupado || !m) return;
  if (!navigator.onLine) { if (manual) aviso('Sin internet. Todo queda guardado aquí.'); return estadoNube(); }
  ocupado = true; estadoNube(); const n0 = nCambios, N = nube(); let cambios = 0;
  try {
    faltaPermiso = !await permiso(manual);
    if (!faltaPermiso) {
      for (const d of await N.datos()) cambios += await mezcla(d);
      for (const f of [...S.fotos.values()]) {
        if (f.borrado) { if (f[m] && !f.quitada) { await N.quita(f[m]); await guarda('fotos', { ...f, quitada: true }, true); } }
        else if (!f[m]) {
          const b = await leeBlob(f.id); if (!b) continue;
          const id = await N.foto(`${f.fecha} ${f.nombre || 'Foto'} ${f.id.slice(-6)}.${extDe(f)}`.replace(/[\\/:*?"<>|#%]/g, '-'), b);
          await guarda('fotos', { ...S.fotos.get(f.id), [m]: id }, true);
        }
      }
      await N.guarda(new Blob([JSON.stringify(paquete())], { type: 'application/json' }));
      ls.set('ultima', Date.now()); if (nCambios === n0) ls.set('pend', null);
      // Deja en el móvil las fotos de los problemas abiertos, para verlas sin cobertura.
      const ab = new Set(vivos('incidencias').filter(i => !i.resuelta).map(i => i.id));
      for (const f of vivos('fotos').filter(f => ab.has(f.de)).slice(-40)) await blobFoto(f.id).catch(() => { });
      if (manual) aviso('Todo guardado en ' + NOMBRE_NUBE[m] + '.');
    }
  } catch (e) {
    console.error(e); if (e.status === 401) faltaPermiso = true;
    if (!ls.get('ultima') && !tokenGuardado()) ls.set('modo', null);
    if (manual) aviso(e.status === 401 ? 'Hay que volver a entrar en la cuenta. Pulsa el botón de arriba.' : e.status === 403 || e.status === 507 ? (/accessNotConfigured|SERVICE_DISABLED/.test(e.motivo) ? 'La API de Google Drive no está activada en Google Cloud.' : /insufficient|SCOPE/i.test(e.motivo) ? 'Falta el permiso de Drive. En Ajustes, desconecta, vuelve a conectar y marca la casilla.' : /quota/i.test(e.motivo) || e.status === 507 ? 'No queda espacio en tu nube.' : 'La nube no lo permite' + (e.motivo ? ` (${e.motivo})` : '') + '.') : !e.status ? 'No se ha podido conectar. Los datos siguen guardados aquí.' : 'No se ha podido sincronizar. Los datos siguen guardados aquí.', 7000);
  }
  ocupado = false; estadoNube(); if (!dlg.open && (cambios || ['ajustes', 'inicio'].includes(ruta()[0])) && !['mapa', 'ir'].includes(ruta()[0])) pinta();
}
function programaSync() { clearTimeout(tSync); tSync = setTimeout(() => { if (ocupado) programaSync(); else if (ls.get('pend')) sincroniza(); }, 4000); }
function marcaPendiente() { nCambios++; ls.set('pend', Date.now()); estadoNube(); programaSync(); }
function estadoNube() {
  const b = $('#nube'), p = ls.get('pend'), m = modoNube();
  b.textContent = ocupado ? 'Sincronizando…' : m ? (faltaPermiso ? (p ? 'Subir cambios' : 'Actualizar') : p ? 'Pendiente' : 'Al día') : nubesActivas().length ? 'Conectar nube' : 'Solo aquí';
  b.classList.toggle('pend', !ocupado && !!m && !!p);
}

/* ===== Arranque ===== */
(async () => {
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  try {
    db = await abrirDB(); db.onversionchange = () => db.close();
    for (const t of TABLAS) (await pide(tabla(t).getAll())).forEach(r => S[t].set(r.id, r));
  } catch (e) { console.error(e); $('#vista').innerHTML = '<div class="vacio">Este navegador no deja guardar datos. Sal del modo privado y vuelve a abrir la app.</div>'; return; }
  await vuelveDeLaNube(); addEventListener('hashchange', () => { if (dlg.open) cierra(); pinta(true); });
  pinta(true); estadoNube(); navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && !enAndroid() && !enPC()) navigator.serviceWorker.register('sw.js').catch(console.error);
  addEventListener('online', () => sincroniza()); document.addEventListener('visibilitychange', () => { if (!document.hidden) { estadoNube(); sincroniza(); } });
  sincroniza();
})();
