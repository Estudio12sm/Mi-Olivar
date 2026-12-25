'use strict';
/* ===== Cuentas: escáner (cámara, pistola o foto), productos, ingresos y estadísticas ===== */
const nf = (n, d = 2) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: d, useGrouping: 'always' }).format(n || 0);
const enComa = v => v == null || v === '' ? '' : String(v).replace('.', ',');
const enEuros = v => v == null || v === '' ? '' : Number(v).toFixed(2).replace('.', ',');
const redondea = (n, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
const subnav = v => `<div class="subnav">${[['gastos', 'Gastos'], ['ingresos', 'Ingresos'], ['estadisticas', 'Estadísticas'], ['productos', 'Productos']].map(([k, t]) => `<a href="#/${k}"${k === v ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</div>`;

/* --- Códigos --- */
// QR de Hacienda: NIF, número, fecha e importe. Se lee también si la pistola usa otro teclado y cambia los signos (= por ¡, & por /…).
function qrFactura(t) {
  const c = (n, p) => t.match(new RegExp(`(?:^|[^a-z])${n}[=¡+](${p})`, 'i'))?.[1];
  const nif = c('nif', '[A-Z0-9]{8,12}'), f = c('fecha', '\\d{2}\\D\\d{2}\\D\\d{4}'), imp = c('importe', '-?\\d+(?:[.,]\\d{1,2})?');
  if (!nif || !f || imp == null) return null;
  let num = t.match(/numserie[=¡+](.*?)[&/]fecha[=¡+]/i)?.[1] || ''; try { num = decodeURIComponent(num); } catch { }
  const [d, m, a] = f.split(/\D/);
  return { nif: nif.toUpperCase(), numFactura: num.slice(0, 80), fecha: `${a}-${m}-${d}`, importe: Number(imp.replace(',', '.')) };
}
const limpiaCodigo = t => { t = t.trim(); return /^\d{12}$/.test(t) ? '0' + t : t; };
const idProducto = c => 'p-' + c;
function procesaCodigo(texto, archivo) {
  texto = String(texto || '').trim(); if (texto.length < 3) return false;
  const q = qrFactura(texto);
  if (q) {
    const ya = q.numFactura && vivos('gastos').find(g => g.nif === q.nif && g.numFactura === q.numFactura);
    if (ya) { fGasto(ya.id); aviso('Esta factura ya estaba apuntada.', 6000); return true; }
    const ant = vivos('gastos').filter(g => g.nif === q.nif).sort((a, b) => cmp(b.fecha, a.fecha))[0];
    fGasto('', { ...q, proveedor: ant?.proveedor || '', categoria: ant?.categoria, finca: ant?.finca || '', concepto: ant?.concepto || '' }, archivo);
    aviso(ant ? 'Factura leída. Revisa y guarda.' : 'Factura leída. Pon el proveedor y el tipo: la próxima vez saldrán solos.', 6000); return true;
  }
  if (/^https?\W/i.test(texto) || texto.length > 60) { aviso('Ese QR no es de una factura con QR de Hacienda.', 5000); return false; }
  const cod = limpiaCodigo(texto), p = uno('productos', idProducto(cod));
  fGasto('', { codigo: cod, concepto: p?.nombre || '', categoria: p?.categoria, proveedor: p?.proveedor || '', precioUd: p?.precio ?? null, unidades: 1, importe: p?.precio ?? null }, archivo);
  aviso(p ? `${p.nombre}: revisa las unidades y el precio.` : 'Producto nuevo: ponle nombre y precio. La próxima vez saldrá solo.', 6000); return true;
}

/* --- Escáner --- */
let flujo = null, turnoCam = 0;
function paraCamara() { turnoCam++; flujo?.getTracks().forEach(t => t.stop()); flujo = null; }
let cargaZX;
// El lector (1 MB) solo se carga la primera vez que se escanea.
const zxing = () => cargaZX ??= (async () => {
  const [bin] = await Promise.all([fetch('lib/zxing.wasm').then(r => { if (!r.ok) throw new Error('lector'); return r.arrayBuffer(); }), new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'lib/zxing.js'; s.onload = ok; s.onerror = () => mal(new Error('lector')); document.head.append(s); })]);
  await ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: bin }, fireImmediately: true }); return ZXingWASM;
})().catch(e => { cargaZX = null; throw e; });
const lienzo = document.createElement('canvas');
async function leeCodigo(fuente, w, h, lado) {
  const Z = await zxing(), k = Math.min(1, lado / Math.max(w, h)), x = lienzo.getContext('2d', { willReadFrequently: true });
  lienzo.width = Math.round(w * k); lienzo.height = Math.round(h * k); x.drawImage(fuente, 0, 0, lienzo.width, lienzo.height);
  const l = await Z.readBarcodes(x.getImageData(0, 0, lienzo.width, lienzo.height), { tryHarder: true, maxNumberOfSymbols: 4, formats: ['QRCode', 'EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'ITF', 'DataMatrix'] });
  const t = l.map(c => c.text).filter(Boolean); return t.find(qrFactura) || t[0] || '';
}
function fEscaner() {
  abre(`<form data-escaner><h2>Escanear</h2><p class="suave">Apunta al QR de la factura o al código de barras del producto.</p>
  <div class="visor"><video muted playsinline></video><p id="msgcam">Abriendo la cámara…</p></div>
  <label>Pistola o código a mano<input name="codigo" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Dispara la pistola o escribe el código"></label>
  ${enAndroid() ? '<label>O una foto de la factura entera, con o sin QR<input type="file" data-fotoqr accept="image/*" capture="environment"></label>' : ''}<label>${enAndroid() ? 'O elegir una foto o un PDF' : 'O una foto o PDF de la factura, con o sin QR'}<input type="file" data-fotoqr accept="image/*,application/pdf" multiple></label><p class="suave">Si tiene varias hojas, elige todas las fotos a la vez.</p>
  <div class="pie"><button type="button" data-act="cerrar">Cancelar</button><button class="pri">Buscar</button></div></form>`,
    async d => { if (!d.codigo.trim()) { aviso('Falta el código.'); return false; } procesaCodigo(d.codigo); return false; });
  if (matchMedia('(hover:hover)').matches) dlg.querySelector('[name=codigo]').focus();
  camara();
}
async function camara() {
  const turno = ++turnoCam, msg = t => { const m = $('#msgcam'); if (m) { m.textContent = t; m.hidden = !t; } };
  if (!navigator.mediaDevices?.getUserMedia) return msg('Aquí no se puede usar la cámara. Usa la pistola, una foto o escribe el código.');
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (turno !== turnoCam) return st.getTracks().forEach(t => t.stop());
    flujo = st; const v = dlg.querySelector('.visor video'); v.srcObject = st; await v.play(); await zxing(); msg('');
    while (turno === turnoCam) {
      const t = v.videoWidth ? await leeCodigo(v, v.videoWidth, v.videoHeight, 1280) : '';
      if (turno !== turnoCam) return;
      if (t) { navigator.vibrate?.(80); paraCamara(); if (!procesaCodigo(t)) setTimeout(() => dlg.querySelector('[data-escaner]') && camara(), 2000); return; }
      await new Promise(r => setTimeout(r, 120));
    }
  } catch (e) {
    if (turno !== turnoCam) return; console.warn(e); paraCamara();
    msg(e?.name === 'NotAllowedError' ? 'No hay permiso para la cámara. Dáselo en los ajustes, o usa la pistola o una foto.' : e?.message === 'lector' ? 'No se ha podido cargar el lector. Conéctate a internet una vez y vuelve a probar.' : 'No se ha podido abrir la cámara. Usa la pistola, una foto o escribe el código.');
  }
}
// La pistola escribe como un teclado muy rápido y acaba en Intro: se reconoce en cualquier pantalla sin tocar nada.
let rafaga = '', ultTecla = 0;
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input,textarea,select') || (dlg.open && !dlg.querySelector('[data-escaner]'))) { rafaga = ''; return; }
  const ya = performance.now(); if (ya - ultTecla > 80) rafaga = ''; ultTecla = ya;
  if (e.key === 'Enter') { if (rafaga.length >= 6) { e.preventDefault(); const t = rafaga; rafaga = ''; procesaCodigo(t); } rafaga = ''; }
  else if (e.key.length === 1) rafaga += e.key;
}, true);

/* --- Productos y precios --- */
// Precio por unidad de un gasto: el del código, o sacado de «500 kg», «60 l»…
function precioDe(g) {
  if (g.precioUd > 0) return [g.precioUd, 'ud'];
  const m = String(g.cantidad || '').trim().match(/^([\d.,]+)\s*(kg|kilos?|l|litros?|sacos?|uds?|unidades|horas?|h|toneladas?|t|m3)\b/i), n = m && numero(m[1]);
  if (!(n > 0) || !(g.importe > 0)) return null;
  const u = m[2].toLowerCase(); return [g.importe / n, u[0] === 'k' ? 'kg' : u[0] === 'l' ? 'l' : u[0] === 's' ? 'saco' : u[0] === 'u' ? 'ud' : u[0] === 'h' ? 'hora' : u === 'm3' ? 'm³' : 't'];
}
function seriesPrecio() {
  const m = new Map();
  for (const g of vivos('gastos').sort((a, b) => cmp(a.fecha, b.fecha) || a.mod - b.mod)) {
    const p = precioDe(g); if (!p || !(g.codigo || g.concepto)) continue;
    const k = g.codigo ? 'c:' + g.codigo : g.concepto.toLowerCase() + '|' + p[1];
    if (!m.has(k)) m.set(k, { unidad: p[1], codigo: g.codigo, puntos: [] });
    const s = m.get(k); s.nombre = (g.codigo && uno('productos', idProducto(g.codigo))?.nombre) || g.concepto; s.puntos.push({ f: g.fecha, p: p[0] });
  }
  return [...m.values()];
}
const cambio = (a, b, malo = 1) => { if (!(b > 0)) return ''; const p = (a - b) / b * 100; return Math.abs(p) < .5 ? '<span class="dif">igual</span>' : `<span class="dif ${p * malo > 0 ? 'peor' : 'mejor'}">${p > 0 ? '▲' : '▼'} ${nf(Math.abs(p), 0)} %</span>`; };
const filaPrecio = s => { const a = s.puntos[0], z = s.puntos.at(-1); return `<li><div class="it"><span class="cre"><b>${esc(s.nombre)}</b><small>${s.puntos.length > 1 ? `De ${eur(a.p)} (${fecha(a.f)}) a ${eur(z.p)} (${fecha(z.f)})` : 'Una compra: ' + fecha(z.f)}</small></span><span class="num">${eur(z.p)}/${esc(s.unidad)}<br>${s.puntos.length > 1 ? cambio(z.p, a.p) : ''}</span></div></li>`; };
V.productos = () => {
  const l = vivos('productos').sort((a, b) => cmp(a.nombre, b.nombre)), s = seriesPrecio().filter(x => !x.codigo).sort((a, b) => cmp(a.nombre, b.nombre));
  return `${subnav('productos')}<div class="fila"><button class="pri" data-act="escanear">Escanear producto</button></div>
  <p class="suave">Se guardan solos la primera vez que escaneas su código. Toca uno para cambiarlo.</p>
  ${l.length ? `<ul class="lista">${l.map(p => { const n = vivos('gastos').filter(g => g.codigo === p.codigo).length; return `<li><button class="it" data-act="producto" data-id="${esc(p.id)}">${iconoTipo('gasto', p.categoria)}<span class="cre"><b>${esc(p.nombre)}</b><small>${esc(p.categoria)} · ${n} ${n === 1 ? 'compra' : 'compras'} · ${esc(p.codigo)}</small></span><span class="num">${p.precio == null ? '' : eur(p.precio)}</span></button></li>`; }).join('')}</ul>` : '<div class="vacio">Todavía no hay productos con código.</div>'}
  ${s.length ? `<h2>Precios sin código</h2><p class="suave">Sacados de los gastos con cantidad, como «500 kg».</p><ul class="lista">${s.map(filaPrecio).join('')}</ul>` : ''}`;
};
function fProducto(id) {
  const p = uno('productos', id); if (!p) return; const s = seriesPrecio().find(x => x.codigo === p.codigo);
  abre(`<form><h2>Editar producto</h2><p class="suave">Código ${esc(p.codigo)}</p><label>Nombre<input name="nombre" required maxlength="80" value="${esc(p.nombre)}"></label>${campoTipo('gasto', 'categoria', 'Tipo', p.categoria)}
  <div class="dos"><label>Precio unidad (€)<input name="precio" inputmode="decimal" value="${enComa(p.precio)}"></label><label>Proveedor<input name="proveedor" value="${esc(p.proveedor)}"></label></div>
  ${s ? `<h2 style="margin-top:20px">Precios pagados</h2><ul class="lista">${[...s.puntos].reverse().slice(0, 12).map(x => `<li><div class="it"><span class="cre">${fecha(x.f)}</span><span class="num">${eur(x.p)}</span></div></li>`).join('')}</ul>` : ''}${pie(p.id, 'borraproducto')}</form>`,
    async d => {
      const n = numero(d.precio); if (n != null && !(n >= 0)) { aviso('Revisa el precio.'); return false; }
      const cat = await tipoElegido('gasto', d.categoria, d.tipoNuevo); if (!cat) return false;
      await guarda('productos', { ...p, nombre: d.nombre.trim(), categoria: cat, precio: n, proveedor: d.proveedor.trim() });
    });
}

/* --- Ingresos --- */
let fi = { camp: null, finca: '' };
const campanas = () => [...new Set([campana(hoy()), ...vivos('gastos').map(g => campana(g.fecha)), ...vivos('ingresos').map(g => campana(g.fecha))])].sort((a, b) => cmp(b, a));
const filtra = (t, camp, finca) => vivos(t).filter(g => (!camp || campana(g.fecha) === camp) && (!finca || g.finca === finca));
const suma = (l, c = 'importe') => l.reduce((s, x) => s + (Number(x[c]) || 0), 0);
const selCamp = (attr, v, todas = true) => `<select ${attr}="camp" aria-label="Campaña">${opciones([...campanas().map(c => [c, 'Campaña ' + c]), ...(todas ? [['', 'Todas las campañas']] : [])], v)}</select>`;
const ingresosFiltrados = () => filtra('ingresos', fi.camp, fi.finca).sort((a, b) => cmp(b.fecha, a.fecha) || b.mod - a.mod);
V.ingresos = () => {
  fi.camp ??= campana(hoy()); const l = ingresosFiltrados(), kg = suma(l, 'kilos');
  return `${subnav('ingresos')}<div class="fila"><button class="pri" data-act="ingreso">Apuntar ingreso</button><button data-act="csvi"${l.length ? '' : ' disabled'}>Pasar a Excel</button><a class="btn" href="#/tipos/ingreso">Editar tipos</a></div>
  <div class="fila">${selCamp('data-fi', fi.camp)}<select data-fi="finca" aria-label="Finca">${opFincas(fi.finca, 'Todas las fincas')}</select></div>
  <p class="total">${eur(suma(l))}</p>${kg ? `<p class="suave">${nf(kg, 0)} kg vendidos, a ${eur(suma(l.filter(x => x.kilos)) / kg)} de media</p>` : ''}
  ${l.length ? `<ul class="lista">${l.map(g => `<li><button class="it" data-act="ingreso" data-id="${esc(g.id)}">${iconoTipo('ingreso', g.tipo)}<span class="cre"><b>${esc(g.tipo)}</b><small>${[fecha(g.fecha), g.finca ? nomFinca(g.finca) : 'Común', g.kilos && nf(g.kilos, 0) + ' kg', g.comprador, g.rendimiento && nf(g.rendimiento, 1) + ' % de rendimiento'].filter(Boolean).map(esc).join(' · ')}</small></span><span class="num">${eur(g.importe)}</span></button></li>`).join('')}</ul>` : '<div class="vacio">No hay ingresos en esta selección. Apunta las ventas de aceituna o las ayudas para ver si la campaña da dinero.</div>'}`;
};
function fIngreso(id) {
  const g = uno('ingresos', id) || { fecha: hoy(), finca: fi.finca };
  abre(`<form><h2>${g.id ? 'Editar ingreso' : 'Apuntar ingreso'}</h2>${g.id ? `<div class="fila">${botonesArchivo(g.id)}</div>` : ''}${campoTipo('ingreso', 'tipo', 'Tipo', g.tipo)}
  <div class="dos"><label>Kilos<input name="kilos" inputmode="decimal" data-por="precioKg" value="${enComa(g.kilos)}"></label><label>Precio por kilo (€)<input name="precioKg" inputmode="decimal" data-por="kilos" value="${enComa(g.precioKg)}"></label>
  <label>Importe (€)<input name="importe" inputmode="decimal" required placeholder="0,00" value="${enEuros(g.importe)}"></label><label>Fecha<input type="date" name="fecha" required value="${esc(g.fecha)}"></label>
  <label>Rendimiento (%)<input name="rendimiento" inputmode="decimal" value="${enComa(g.rendimiento)}"></label><label>Comprador<input name="comprador" placeholder="Cooperativa…" value="${esc(g.comprador)}"></label></div>
  <label>Finca<select name="finca">${opFincas(g.finca, 'Común (todas las fincas)')}</select></label><label>Notas<textarea name="notas">${esc(g.notas)}</textarea></label>
  ${campoFotos('Vale o liquidación (foto o PDF)', true)}${pie(g.id, 'borraingreso')}</form>`,
    async (d, form) => {
      const [n, k, p, r] = [d.importe, d.kilos, d.precioKg, d.rendimiento].map(numero);
      if (n == null || !Number.isFinite(n)) { aviso('Revisa el importe.'); return false; }
      if ([k, p, r].some(x => x != null && !(x >= 0))) { aviso('Revisa los kilos, el precio y el rendimiento.'); return false; }
      const tipo = await tipoElegido('ingreso', d.tipo, d.tipoNuevo); if (!tipo) return false;
      const x = await guarda('ingresos', { ...g, tipo, importe: redondea(n), kilos: k, precioKg: p, rendimiento: r, fecha: d.fecha, finca: d.finca, comprador: d.comprador.trim(), notas: d.notas.trim() });
      await guardaFotos(form, x.id, 'Ingreso ' + d.fecha + ' ' + tipo);
    });
}
// Kilos × precio o unidades × precio: rellena el importe.
document.addEventListener('input', e => {
  const o = e.target.dataset.por; if (!o) return; const f = e.target.form, a = numero(e.target.value), b = numero(f[o].value);
  if (a != null && b != null && Number.isFinite(a * b)) f.importe.value = redondea(a * b).toFixed(2).replace('.', ',');
});

/* --- Estadísticas --- */
const claveDe = { categoria: x => x.categoria, finca: x => x.finca ? nomFinca(x.finca) : 'Común', proveedor: x => x.proveedor || 'Sin proveedor' };
const deFactura = raiz => vivos('gastos').filter(x => (x.grupo || x.id) === raiz).sort((a, b) => (b.id === raiz) - (a.id === raiz));
const botonesArchivo = id => { const f = fotosDe(id); return f.map((x, i) => `<button type="button" class="pri" data-act="verfoto" data-id="${esc(x.id)}">Ver ${extDe(x) === 'jpg' ? 'foto' : extDe(x).toUpperCase()}${f.length > 1 ? ' ' + (i + 1) : ''}</button>`).join(''); };
const facturaHtml = l => { const a = l[0], raiz = a.grupo || a.id; return `<div class="factura"><b>${fecha(a.fecha)}${a.numFactura ? ' · ' + esc(a.numFactura) : ''}</b><span class="suave">${l.length === 1 ? '1 concepto' : l.length + ' conceptos'}, ${eur(suma(l))}</span><div class="fila">${botonesArchivo(raiz) || '<span class="suave">Sin foto ni PDF</span>'}<button type="button" data-act="factura" data-id="${esc(raiz)}">Editar factura</button></div></div>`; };
/* Toda la factura en una pantalla: datos comunes y cada concepto con su tipo, su importe y su finca. */
function fFactura(raiz) {
  const l = deFactura(raiz); if (!l.length) return; const a = l[0], una = l.every(x => (x.finca || '') === (a.finca || ''));
  const linea = (x = {}) => `<fieldset class="linea" data-id="${esc(x.id || '')}"><label>Concepto<input data-n="concepto" maxlength="80" value="${esc(x.concepto)}"></label>
  <div class="dos"><label>Tipo<select data-n="categoria">${opciones([...new Set([x.categoria, ...nombresTipo('gasto')].filter(Boolean))], x.categoria)}</select></label><label>Importe (€)<input data-n="importe" inputmode="decimal" required value="${enEuros(x.importe)}"></label>
  <label>Finca<select data-n="finca">${opFincas(x.finca || '', 'Común')}</select></label><label>Cantidad<input data-n="cantidad" value="${esc(x.cantidad)}"></label></div><button type="button" class="quita" data-act="quitalinea">Quitar concepto</button></fieldset>`;
  abre(`<form data-factura><h2>Editar factura</h2><div class="fila">${botonesArchivo(raiz)}</div>
  <label>Proveedor<input name="proveedor" maxlength="80" value="${esc(a.proveedor)}"></label><div class="dos"><label>NIF<input name="nif" autocomplete="off" value="${esc(l.find(x => x.nif)?.nif)}"></label><label>Nº de factura<input name="numFactura" value="${esc(a.numFactura)}"></label></div>
  <div class="dos"><label>Fecha<input type="date" name="fecha" required value="${esc(a.fecha)}"></label><label>Finca de la factura<select data-todas>${una ? '' : '<option value="*" selected>Varias</option>'}${opFincas(una ? a.finca || '' : '*', 'Común (todas las fincas)')}</select></label></div>
  <p class="suave">Al elegirla aquí se pone en todos los conceptos. Si alguno es de otra finca, cámbialo en el suyo.</p>
  <div data-lineas>${l.map(linea).join('')}</div><button type="button" style="width:100%" data-act="otralinea">Añadir concepto</button><p class="total" data-suma></p>
  ${campoFotos(fotosDe(raiz).length ? 'Añadir otra foto o PDF' : 'Factura (foto o PDF)', true)}${pie(raiz, 'borrafactura')}</form>`,
    async (d, form) => {
      const f = [...form.querySelectorAll('fieldset')].map(e => ({ id: e.dataset.id, ...Object.fromEntries([...e.querySelectorAll('[data-n]')].map(c => [c.dataset.n, c.value.trim()])) }));
      if (f.some(x => !Number.isFinite(numero(x.importe) ?? NaN))) { aviso('Revisa los importes.'); return false; }
      const queda = l.filter(g => f.some(x => x.id === g.id)), jefe = queda.some(g => g.id === raiz) ? raiz : queda[0]?.id || nid();
      if (jefe !== raiz) for (const x of fotosDe(raiz)) await guarda('fotos', { ...x, de: jefe });
      let nuevoJefe = !queda.length; const comun = { proveedor: d.proveedor.trim(), nif: limpiaNif(d.nif), numFactura: d.numFactura.trim(), fecha: d.fecha };
      for (const x of f) {
        const g = l.find(y => y.id === x.id) || {}, n = redondea(numero(x.importe)), id = g.id || (nuevoJefe ? jefe : nid()); if (id === jefe) nuevoJefe = false;
        await guarda('gastos', { ...g, ...comun, id, importe: n, concepto: x.concepto, categoria: x.categoria, finca: x.finca, cantidad: x.cantidad, grupo: id === jefe ? '' : jefe, ...(g.unidades > 0 && n !== g.importe ? { precioUd: redondea(n / g.unidades, 4) } : {}) });
      }
      for (const g of l) if (!queda.includes(g)) await borra('gastos', g.id);
      await guardaFotos(form, jefe, 'Factura ' + d.fecha + ' ' + (comun.proveedor || comun.numFactura));
      setTimeout(() => aviso('Factura guardada.'), 50);
    });
  const form = dlg.querySelector('form'), caja = form.querySelector('[data-lineas]'), todas = form.querySelector('[data-todas]');
  const cuenta = () => { form.querySelector('[data-suma]').textContent = 'Total ' + eur([...form.querySelectorAll('[data-n=importe]')].reduce((s, c) => s + (numero(c.value) || 0), 0)); };
  form.addEventListener('input', cuenta); cuenta();
  form.addEventListener('change', e => {
    if (e.target === todas) { if (todas.value !== '*') form.querySelectorAll('[data-n=finca]').forEach(s => { s.value = todas.value; }); }
    else if (e.target.dataset.n === 'finca') { const v = new Set([...form.querySelectorAll('[data-n=finca]')].map(s => s.value)); if (v.size === 1) todas.value = [...v][0]; else { if (!todas.querySelector('[value="*"]')) todas.prepend(new Option('Varias', '*')); todas.value = '*'; } }
  });
  form.quita = f => { if (caja.children.length === 1) return aviso('Tiene que quedar uno. Para quitarla entera, pulsa «Borrar».', 5000); f.remove(); cuenta(); };
  form.otra = () => { caja.insertAdjacentHTML('beforeend', linea({ finca: todas.value === '*' ? '' : todas.value })); caja.lastElementChild.scrollIntoView({ block: 'center' }); cuenta(); };
}
// Los gastos que hay detrás de una línea. Si es un proveedor, su nombre y su NIF se corrigen aquí para todos a la vez.
function fDetalle(c, k) {
  const l = filtra('gastos', fe.camp, fe.finca).filter(x => claveDe[c](x) === k).sort((a, b) => cmp(b.fecha, a.fecha) || b.importe - a.importe), prov = c === 'proveedor' && l[0]?.proveedor, todos = prov ? vivos('gastos').filter(x => x.proveedor === prov) : [], nif = todos.find(x => x.nif)?.nif || '';
  const filas = l => `<ul class="lista">${l.map(x => `<li><button type="button" class="it" data-act="gasto" data-id="${esc(x.id)}"><span class="cre"><b>${esc(x.concepto || x.categoria)}</b><small>${[fecha(x.fecha), c !== 'categoria' && x.categoria, c !== 'finca' && claveDe.finca(x), c !== 'proveedor' && x.proveedor].filter(Boolean).map(esc).join(' · ')}</small></span><span class="num">${eur(x.importe)}</span></button></li>`).join('')}</ul>`;
  abre(`<form><h2>${prov ? 'Editar proveedor' : esc(k)}</h2>${prov ? `<label>Nombre<input name="nombre" required maxlength="80" value="${esc(prov)}"></label><label>NIF<input name="nif" autocomplete="off" value="${esc(nif)}"></label><p class="suave">${todos.length === 1 ? 'Se cambia en su gasto.' : `Se cambia en sus ${todos.length} gastos, también en los de otras campañas.`}</p>` : ''}
  <h2 style="margin-top:20px">${l.length} ${l.length === 1 ? 'gasto' : 'gastos'}, ${eur(suma(l))}</h2>${prov ? [...new Set(l.map(x => x.grupo || x.id))].map(r => { const p = l.filter(x => (x.grupo || x.id) === r); return facturaHtml(p) + filas(p); }).join('') : filas(l)}
  <div class="pie"><button type="button" data-act="cerrar">${prov ? 'Cancelar' : 'Cerrar'}</button>${prov ? '<button class="pri">Guardar</button>' : ''}</div></form>`,
    async d => {
      if (!prov) return; const n = d.nombre.trim(), nf2 = limpiaNif(d.nif); if (!n) { aviso('Falta el nombre.'); return false; }
      if (n !== prov && vivos('gastos').some(x => x.proveedor === n) && !confirm(`Ya hay un proveedor «${n}». ¿Juntar los dos?`)) return false;
      for (const x of todos) await guarda('gastos', { ...x, proveedor: n, ...(nf2 !== nif ? { nif: nf2 } : {}) });
      for (const p of vivos('productos').filter(x => x.proveedor === prov)) await guarda('productos', { ...p, proveedor: n });
      setTimeout(() => aviso('Proveedor cambiado.'), 50);
    });
}
let fe = { camp: null, finca: '' };
const COL = { gasto: '#b85a2b', ingreso: '#2f78b5', antes: '#b9bca9' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const tope = m => { if (!(m > 0)) return 1; const e = 10 ** Math.floor(Math.log10(m)); return [1, 1.5, 2, 3, 4, 5, 7.5, 10].find(k => k * e >= m) * e; };
// Barras en grupos. Al tocar una se lee su dato debajo; la tabla completa va plegada.
function barras(titulo, datos, series, marcado) {
  const T = tope(Math.max(0, ...datos.flatMap(d => d.v))), txt = d => `${d.largo || d.et}: ${series.map((s, i) => `${s[0].toLowerCase()} ${eur(d.v[i])}`).join(', ')}`, sel = datos[marcado ?? datos.length - 1];
  return `<figure class="graf"><figcaption><b>${titulo}</b><span class="ley">${series.map(s => `<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('')}</span></figcaption>
  <div class="caja"><span class="eje">${nf(T, 0)} €</span><span class="eje medio">${nf(T / 2, 0)} €</span>${datos.map(d => `<button type="button" class="gr${d === sel ? ' on' : ''}" data-act="barra" data-t="${esc(txt(d))}" title="${esc(txt(d))}" aria-label="${esc(txt(d))}"><span class="cols">${d.v.map((v, i) => `<i style="height:${Math.max(0, v) / T * 100}%;background:${series[i][1]}"></i>`).join('')}</span><small>${esc(d.et)}</small></button>`).join('')}</div>
  <p class="dato">${esc(txt(sel))}</p><details><summary>Ver en tabla</summary><table><tr><th></th>${series.map(s => `<th>${s[0]}</th>`).join('')}</tr>${datos.map(d => `<tr><td>${esc(d.largo || d.et)}</td>${d.v.map(v => `<td>${eur(v)}</td>`).join('')}</tr>`).join('')}</table></details></figure>`;
}
const campAntes = c => { const a = parseInt(c, 10) - 1; return inicioCampana() === 1 ? String(a) : `${a}/${String(a + 1).slice(2)}`; };
V.estadisticas = () => {
  const act = campana(hoy()); fe.camp ??= act; const c = fe.camp, ant = campAntes(c), enCurso = c === act;
  // Con la campaña a medias se compara con la anterior hasta el mismo día.
  const h = hoy(), corte = enCurso ? `${+h.slice(0, 4) - 1}${h.slice(4)}` : '9999';
  const g = filtra('gastos', c, fe.finca), i = filtra('ingresos', c, fe.finca), g0t = filtra('gastos', ant, fe.finca), g0 = g0t.filter(x => x.fecha <= corte), i0 = filtra('ingresos', ant, fe.finca).filter(x => x.fecha <= corte);
  const G = suma(g), I = suma(i), G0 = suma(g0), I0 = suma(i0), kg = suma(i, 'kilos');
  const ha = suma(fe.finca ? [uno('fincas', fe.finca) || {}] : vivos('fincas'), 'hectareas');
  const cab = `${subnav('estadisticas')}<div class="fila">${selCamp('data-fe', c, false)}<select data-fe="finca" aria-label="Finca">${opFincas(fe.finca, 'Todas las fincas')}</select></div>`;
  if (!vivos('gastos').length && !vivos('ingresos').length) return cab + '<div class="vacio">Aquí saldrán las gráficas cuando apuntes los primeros gastos e ingresos.</div>';
  const tarj = (t, v, d) => `<div class="tarj"><small>${t}</small><b>${v}</b>${d ? `<small>${d}</small>` : ''}</div>`, dif = (a, b, m) => b > 0 ? cambio(a, b, m) + ` frente a ${ant}` : '';
  const cs = campanas().reverse().slice(-6), ini = inicioCampana();
  const porMes = l => { const m = Array(12).fill(0); l.forEach(x => { m[(+x.fecha.slice(5, 7) - ini + 12) % 12] += x.importe; }); return m; };
  const m1 = porMes(g), m0 = porMes(g0t), nMes = k => (ini - 1 + k) % 12, agrupa = (l, f) => { const m = new Map(); l.forEach(x => { const k = f(x); m.set(k, (m.get(k) || 0) + x.importe); }); return m; };
  const lista = (c, f, extra, max = 99) => { const a = agrupa(g, f), b = agrupa(g0, f); let l = [...a].sort((x, y) => y[1] - x[1]); const ul = l => `<ul class="lista">${l.map(([k, v]) => `<li><button class="it" data-act="detalle" data-c="${c}" data-k="${esc(k)}"><span class="cre">${esc(k)}${extra ? extra(k, v) : ''}<div class="barra"><i style="width:${G > 0 ? Math.max(0, Math.round(v / G * 100)) : 0}%"></i></div></span><span class="num">${eur(v)}<br>${cambio(v, b.get(k))}</span></button></li>`).join('')}</ul>`; return ul(l.slice(0, max)) + (l.length > max ? `<details class="mas"><summary>Ver ${l.length - max} más</summary>${ul(l.slice(max))}</details>` : ''); };
  const pr = seriesPrecio().filter(s => s.puntos.length > 1).sort((a, b) => b.puntos.at(-1).p / b.puntos[0].p - a.puntos.at(-1).p / a.puntos[0].p).slice(0, 8);
  const haDe = k => vivos('fincas').find(f => f.nombre === k)?.hectareas;
  return `${cab}<div class="tarjs">${tarj('Resultado', `<span class="${I - G < 0 ? 'neg' : ''}">${eur(I - G)}</span>`, I - G < 0 ? 'Has gastado más de lo ingresado' : 'Ingresos menos gastos')}${tarj('Gastado', eur(G), dif(G, G0, 1))}${tarj('Ingresado', eur(I), dif(I, I0, -1))}${ha ? tarj('Gasto por hectárea', eur(G / ha), `${nf(ha)} ha`) : ''}${kg ? tarj('Gasto por kilo', eur(G / kg), `${nf(kg, 0)} kg vendidos`) : ''}</div>
  ${enCurso && (G0 || I0) ? `<p class="suave">La campaña está en curso: se compara con ${ant} hasta el mismo día.</p>` : ''}
  ${g.length ? `<h2>Por proveedor</h2><p class="suave">Toca uno para corregirlo o ver sus gastos.</p>${lista('proveedor', claveDe.proveedor, null, 5)}` : ''}
  ${barras('Por campaña', cs.map(k => ({ et: k.slice(2), largo: 'Campaña ' + k, v: [suma(filtra('gastos', k, fe.finca)), suma(filtra('ingresos', k, fe.finca))] })), [['Gastos', COL.gasto], ['Ingresos', COL.ingreso]], Math.max(0, cs.indexOf(c)))}
  ${barras('Gasto por mes', m1.map((v, k) => ({ et: MESES[nMes(k)], v: [m0[k], v] })), [[ant, COL.antes], [c, COL.gasto]], enCurso ? (+h.slice(5, 7) - ini + 12) % 12 : 0)}
  ${g.length ? `<h2>En qué se va el dinero</h2><p class="suave">Toca una línea para ver sus gastos y corregirlos.</p>${lista('categoria', claveDe.categoria)}${fe.finca ? '' : `<h2>Por finca</h2>${lista('finca', claveDe.finca, (k, v) => haDe(k) ? `<small>${eur(v / haDe(k))} por hectárea</small>` : '')}`}` : ''}
  ${pr.length ? `<h2>Cómo cambian los precios</h2><ul class="lista">${pr.map(filaPrecio).join('')}</ul>` : ''}`;
};
