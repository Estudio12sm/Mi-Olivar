'use strict';
/* ===== Lectura de facturas en el propio aparato: foto (Tesseract) o PDF (pdf.js). Nada sale del móvil. ===== */
const urlLib = f => new URL('lib/ocr/' + f, document.baseURI).href;
const cargaScript = src => new Promise((ok, mal) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => mal(new Error('lector')); document.head.append(s); });

/* --- Del papel al texto, fila a fila --- */
// Cada palabra trae su sitio {t, x, x2, y, h}. Se juntan por filas para que «TOTAL» y su importe queden en la misma línea aunque estén lejos.
function filasDe(pal) {
  const f = [];
  for (const p of pal.filter(p => p.t.trim()).sort((a, b) => a.y - b.y)) {
    const r = f.findLast(r => Math.abs(r.y - p.y) < Math.min(r.h, p.h) * .66);
    if (r) { r.p.push(p); r.y += (p.y - r.y) / r.p.length; } else f.push({ y: p.y, h: p.h, p: [p] });
  }
  return f.sort((a, b) => a.y - b.y).map(r => { r.p.sort((a, b) => a.x - b.x); return r.p.reduce((s, p, i) => { const a = r.p[i - 1], hueco = a ? p.x - a.x2 : 0, h = a ? Math.max(a.h, p.h) : 0; return s + (!a ? '' : hueco > h * 1.4 ? '   ' : hueco < h * .08 ? '' : ' ') + p.t.trim(); }, ''); });
}
let motor, avance = null;
const tesseract = () => motor ??= (async () => {
  if (!window.Tesseract) await cargaScript(urlLib('tesseract.min.js'));
  const w = await new Promise((ok, mal) => Tesseract.createWorker('spa', 1, { workerPath: urlLib('worker.min.js'), corePath: urlLib('core.js'), langPath: urlLib('').replace(/\/$/, ''), gzip: false, workerBlobURL: false, cacheMethod: 'none', logger: m => m.status === 'recognizing text' && avance?.(m.progress), errorHandler: mal }).then(ok, mal));
  await w.setParameters({ tessedit_pageseg_mode: '11', thresholding_method: '2', user_defined_dpi: '250' }); return w;
})().catch(e => { motor = null; console.error(e); throw new Error('lector'); });
function giraYEscala(im, w, h, grados) {
  const lado = Math.max(w, h), k = Math.min(3, (lado < 1500 ? 2000 : Math.min(lado, 2600)) / lado), c = document.createElement('canvas'), W = Math.round(w * k), H = Math.round(h * k);
  c.width = grados % 180 ? H : W; c.height = grados % 180 ? W : H;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.translate(c.width / 2, c.height / 2); x.rotate(grados * Math.PI / 180); x.drawImage(im, -W / 2, -H / 2, W, H); return c;
}
async function textoDeImagen(im, w, h) {
  const m = await tesseract(); let mejor = { filas: [], conf: -1 };
  for (const g of [0, 90, 270, 180]) {
    const { data } = await m.recognize(giraYEscala(im, w, h, g), {}, { blocks: true, text: false });
    let ps = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words))).filter(p => p.confidence > 20);
    // Foto torcida: se prueban inclinaciones y gana la que mejor alinea las palabras en filas.
    const q = ps.map(p => { const b = p.bbox; return { t: p.text, x: b.x0, x2: b.x1, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, a: b.y1 - b.y0 }; }), med = q.map(p => p.a).sort((a, b) => a - b)[q.length >> 1] || 20;
    let m0 = 0, top = -1;
    for (let k = -50; k <= 50; k++) { const inc = k * .002, H = new Map(); for (const p of q) { const y = (p.cy - p.cx * inc) / (med * .35), a = Math.floor(y), f = y - a; H.set(a, (H.get(a) || 0) + 1 - f); H.set(a + 1, (H.get(a + 1) || 0) + f); } let v = -Math.abs(k) * .01; H.forEach(n => v += n * n); if (v > top) { top = v; m0 = inc; } }
    const filas = filasDe(q.map(p => ({ t: p.t, x: p.x, x2: p.x2, y: p.cy - p.cx * m0, h: Math.min(Math.max(8, p.a - Math.abs(m0) * (p.x2 - p.x)), med * 2) })));
    const conf = ps.length < 4 ? 0 : ps.reduce((s, p) => s + p.confidence, 0) / ps.length;
    if (conf > mejor.conf) mejor = { filas, conf };
    if (conf > 65 || datosFactura(filas).importe != null) break;
  }
  return mejor.filas;
}
let pdfjs;
async function abrePdf(f) {
  try { pdfjs ??= await import(urlLib('pdf.js')); } catch { pdfjs = null; throw new Error('lector'); }
  pdfjs.GlobalWorkerOptions.workerSrc = urlLib('pdf.worker.js');
  return pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
}
async function textoDePdf(doc) {
  let l = [];
  for (let n = 1; n <= Math.min(doc.numPages, 6); n++) {
    const c = await (await doc.getPage(n)).getTextContent();
    l = l.concat(filasDe(c.items.filter(i => i.str?.trim()).map(i => { const h = Math.hypot(i.transform[2], i.transform[3]) || 10; return { t: i.str, x: i.transform[4], x2: i.transform[4] + i.width, y: -i.transform[5], h }; })));
  }
  return l;
}
async function pintaPdf(doc, n = 1) {
  const p = await doc.getPage(n), v1 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: 2200 / Math.max(v1.width, v1.height) }), c = document.createElement('canvas');
  c.width = v.width; c.height = v.height; await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; return c;
}

