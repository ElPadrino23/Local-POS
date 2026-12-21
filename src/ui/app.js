import { h, clear, formModal, toast, modal, confirmModal } from './dom.js';
import { session, isAdmin, askOwnerPassword } from './session.js';
import { listProfiles, KIND } from '../services/catalog.js';
import { configSource, connectCloud, isCloudConfigured, onSyncStatus, signIn, signedIn, syncNow } from '../sync.js';
import { openPrefs } from './prefs.js';
import { textOn } from '../util.js';
import { renderVenta, cartCount, discardCart } from './venta.js';
import { renderFabricar } from './fabricar.js';
import { ADMIN_TABS, renderAdmin } from './admin.js';

const root = document.getElementById('app');
const IDLE_MS = 5 * 60 * 1000;
let idleTimer;
let syncInfo = { state: 'off', pending: 0 };

const route = () => (location.hash.replace(/^#\/?/, '') || '').split('/');
export const go = (path) => {
  const target = `#/${path}`;
  // Si la dirección ya es esa, el navegador no avisa del cambio: hay que redibujar a mano.
  if (location.hash === target) render();
  else location.hash = target;
};

const defaultRoute = (p) => (p.kind === KIND.OWNER_ADMIN ? 'admin/resumen' : 'venta');

/** Deja a `p` como la sesión activa (la abre si hacía falta). */
function activate(p) {
  const prev = session.profile;
  // La sesión de administración nunca queda abierta "en segundo plano": al salir de ella se vuelve a bloquear.
  if (prev && prev.id !== p.id && prev.kind === KIND.OWNER_ADMIN) dropSession(prev.id);
  if (!session.open.some((x) => x.id === p.id)) session.open.push(p);
  session.profile = p;
  armIdle();
  go(session.routes.get(p.id) ?? defaultRoute(p));
}

function dropSession(id) {
  session.open = session.open.filter((x) => x.id !== id);
  session.routes.delete(id);
  discardCart(id);
}

/** Cierra una sesión. Si tenía una venta sin cobrar, pregunta antes de descartarla. */
export async function closeSession(id, { force = false } = {}) {
  if (!force && cartCount(id) > 0) {
    const p = session.open.find((x) => x.id === id);
    if (!(await confirmModal(`${p?.name ?? 'Este perfil'} tiene una venta sin cobrar. ¿Cerrar la sesión y descartarla?`, 'Cerrar y descartar', true))) return;
  }
  const wasActive = session.profile?.id === id;
  dropSession(id);
  if (!wasActive) return refreshBar();
  session.profile = null;
  const next = session.open.at(-1);
  if (next) activate(next);
  else go('');
}

function armIdle() {
  clearTimeout(idleTimer);
  if (isAdmin()) {
    const id = session.profile.id;
    idleTimer = setTimeout(() => { closeSession(id, { force: true }); toast('Sesión de administración cerrada por inactividad'); }, IDLE_MS);
  }
}
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, armIdle, { passive: true }));

/** Elige un perfil (pide contraseña si es la administradora) y lo deja activo. */
async function pickProfile(p) {
  if (p.kind === KIND.OWNER_ADMIN && !(await askOwnerPassword())) return;
  activate(p);
}

async function addAnother() {
  const free = (await listProfiles()).filter((p) => !session.open.some((o) => o.id === p.id));
  if (!free.length) return toast('Todos los perfiles ya están abiertos');
  const m = modal({ title: '¿Quién más va a cobrar?' });
  m.body.append(profileTiles(free, (p) => { m.close(); pickProfile(p); }));
}

function profileTiles(profiles, onPick) {
  return h('div', { class: 'picker' }, profiles.map((p) =>
    h('button', { class: 'profile', onClick: () => onPick(p) },
      h('span', { class: 'avatar', style: { background: p.color, color: textOn(p.color) } }, p.name.replace(/^\W+/u, '').charAt(0).toUpperCase()),
      p.name,
      p.kind === KIND.OWNER_ADMIN && h('small', {}, '🔒 con contraseña'))));
}

function sessionsBar() {
  const bar = h('div', { class: 'sessions', role: 'group', 'aria-label': 'Sesiones abiertas' });
  for (const p of session.open) {
    const n = cartCount(p.id);
    bar.append(h('span', { class: `sess ${p.id === session.profile?.id ? 'on' : ''}`, style: `--c:${p.color};--fg:${textOn(p.color)}` },
      h('button', { 'aria-pressed': String(p.id === session.profile?.id), onClick: () => p.id !== session.profile?.id && activate(p) }, p.name, n > 0 && h('span', { class: 'sess-n', title: 'Piezas en la venta en curso' }, n)),
      h('button', { class: 'sess-x', title: 'Cerrar sesión', 'aria-label': `Cerrar sesión de ${p.name}`, onClick: () => closeSession(p.id) }, '✕')));
  }
  if (session.open.length) bar.append(h('button', { class: 'btn small', onClick: addAnother }, '+ Otro perfil'));
  return bar;
}
function refreshBar() {
  document.querySelector('.top .sessions')?.replaceWith(sessionsBar());
}
window.addEventListener('cart-change', refreshBar);

