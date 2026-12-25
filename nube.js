'use strict';
/* ===== Nube: Google Drive u OneDrive, en web (iPhone, Mac), APK de Android y programa de Windows =====
   Las claves públicas están en config.js. La app nunca ve la contraseña: se entra en la pantalla oficial de cada uno. */
const enAndroid = () => !!window.Capacitor?.isNativePlatform?.();
const enPC = () => !!window.__TAURI__?.core;
const NOMBRE_NUBE = { drive: 'Google Drive', onedrive: 'OneDrive' };
const claveNube = m => m === 'onedrive' ? MICROSOFT_CLIENT_ID : enPC() ? GOOGLE_PC.id : GOOGLE_CLIENT_ID;
const nubesActivas = () => Object.keys(NOMBRE_NUBE).filter(claveNube);
const modoNube = () => { const m = ls.get('modo'); return m && claveNube(m) ? m : null; };
const ALCANCE = { drive: 'https://www.googleapis.com/auth/drive.file', onedrive: 'Files.ReadWrite.AppFolder User.Read offline_access' };
const MS = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
const ESQUEMA_ANDROID = 'es.miolivar.app';

const tokenGuardado = () => +ls.get('caduca') > Date.now() + 60000 ? ls.get('token') : null;
function ponToken(t, segundos) { ls.set('token', t); ls.set('caduca', t ? Date.now() + Math.min(+segundos || 3600, 3600) * 1000 : null); return t; }
const b64url = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const azar = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
const reto = async v => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
const conLimite = (p, ms = 60000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('sin respuesta')), ms))]);

/** Devuelve un permiso vigente o null. Solo enseña pantallas de Google o Microsoft si `preguntar` (lo ha pedido la persona). */
async function permiso(preguntar) {
  const m = modoNube(); if (!m) return null;
  if (tokenGuardado()) return tokenGuardado();
  if (enPC()) return permisoPC(m, preguntar);
  if (enAndroid()) return permisoAndroid(m, preguntar);
  if (m === 'onedrive' && ls.get('refresco')) { try { return await canjea({ grant_type: 'refresh_token', refresh_token: ls.get('refresco') }); } catch { ls.set('refresco', null); } }
  if (preguntar) await saltaWeb(m);
  return null;
}