/* --- Del texto a los datos --- */
function nifValido(n) {
  if (/^[\dXYZ]\d{7}[A-Z]$/.test(n)) return 'TRWAGMYFPDXBNJZSQVHLCKE'[+n.slice(0, 8).replace(/^[XYZ]/, c => 'XYZ'.indexOf(c)) % 23] === n[8];
  if (!/^[A-HJNP-SUVW]\d{7}[\dA-J]$/.test(n)) return false;
  const s = [...n.slice(1, 8)].reduce((s, d, i) => { d = +d; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } return s + d; }, 0), c = (10 - s % 10) % 10;
  return n[8] === String(c) || n[8] === 'JABCDEFGHI'[c];
}
const nifsDe = t => [...new Set([...t.toUpperCase().matchAll(/(?<![A-Z0-9])(?:ES[- ]?)?([A-HJNP-SUVW][-. ]?\d{2}[. ]?\d{3}[. ]?\d{2}[-. ]?[\dA-J]|\d{2}\.?\d{3}\.?\d{3}[-. ]?[A-Z]|[XYZ][-. ]?\d{7}[-. ]?[A-Z])(?![A-Z0-9])/g)].map(m => m[1].replace(/[-. ]/g, '')).filter(nifValido))];
const limpiaNif = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const importesDe = l => [...l.matchAll(/(?<![\d.,/-])-?(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+ ?[.,] ?\d{2})(?![\d/-]|[.,]\d|\s*%)/g)].map(m => { const s = m[0].replace(/ /g, ''), i = s.length - 3; return Number(s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1)); });
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function fechasDe(l) {
  const r = [], pon = (d, m, a, i) => { d = +d; m = +m; a = +a < 100 ? 2000 + +a : +a; const x = new Date(Date.UTC(a, m - 1, d)); if (a >= 2000 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d) { const iso = x.toISOString().slice(0, 10); if (iso <= hoy()) r.push([iso, i]); } };
  for (const m of l.matchAll(/(?<!\d)(\d{1,2}) ?([/.-]) ?(\d{1,2}) ?\2 ?(20\d{2}|\d{2})(?!\d)/g)) pon(m[1], m[3], m[4], m.index);
  for (const m of l.matchAll(/(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g)) pon(m[3], m[2], m[1], m.index);
  for (const m of l.matchAll(/(?<!\d)(\d{1,2})(?: de |[ -])(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?(?: de | del |[ -])(20\d{2})/gi)) pon(m[1], MES3.indexOf(m[2].toLowerCase().replace('set', 'sep')) + 1, m[3], m.index);
  return r;
}
// «q» son los datos del QR de Hacienda, si lo hay: mandan sobre lo leído.
function datosFactura(filas, q) {
  const L = filas.map(l => l.replace(/[|_]/g, ' ')), todo = L.join('\n'), r = {};
  // Importe: el que esté junto a «total», o el que cuadre con base + IVA.
  const imp = L.map(importesDe), todos = [...new Set(imp.flat().map(Math.abs))].filter(n => n > 0).slice(0, 150), hay = n => todos.some(x => Math.abs(x - n) < .021);
  const pares = todos.flatMap(a => [.21, .1, .04, .05, .12, .105].filter(k => a * k >= .05 && hay(redondea(a * k))).map(k => [k, a * (1 + k)])).slice(0, 60), ret = /retenci|i\.?r\.?p\.?f/i.test(todo) ? todos : [];
  const sumas = pares.map(p => p[1]); pares.forEach(([k, a], x) => pares.slice(x + 1).forEach(([k2, b], y) => { if (k2 !== k) { sumas.push(a + b); pares.slice(x + y + 2).forEach(([k3, c]) => k3 !== k && k3 !== k2 && sumas.push(a + b + c)); } }));
  const cuadra = todos.filter(c => sumas.some(s => Math.abs(s - c) < .031 || ret.some(x => x < s * .2 && Math.abs(s - x - c) < .031))).sort((a, b) => b - a);
  const rot = l => l.toLowerCase().replace(/\(?i\.?v\.?a\.? inclu\w*\)?/g, ''), malo = /sub ?-?total|total (?:base|iva|i\.v\.a|dto|desc|bruto|neto|l[ií]nea|kg|kilos|uds|unid|art)/;
  const junto = re => { const c = []; L.forEach((l, i) => { const t = rot(l); if (!re.test(t) || malo.test(t) && !/total (?:factura|a pagar)/.test(t)) return; const cs = (imp[i].length ? [imp[i]] : [imp[i + 1], imp[i - 1], imp[i + 2]]).filter(n => n?.length).map(n => n.at(-1)).filter(n => n > 0); if (cs.length) c.push(cs.find(n => cuadra.includes(n)) ?? cs[0]); }); return c; };
  const fuerte = junto(/total\s*(?:de la )?(?:factura|fra|a pagar|ticket|documento|general|eur|€)|importe total|total importe|l[ií]quido a|a pagar/), debil = junto(/\btotal\b/);
  const imp1 = fuerte.find(n => cuadra.includes(n)) ?? fuerte.at(-1) ?? debil.find(n => cuadra.includes(n)) ?? cuadra[0] ?? debil.at(-1);
  if (imp1 != null) { r.importe = imp1; r.seguro = cuadra.includes(imp1); }
  // Fecha: la que lleva «fecha» delante; nunca la de vencimiento.
  const fs = []; L.forEach((l, i) => fechasDe(l).forEach(([f, p]) => { const a = l.slice(Math.max(0, p - 28), p).toLowerCase(), v = /venc|entrega|pedido|albar|caduc|valid|nacim|cargo/; fs.push([f, v.test(a) ? -5 : /fecha|emisi/.test(a) ? 3 : /fecha/i.test(l) || /fecha/i.test(L[i - 1] || '') ? 2 : 0]); }));
  if (fs.length) r.fecha = fs.reduce((a, b) => b[1] > a[1] ? b : a)[0];
  // Número de factura.
  const val = x => { x = (x || '').replace(/[.,;:/-]+$/, ''); return /\d/.test(x) && x.length <= 25 && !fechasDe(x).length && !/^\d+[.,]\d{2}$/.test(x) && !nifsDe(x).length ? x : ''; };
  const V = '([A-Z0-9][A-Z0-9/._-]*(?: ?[/-] ?[A-Z0-9]+)*)', nº = '(?:n\\s?[ºo°?*"”“’\'.]{1,3}|n\\.?[2ºe]{1,2}(?=\\s*:)|n[uú]m(?:ero)?\\.?|#)';
  for (const re of [new RegExp(`${nº}\\s*(?:de\\s*)?(?:la\\s*)?(?:factura|fra|ticket)\\.?\\s*[:.]?\\s*${V}`, 'i'), new RegExp(`(?:factura|fra|ticket)\\.?(?:\\s+(?:simplificada|ordinaria|rectificativa))?\\s*${nº}\\s*[:.]?\\s*${V}`, 'i'), new RegExp(`(?:factura|fra|ticket)(?:\\s+simplificada)?\\s*[:.]?\\s*${V}`, 'i'), new RegExp(`(?:^|\\s)${nº}\\s*[:.]?\\s*${V}`, 'i')]) {
    for (const l of L) if (!/carnet|cualific|aplicador|registro|\breg\.|sigpac|cliente|pedido|c\/c|iban|^\W*albar/i.test(l) && (r.numFactura = val(l.match(re)?.[1]))) break;
    if (r.numFactura) break;
  }
  if (!r.numFactura) { const i = L.findIndex(l => /(?:n\S{0,3}|n[uú]m\S*)\s*(?:de\s*)?(?:factura|fra)|factura\s+n|factura.*fecha|fecha.*factura|factura simplificada/i.test(l)); r.numFactura = i < 0 ? '' : L.slice(i + 1, i + 4).filter(l => !/c\.?\s?[il]\.?\s?f|n\.?i\.?f|tel|ctra|calle/i.test(l)).flatMap(l => l.split(/\s+/)).map(val).find(x => x.length > 2 && !/:/.test(x)) || ''; }
  if (q) Object.assign(r, { importe: q.importe, fecha: q.fecha, numFactura: q.numFactura || r.numFactura, seguro: true, qr: true });
  // Proveedor: uno ya conocido por su NIF o su nombre; si no, el primero que no sea el tuyo.
  const mio = limpiaNif(ls.get('miNif')), nifs = q ? [q.nif] : (nifsDe(todo).length ? nifsDe(todo) : [...todo.toUpperCase().matchAll(/[NC]\.?\s?I\.?\s?F\.?\s*:?\s*([A-W][- ]?\d{8})(?!\d)/g)].map(m => limpiaNif(m[1]))).filter(n => n !== mio), gs = vivos('gastos').sort((a, b) => cmp(b.fecha, a.fecha)), sin = t => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, ''), tt = sin(todo);
  const ant = gs.find(g => g.nif && nifs.includes(g.nif)) || !q && gs.find(g => sin(g.proveedor || '').length > 3 && tt.includes(sin(g.proveedor)));
  r.nif = ant?.nif || nifs.find(n => /^[A-W]/.test(n)) || nifs[0] || '';
  if (ant) Object.assign(r, { proveedor: ant.proveedor, categoria: ant.categoria, finca: ant.finca, conocido: true });
  else {
    const re = /^[^\p{L}]*([\p{L}\d][\p{L}\d&.,'´ -]{2,55}?[ ,](?:S\. ?L\.? ?U?\.?|SLU?|S\. ?A\.? ?U?\.?|SAU?|S\. ?C\. ?[AP]\.?|SCA|SCP|S\.? ?Coop\.?[\p{L}. ]*|C\. ?B\.?|CB))(?=[\s,.;:)]|$)/iu;
    const may = t => t === t.toUpperCase() && /^[^\d:@]{4,45}$/.test(t) && !/^\W*(qr|factura|cliente|datos|identif|albar|concepto|descrip|simplificada)/i.test(t);
    busca: for (let i = 0; i < L.length; i++) { if (/cliente|destinatario|titular/i.test(L[i])) continue; for (const t of L[i].split(/ {3,}/)) {
      const m = t.replace(/^.*?(?:proveedor|raz[oó]n social|emisor)\s*:?\s*/i, '').match(re); if (!m) continue;
      let n = m[1].trim().replace(/(\.\s?[A-Z])$/, '$1.'); const antes = [L[i - 1], L[i - 2]].flatMap(x => (x || '').split(/ {3,}/)).map(x => x.trim()).find(may); // nombre partido en dos líneas
      if (may(n) && antes) n = antes + ' ' + n; r.proveedor = n; break busca;
    } }
  }
  r.lineas = lineasDe(L, r.importe);
  if (r.importe == null && r.lineas.length) { r.importe = redondea(suma(r.lineas)); r.sinTotal = true; }
  return r;
}
// Conceptos de la factura: filas donde cantidad × precio da el importe. Solo valen si, con su IVA, suman el total.
const PISTAS = [['Abono / fertilizante', /abono|fertiliz|\bnpk\b|urea|nitrat|potasi|f[oó]sf|foliar|estiercol|esti[eé]rcol|aminoac|aminoác|quelato/i], ['Tratamientos', /fungicid|herbicid|insecticid|glifosat|cobre|fitosanit|repilo|mosca|plaguic|adherente/i], ['Riego', /rieg|gote|tuber[ií]a|v[aá]lvula|electrov|aspersor|bomba/i], ['Gasoil', /gas[oó]il|gas[oó]leo|di[eé]sel|gasolina/i], ['Poda', /poda|motosierra/i], ['Jornales', /jornal|mano de obra|cuadrilla/i], ['Recolección', /recolec|recogida|vibrador|vareo|molturaci/i], ['Maquinaria', /tractor|maquinaria|repuesto|desbroz|atomizador|aceite \d|filtro|cuchilla|taller|remolque/i]];
function tipoPorTexto(t) { const l = nombresTipo('gasto'), otros = l.find(x => /otros/i.test(x)) || l[0]; if (/an[aá]lisis/i.test(t)) return l.find(x => /an[aá]lisis/i.test(x)) || otros; const p = (/^\W*(?:alquiler|repuesto)/i.test(t) ? PISTAS.slice(-1) : PISTAS).find(p => p[1].test(t)); return p && l.find(x => x.toLowerCase().includes(p[0].slice(0, 5).toLowerCase())) || otros; }
function lineasDe(L, total) {
  const num = t => { const m = t.trim().match(/^(\d[\d.,]*)\s*(€|[a-zA-Zº³²]{1,8}\.?)?$/); if (!m) return null; const n = numero(m[1].replace(/[.,]$/, '')); return Number.isFinite(n) ? [n, m[2] === '€' ? '' : m[2] || ''] : null; };
  const r = [];
  L.forEach((l, i) => {
    const s = l.split(/ {3,}/).map(x => x.trim()).filter(Boolean), v = s.map(num); let f = v.findLastIndex(x => x); if (f < 2) return; const antes = r.length;
    for (let q = 1; q < f - 0; q++) for (let p = q + 1; p < f; p++) if (v[q] && v[p] && v[q][0] > 0 && Math.abs(v[q][0] * v[p][0] - v[f][0]) < .011 + v[q][0] * .005 && v[f][0] > 0) {
      let c = s.slice(0, q); if (c.length > 1 && /^[A-Z0-9]{1,6}[-.]?\d*$/.test(c[0])) c = c.slice(1);
      const ud = v[q][1] || (L[i + 1] || '').split(/ {3,}/).at(-1).match(/^(kg|l|ud|uds|m|h|t|lote)\.?$/i)?.[1] || '', iva = l.match(/ (0|4|5|10|12|21)(?:,0+)? ?%(?!.*[a-zñ]{4})/)?.[1];
      if (r.length === antes) r.push({ concepto: c.join(' ').replace(/^[A-Z]{2,4}-\d+\s+/, '').replace(/\s*[—–-]\s*N\S{0,3}(?:\s*Reg\.?.*)?$/i, '').replace(/\s*\([^)]*$/, '').replace(/[\s—–+-]+$/, '').slice(0, 80), cantidad: (nf(v[q][0]) + ' ' + ud).trim(), base: v[f][0], iva: iva == null ? null : +iva });
    }
    // Cantidad que no se ha leído: sale de dividir.
    if (r.length === antes && f === 2 && v[1] && /\p{L}{3}/u.test(s[0])) { const c = v[2][0] / v[1][0]; if (c >= 1 && c < 1000 && Math.abs(c - Math.round(c)) < .001) r.push({ concepto: s[0].slice(0, 80), cantidad: Math.round(c) + ' ud', base: v[2][0], iva: null }); }
  });
  if (r.length < 2) return [];
  if (total == null) { if (!r.every(x => x.iva != null)) return []; total = redondea(r.reduce((s, x) => s + redondea(x.base * (1 + x.iva / 100)), 0)); }
  const B = suma(r, 'base'), k = [0, .04, .05, .1, .12, .21].find(k => Math.abs(B * (1 + k) - total) < .06 + r.length * .01), por = r.every(x => x.iva != null) && Math.abs(r.reduce((s, x) => s + x.base * (1 + x.iva / 100), 0) - total) < .06 + r.length * .01;
  if (!por && k == null) return [];
  r.forEach(x => { x.importe = redondea(x.base * (1 + (por ? x.iva / 100 : k))); x.categoria = tipoPorTexto(x.concepto); });
  r[r.length - 1].importe = redondea(r[r.length - 1].importe + total - suma(r)); return r;
}

/* --- Leer un archivo entero --- */
// Devuelve { codigo } si hay un QR o código de barras, y los datos sacados del texto.
async function leeFactura(fs) {
  const f = fs[0];
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) {
    const doc = await abrePdf(f);
    try {
      const c = await pintaPdf(doc), t = await leeCodigo(c, c.width, c.height, 2200).catch(() => '');
      let l = await textoDePdf(doc); if (l.join('').length < 40) { l = await textoDeImagen(c, c.width, c.height); for (let n = 2; n <= Math.min(doc.numPages, 5); n++) { const x = await pintaPdf(doc, n); l = l.concat(await textoDeImagen(x, x.width, x.height)); } }
      return datosFactura(l, qrFactura(t));
    } finally { doc.destroy(); }
  }
  let l = [], otro = '', q = null;
  for (const h of fs.filter(x => !/pdf/.test(x.type)).slice(0, 6)) {
    const u = URL.createObjectURL(h);
    try {
      const im = new Image(); im.src = u; await im.decode(); const w = im.naturalWidth, a = im.naturalHeight; let t = '';
      for (const lado of [1600, 2800, 900]) if (t = await leeCodigo(im, w, a, lado).catch(() => '')) break;
      q ||= qrFactura(t); otro ||= t;
      l = l.concat(await textoDeImagen(im, w, a).catch(e => { if (q) return []; throw e; }));
    } finally { URL.revokeObjectURL(u); }
  }
  const d = datosFactura(l, q); return d.importe == null && otro ? { codigo: otro } : d;
}
const repetida = d => d.numFactura && vivos('gastos').find(g => g.numFactura === d.numFactura && (d.nif && g.nif ? g.nif === d.nif : g.importe === d.importe));
const avisoLectura = d => { const falta = [d.importe == null && 'el importe', !d.fecha && 'la fecha', !d.proveedor && 'el proveedor'].filter(Boolean); return (d.importe == null && !d.fecha ? 'No he podido leerla bien. Escribe tú los datos.' : d.qr ? 'Leída con su QR.' : d.seguro ? 'Leída, y base más IVA da el total.' : 'Leída. Comprueba el importe.') + (falta.length && (d.importe != null || d.fecha) ? ' Falta ' + falta.join(' y ') + '.' : ''); };
async function leeArchivoEscaner(fs) {
  const f = fs[0];
  paraCamara(); const caja = dlg.querySelector('[data-escaner]'), m = $('#msgcam'), pon = t => { if (m) { m.hidden = false; m.textContent = t; } };
  pon('Leyendo la factura…'); avance = p => pon(`Leyendo la factura… ${Math.round(p * 100)} %`);
  const sigue = () => caja?.isConnected && dlg.open;
  try {
    const d = await leeFactura(fs); if (!sigue()) return;
    if (d.codigo) { if (!procesaCodigo(d.codigo, fs)) pon('Prueba con otra foto.'); return; }
    const ya = repetida(d); if (ya) { fGasto(ya.id); aviso('Esta factura ya estaba apuntada.', 6000); return; }
    const { seguro, conocido, sinTotal, qr, lineas, ...pre } = d; if (!pre.fecha) delete pre.fecha;
    if (lineas?.length) return fReparto(pre, lineas, fs, d.sinTotal);
    fGasto('', pre, fs); aviso(avisoLectura(d), 7000);
  } catch (e) {
    console.error(e); if (!sigue()) return;
    if (e.message === 'lector') { pon('No se ha podido cargar el lector. La primera vez hace falta internet.'); return; }
    fGasto('', {}, fs); aviso('No he podido leer ese archivo. Lo guardo con el gasto: escribe tú los datos.', 7000);
  } finally { avance = null; }
}
// Al añadir la factura en un gasto nuevo hecho a mano, rellena lo que esté vacío.
async function leeEnFormulario(fs, form) {
  aviso('Leyendo la factura…', 60000);
  try {
    let d = await leeFactura(fs); if (!form.isConnected || !dlg.open) return; if (d.codigo) { d = qrFactura(d.codigo); if (!d) return aviso('Archivo añadido.'); d.seguro = false; }
    const ya = repetida(d); if (ya) return aviso('Ojo: esta factura parece que ya está apuntada.', 8000);
    if (d.lineas?.length && !form.importe.value && !form.concepto.value) { const { seguro, conocido, sinTotal, qr, lineas, ...pre } = d; if (!pre.finca) pre.finca = form.finca.value; aviso(avisoLectura(d), 5000); return fReparto(pre, lineas, fs, sinTotal); }
    const pon = (n, v) => { const c = form.elements[n]; if (c && !c.value && v != null) c.value = v; };
    pon('importe', d.importe == null ? null : enEuros(d.importe)); pon('proveedor', d.proveedor); if (d.fecha && form.fecha.value === hoy()) form.fecha.value = d.fecha;
    if (d.conocido && [...form.categoria.options].some(o => o.value === d.categoria)) form.categoria.value = d.categoria;
    form.leido = { nif: d.nif || '', numFactura: d.numFactura || '' }; aviso(avisoLectura(d), 7000);
  } catch (e) { console.error(e); if (form.isConnected) aviso(e.message === 'lector' ? 'Archivo añadido. Para leerlo hace falta internet la primera vez.' : 'Archivo añadido, pero no he podido leerlo.', 6000); }
}

// Una factura con varios conceptos se apunta por partes, cada una con su tipo, y comparten la misma factura.
function fReparto(d, l, fs, sinTotal) {
  abre(`<form data-reparto><h2>${l.length} conceptos</h2><p class="${sinTotal ? 'ojo' : 'gps'}">${sinTotal ? `No veo el total de la factura. Los conceptos suman ${eur(suma(l))}, IVA incluido: comprueba que no falte otra hoja.` : `Suman ${eur(suma(l))}, igual que el total de la factura. Los importes llevan el IVA.`}</p>
  <div class="dos"><label>Fecha<input type="date" name="fecha" required value="${esc(d.fecha || hoy())}"></label><label>Nº de factura<input name="numFactura" value="${esc(d.numFactura)}"></label></div>
  <label>Proveedor<input name="proveedor" value="${esc(d.proveedor)}"></label><label>Finca<select name="finca">${opFincas(d.finca || fg.finca, 'Común (todas las fincas)')}</select></label>
  ${l.map((x, i) => `<fieldset class="linea"><label>Concepto<input name="c${i}" required maxlength="80" value="${esc(x.concepto)}"></label><div class="dos"><label>Tipo<select name="t${i}">${opciones(nombresTipo('gasto'), x.categoria)}</select></label><label>Importe (€)<input name="i${i}" inputmode="decimal" required value="${enEuros(x.importe)}"></label></div><small class="suave">${esc(x.cantidad)}</small></fieldset>`).join('')}
  <div class="pie"><button type="button" style="flex:1" data-act="unsolo">Apuntarla como un solo gasto</button></div>${pie()}</form>`,
    async v => {
      const n = l.map((x, i) => numero(v['i' + i])); if (n.some(x => x == null || !Number.isFinite(x))) { aviso('Revisa los importes.'); return false; }
      let grupo = null;
      for (let i = 0; i < l.length; i++) {
        const g = await guarda('gastos', { importe: redondea(n[i]), fecha: v.fecha, categoria: v['t' + i], concepto: v['c' + i].trim(), cantidad: l[i].cantidad, proveedor: v.proveedor.trim(), finca: v.finca, nif: d.nif || '', numFactura: v.numFactura.trim(), ...(grupo ? { grupo } : {}) });
        if (!grupo) { grupo = g.id; await guardaFotos({ fotos: { files: fs } }, g.id, 'Factura ' + v.fecha + ' ' + (v.proveedor.trim() || v.numFactura)); }
      }
    });
  dlg.querySelector('form').unSolo = () => { fGasto('', { ...d, concepto: '' }, fs); aviso('Revisa y guarda.'); };
}

// El PDF se ve dentro de la app, hoja a hoja. Al tocar una hoja se amplía.
async function pintaHojas(b) {
  const caja = dlg.querySelector('.hojas'); if (!caja) return;
  try {
    const doc = await abrePdf(b), n = Math.min(doc.numPages, 20); caja.innerHTML = '';
    caja.onclick = () => { const k = caja.scrollLeft; caja.classList.toggle('grandes'); if (!k) caja.scrollLeft = 0; };
    for (let i = 1; i <= n && caja.isConnected; i++) { const c = await pintaPdf(doc, i); c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Hoja ${i} de ${n}`); caja.append(c); }
    if (caja.isConnected) caja.insertAdjacentHTML('afterend', `<p class="suave">${doc.numPages > n ? `Se ven las primeras ${n} hojas. ` : ''}Toca la hoja para ampliarla.</p>`); doc.destroy();
  } catch (e) { console.warn(e); caja.innerHTML = `<p class="suave">${e.message === 'lector' ? 'Para verlo aquí hace falta internet la primera vez.' : 'No se puede mostrar aquí.'} Prueba con el botón de abajo.</p>`; }
}