function syncChip() {
  const labels = { off: 'Sin nube', idle: 'Nube sin conectar', offline: 'Sin internet', syncing: 'Sincronizando…', ok: 'Sincronizado', error: 'Error de sync' };
  let { state } = syncInfo;
  const { pending, message } = syncInfo;
  if (!navigator.onLine) state = 'offline';
  const text = `${labels[state] ?? state}${pending ? ` · ${pending} pendientes` : ''}`;
  const help = !navigator.onLine ? 'Sin internet: todo se guarda en la tablet y se sube después' : message || (state === 'ok' ? 'Todo respaldado en la nube' : 'Toca para conectar o sincronizar');
  return h('button', {
    class: 'chip', title: help, 'aria-label': `Estado de la nube: ${text}. ${help}`,
    onClick: async () => {
      if (!isCloudConfigured() || !(await signedIn())) return cloudLogin();
      syncNow();
      toast('Sincronizando…');
    },
  }, h('span', { class: `dot ${state}`, 'aria-hidden': 'true' }), text);
}
const refreshChip = () => document.querySelector('.top .chip')?.replaceWith(syncChip());
window.addEventListener('online', refreshChip);
window.addEventListener('offline', refreshChip);

export function cloudLogin() {
  const configured = isCloudConfigured();
  formModal({
    title: configured ? 'Iniciar sesión en la nube' : 'Conectar con la nube (Supabase)',
    submit: 'Conectar',
    fields: [
      ...(configured ? [] : [
        { name: 'url', label: 'URL del proyecto', placeholder: 'https://xxxx.supabase.co', required: true, hint: 'Supabase > Project Settings > API > Project URL' },
        { name: 'key', label: 'Llave pública (anon / publishable)', required: true, hint: 'Es la llave pública. Nunca pegues la "secret" ni la "service_role".' },
      ]),
      { name: 'email', label: 'Correo del usuario de la tienda', type: 'email', required: true },
      { name: 'password', label: 'Contraseña', type: 'password', required: true },
    ],
    onSubmit: async (v) => {
      const r = configured ? await signIn(v.email, v.password) : await connectCloud(v);
      toast(r.restored ? 'Conectado: se descargó tu catálogo y tus perfiles ✓' : 'Conectado a la nube ✓');
      render();
    },
  });
}

const buildStamp = () => (typeof __BUILD__ !== 'undefined' ? new Date(__BUILD__).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : 'desarrollo');
export const versionText = () => `Versión ${buildStamp()} · nube: ${configSource() ?? 'sin configurar'}`;

export async function render() {
  const [view, sub] = route();
  const p = session.profile;
  clear(root);
  const needsLogin = !p || (view === 'admin' && !isAdmin());
  const top = h('header', { class: 'top' },
    h('a', { class: 'skip', href: '#main', onClick: (e) => { e.preventDefault(); document.getElementById('main')?.focus(); } }, 'Saltar al contenido'),
    h('span', { class: 'brand' }, h('span', { 'aria-hidden': 'true' }, '🍧 '), 'La Pale · POS'),
    h('span', { class: 'spacer' }),
    syncChip(),
    h('button', { class: 'btn small', 'aria-label': 'Pantalla y accesibilidad: tamaño de texto y contraste', title: 'Tamaño de texto y contraste', onClick: openPrefs }, 'Aa'),
    sessionsBar(),
  );
  root.append(top);

  if (needsLogin) return renderPicker();

  session.routes.set(p.id, location.hash.replace(/^#\/?/, '')); // para volver aquí al cambiar de sesión
  const tabs = [['venta', 'Vender'], ['fabricar', 'Fabricar'], ...(isAdmin() ? ADMIN_TABS.map(([k, l]) => [`admin/${k}`, l]) : [])];
  const current = view === 'admin' ? `admin/${sub ?? 'resumen'}` : view;
  root.append(h('nav', { class: 'tabs', 'aria-label': 'Secciones' }, tabs.map(([k, l]) => h('a', { href: `#/${k}`, class: k === current ? 'on' : '', 'aria-current': k === current ? 'page' : null }, l))));
  const main = h('main', { id: 'main', tabindex: '-1' }, h('h1', { class: 'sr-only' }, tabs.find(([k]) => k === current)?.[1] ?? 'La Pale POS'));
  root.append(main);
  try {
    if (view === 'fabricar') await renderFabricar(main);
    else if (view === 'admin') await renderAdmin(main, sub ?? 'resumen', render);
    else await renderVenta(main);
  } catch (e) {
    main.append(h('p', { class: 'form-error' }, `Error: ${e.message}`));
    console.error(e);
  }
}

async function renderPicker() {
  const profiles = await listProfiles();
  const main = h('main', { id: 'main', tabindex: '-1' },
    h('h1', {}, '¿Quién está vendiendo?'),
    h('p', { class: 'muted' }, 'Toca tu nombre para empezar.'),
    !(await signedIn()) && h('div', { class: 'banner', role: 'note' },
      'La nube no está conectada: todo se guarda solo en este dispositivo. ',
      h('button', { class: 'btn small', onClick: cloudLogin }, 'Conectar ahora')),
    profileTiles(profiles, pickProfile),
    h('p', { class: 'muted small version' }, versionText()));
  root.append(main);
}

export function start() {
  onSyncStatus((s) => {
    const changed = s.state !== syncInfo.state || s.pending !== syncInfo.pending;
    syncInfo = s;
    if (changed && root.firstChild) refreshChip();
  });
  window.addEventListener('hashchange', render);
  // Al abrir o recargar la app nadie ha elegido perfil: se empieza siempre en el selector.
  history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  render();
}