/* --- Web --- */
const paginaWeb = () => location.origin + location.pathname.replace(/index\.html$/, '');
async function saltaWeb(m) {
  const st = azar(16); ls.set('estado', st); ls.set('volver', location.hash);
  const base = { redirect_uri: paginaWeb(), state: st, scope: ALCANCE[m], client_id: claveNube(m) };
  if (m === 'drive') { location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ ...base, response_type: 'token', include_granted_scopes: 'true' }); return; }
  const v = azar(48); ls.set('verificador', v);
  location.href = MS + 'authorize?' + new URLSearchParams({ ...base, response_type: 'code', response_mode: 'fragment', code_challenge: await reto(v), code_challenge_method: 'S256', prompt: 'select_account' });
}
async function canjea(campos) {
  const r = await fetch(MS + 'token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: MICROSOFT_CLIENT_ID, scope: ALCANCE.onedrive, ...campos }) });
  const j = await r.json(); if (!j.access_token) throw new Error(j.error || 'token');
  if (j.refresh_token) ls.set('refresco', j.refresh_token);
  return ponToken(j.access_token, j.expires_in);
}
async function vuelveDeLaNube() {
  const h = new URLSearchParams(location.hash.slice(1)); if (!h.has('state')) return;
  const bien = h.get('state') === ls.get('estado'), m = modoNube(), v = ls.get('verificador');
  ls.set('estado', null); ls.set('verificador', null);
  history.replaceState(null, '', paginaWeb() + (ls.get('volver') || '')); ls.set('volver', null);
  const falla = t => { if (!ls.get('ultima')) ls.set('modo', null); setTimeout(() => aviso(t, 8000)); };
  if (!bien || h.get('error')) return falla('No se ha completado la conexión con la nube.');
  if (m === 'drive' && h.get('access_token')) {
    if (!(h.get('scope') || '').includes('drive.file')) return falla('Falta dar permiso para Google Drive. Conecta otra vez y marca la casilla.');
    ponToken(h.get('access_token'), h.get('expires_in'));
  } else if (m === 'onedrive' && h.get('code')) {
    try { await canjea({ grant_type: 'authorization_code', code: h.get('code'), redirect_uri: paginaWeb(), code_verifier: v }); } catch (e) { console.error(e); falla('Microsoft no ha dado el permiso. Prueba otra vez.'); }
  }
}

/* --- Android (APK): pantallas del sistema --- */
let socialListo = null;
async function social() {
  const s = window.capacitorCapacitorUpdater?.SocialLogin; if (!s) throw new Error('Falta el módulo de inicio de sesión');
  socialListo ??= s.initialize({
    ...(GOOGLE_CLIENT_ID ? { google: { webClientId: GOOGLE_CLIENT_ID, mode: 'online' } } : {}),
    ...(MICROSOFT_CLIENT_ID ? { oauth2: { microsoft: { appId: MICROSOFT_CLIENT_ID, clientId: MICROSOFT_CLIENT_ID, authorizationBaseUrl: MS + 'authorize', accessTokenEndpoint: MS + 'token', redirectUrl: ESQUEMA_ANDROID + '://auth', responseType: 'code', pkceEnabled: true, scope: ALCANCE.onedrive, additionalParameters: { prompt: 'select_account' } } } } : {})
  }).catch(e => { socialListo = null; throw e; });
  await socialListo; return s;
}
async function permisoAndroid(m, preguntar) {
  const s = await social();
  if (m === 'drive') {
    if (ls.get('cuenta')) try { const r = await conLimite(Capacitor.Plugins.PermisoGoogle.token({ cuenta: ls.get('cuenta'), scopes: [ALCANCE.drive] })); if (r?.accessToken) return ponToken(r.accessToken, 3000); } catch { }
    if (!preguntar) return null;
    const r = (await s.login({ provider: 'google', options: { scopes: [ALCANCE.drive] } })).result;
    if (!r?.accessToken?.token) throw new Error('Google no ha dado permiso');
    ls.set('cuenta', r.profile?.email || ''); return ponToken(r.accessToken.token, 3000);
  }
  if (ls.get('cuenta')) try { const r = await conLimite(s.refreshToken({ provider: 'oauth2', providerId: 'microsoft' })); if (r?.accessToken?.token) return ponToken(r.accessToken.token, 3000); } catch { }
  if (!preguntar) return null;
  const r = (await s.login({ provider: 'oauth2', options: { providerId: 'microsoft' } })).result;
  if (!r?.accessToken?.token) throw new Error('Microsoft no ha dado permiso');
  ls.set('cuenta', 'microsoft'); return ponToken(r.accessToken.token, 3000);
}

/* --- Windows: se entra con el navegador del sistema y vuelve a 127.0.0.1 --- */
const PC = {
  drive: () => ({ auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', id: GOOGLE_PC.id, secreto: GOOGLE_PC.secreto, extra: { access_type: 'offline', prompt: 'consent select_account' }, vuelta: p => 'http://127.0.0.1:' + p }),
  onedrive: () => ({ auth: MS + 'authorize', token: MS + 'token', id: MICROSOFT_CLIENT_ID, extra: { prompt: 'select_account' }, vuelta: p => 'http://localhost:' + p })
};
async function tokenPC(c, campos) {
  const r = await window.__TAURI__.http.fetch(c.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, ...(c.secreto ? { client_secret: c.secreto } : {}), ...campos }).toString() });
  const j = await r.json(); if (!j.access_token) throw new Error(j.error_description || j.error || 'token');
  if (j.refresh_token) ls.set('refresco', j.refresh_token);
  return ponToken(j.access_token, j.expires_in);
}
async function permisoPC(m, preguntar) {
  const T = window.__TAURI__, c = PC[m]();
  if (ls.get('refresco')) try { return await conLimite(tokenPC(c, { grant_type: 'refresh_token', refresh_token: ls.get('refresco') })); } catch { }
  if (!preguntar) return null;
  const v = azar(48), st = azar(16);
  const puerto = await T.core.invoke('plugin:oauth|start', { config: { response: '<!doctype html><meta charset="utf-8"><title>Mi Olivar</title><body style="font-family:system-ui;text-align:center;padding:60px"><h2>Listo</h2><p>Ya puedes cerrar esta pestaña y volver a Mi Olivar.</p>' } });
  let quita, reloj;
  try {
    const llega = new Promise((ok, mal) => { reloj = setTimeout(() => mal(new Error('tiempo')), 300000); T.event.listen('oauth://url', e => ok(String(e.payload))).then(f => quita = f, mal); });
    await T.opener.openUrl(c.auth + '?' + new URLSearchParams({ client_id: c.id, redirect_uri: c.vuelta(puerto), response_type: 'code', scope: ALCANCE[m], code_challenge: await reto(v), code_challenge_method: 'S256', state: st, ...c.extra }));
    const u = new URL(await llega).searchParams;
    if (u.get('state') !== st || !u.get('code')) throw new Error(u.get('error') || 'respuesta no válida');
    const t = await tokenPC(c, { grant_type: 'authorization_code', code: u.get('code'), redirect_uri: c.vuelta(puerto), code_verifier: v });
    T.window.getCurrentWindow().setFocus().catch(() => { }); return t;
  } finally { clearTimeout(reloj); quita?.(); T.core.invoke('plugin:oauth|cancel', { port: puerto }).catch(() => { }); }
}

/* --- Peticiones --- */
async function pideNube(url, op = {}) {
  for (let i = 0; ; i++) {
    const t = await permiso(false); if (!t) throw Object.assign(new Error('sin permiso'), { status: 401 });
    const r = await fetch(url, { ...op, headers: { ...op.headers, Authorization: 'Bearer ' + t } });
    if (r.status === 401) { ponToken(null); if (i === 0) continue; }
    if (!r.ok) {
      let motivo = ''; try { const e = (await r.json()).error; motivo = e?.errors?.[0]?.reason || e?.details?.[0]?.reason || e?.code || e?.status || ''; } catch { }
      throw Object.assign(new Error('Nube ' + r.status + ' ' + motivo), { status: r.status, motivo: String(motivo) });
    }
    return r;
  }
}
const siNo404 = p => p.catch(e => { if (e.status !== 404) throw e; return null; });

const GF = 'https://www.googleapis.com/drive/v3/files', GS = 'https://www.googleapis.com/upload/drive/v3/files', JS = { 'Content-Type': 'application/json' };
const Drive = {
  carpeta: null, archivo: null,
  async busca(q) { return (await (await pideNube(GF + '?' + new URLSearchParams({ q: q + ' and trashed=false', fields: 'files(id)', orderBy: 'createdTime', spaces: 'drive', pageSize: '100' }))).json()).files; },
  async sube(meta, cuerpo, id) {
    if (cuerpo.size > 4.5e6) {   // Google pide otro sistema de subida a partir de 5 MB
      const r = await pideNube(`${GS}${id ? '/' + id : ''}?uploadType=resumable&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { ...JS, 'X-Upload-Content-Type': cuerpo.type }, body: JSON.stringify(meta) });
      const sitio = r.headers.get('Location'); if (!sitio) throw new Error('subida grande');
      return (await (await pideNube(sitio, { method: 'PUT', headers: { 'Content-Type': cuerpo.type }, body: cuerpo })).json()).id;
    }
    const lim = 'olivar' + nid();
    const b = new Blob([`--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${lim}\r\nContent-Type: ${cuerpo.type}\r\n\r\n`, cuerpo, `\r\n--${lim}--`]);
    return (await (await pideNube(`${GS}${id ? '/' + id : ''}?uploadType=multipart&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + lim }, body: b })).json()).id;
  },
  async datos() {
    const mime = 'application/vnd.google-apps.folder';
    this.carpeta = (await this.busca(`name='Mi Olivar' and mimeType='${mime}'`))[0]?.id
      || (await (await pideNube(GF + '?fields=id', { method: 'POST', headers: JS, body: JSON.stringify({ name: 'Mi Olivar', mimeType: mime }) })).json()).id;
    const l = await this.busca(`name='datos.json' and '${this.carpeta}' in parents`); this.archivo = l[0]?.id;
    return Promise.all(l.map(async d => (await pideNube(`${GF}/${d.id}?alt=media`)).json()));
  },
  guarda(b) { return this.archivo ? this.sube({}, b, this.archivo) : this.sube({ name: 'datos.json', parents: [this.carpeta] }, b); },
  foto(nombre, b) { return this.sube({ name: nombre, parents: [this.carpeta] }, b); },
  async baja(id) { return (await pideNube(`${GF}/${encodeURIComponent(id)}?alt=media`)).blob(); },
  quita: id => siNo404(pideNube(`${GF}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: JS, body: '{"trashed":true}' }))
};

// OneDrive: carpeta de la app, «Aplicaciones / Mi Olivar». Se descarga con el enlace temporal que da Microsoft.
const GR = 'https://graph.microsoft.com/v1.0/me/drive/';
const OneDrive = {
  async enlace(p) {
    const j = await (await pideNube(p)).json(), r = await fetch(j['@microsoft.graph.downloadUrl']);
    if (!r.ok) throw Object.assign(new Error('Nube ' + r.status), { status: r.status }); return r;
  },
  async datos() { const r = await siNo404(this.enlace(GR + 'special/approot:/datos.json')); return r ? [await r.json()] : []; },
  async pon(ruta, b) { return (await (await pideNube(`${GR}special/approot:/${ruta.split('/').map(encodeURIComponent).join('/')}:/content`, { method: 'PUT', headers: { 'Content-Type': b.type }, body: b })).json()).id; },
  guarda(b) { return this.pon('datos.json', b); },
  foto(nombre, b) { return this.pon('Fotos/' + nombre, b); },
  async baja(id) { return (await this.enlace(GR + 'items/' + encodeURIComponent(id))).blob(); },
  quita: id => siNo404(pideNube(GR + 'items/' + encodeURIComponent(id), { method: 'DELETE' }))
};
const nube = () => ({ drive: Drive, onedrive: OneDrive })[modoNube()];

/* ===== Diferencias de la APK y del programa de Windows ===== */
(() => {
  if (!enAndroid() && !enPC()) return;
  document.documentElement.classList.add('instalada');
  if (enAndroid()) {
    const vp = document.querySelector('meta[name=viewport]'); vp.content = vp.content.replace(',viewport-fit=cover', '');
    Capacitor.Plugins.App?.addListener('backButton', e => {
      const d = document.querySelector('#dlg'); if (d.open) cierra(); else if (e.canGoBack && location.hash !== '#/inicio') history.back(); else Capacitor.Plugins.App.exitApp();
    });
  } else document.addEventListener('click', e => {   // enlaces de fuera, en el navegador de siempre
    const a = e.target.closest?.('a[href^="http"]'); if (!a || a.origin === location.origin) return;
    e.preventDefault(); window.__TAURI__.opener.openUrl(a.href);
  }, true);
})();
async function comparteAndroid(nombre, blob) {
  const datos = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = mal; r.readAsDataURL(blob); });
  const P = Capacitor.Plugins, f = await P.Filesystem.writeFile({ path: 'compartir/' + nombre, data: datos, directory: 'CACHE', recursive: true });
  await P.Share.share({ title: nombre, files: [f.uri], dialogTitle: 'Guardar o enviar' }).catch(e => { if (!/cancel/i.test(e?.message)) throw e; });
}
