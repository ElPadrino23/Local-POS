import { h, clear, formModal, toast } from './dom.js';
import { session, isAdmin, askOwnerPassword } from './session.js';
import { listProfiles, KIND } from '../services/catalog.js';
import { cloudConfigured, onSyncStatus, signIn, signedIn, syncNow } from '../sync.js';
import { renderVenta } from './venta.js';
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

export function logout(msg) {
  session.profile = null;
  go('');
  if (msg) toast(msg);
}

function armIdle() {
  clearTimeout(idleTimer);
  if (isAdmin()) idleTimer = setTimeout(() => logout('Sesión de administración cerrada por inactividad'), IDLE_MS);
}
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, armIdle, { passive: true }));

async function pickProfile(p) {
  if (p.kind === KIND.OWNER_ADMIN && !(await askOwnerPassword())) return;
  session.profile = p;
  armIdle();
  go(p.kind === KIND.OWNER_ADMIN ? 'admin/resumen' : 'venta');
}

function syncChip() {
  const labels = { off: 'Sin nube', idle: 'Nube sin conectar', offline: 'Sin internet', syncing: 'Sincronizando…', ok: 'Sincronizado', error: 'Error de sync' };
  const { state, pending, message } = syncInfo;
  const text = `${labels[state] ?? state}${pending ? ` · ${pending} pendientes` : ''}`;
  return h('button', {
    class: 'chip', title: message || 'Toca para sincronizar',
    onClick: async () => {
      if (!cloudConfigured) return toast('Falta configurar Supabase (.env.local)', 'error');
      if (!(await signedIn())) return cloudLogin();
      syncNow();
    },
  }, h('span', { class: `dot ${state}` }), text);
}

export function cloudLogin() {
  formModal({
    title: 'Conectar con la nube (Supabase)',
    submit: 'Conectar',
    fields: [
      { name: 'email', label: 'Correo del usuario de la tienda', type: 'email', required: true },
      { name: 'password', label: 'Contraseña', type: 'password', required: true },
    ],
    onSubmit: async ({ email, password }) => { await signIn(email.trim(), password); toast('Conectado'); },
  });
}

export async function render() {
  const [view, sub] = route();
  const p = session.profile;
  clear(root);
  const needsLogin = !p || (view === 'admin' && !isAdmin());
  const top = h('header', { class: 'top' },
    h('span', { class: 'brand' }, '🍧 La Pale · POS'),
    h('span', { class: 'spacer' }),
    syncChip(),
    p && h('span', { class: 'chip', style: { background: p.color, color: '#fff' } }, p.name),
    p && h('button', { class: 'btn small', onClick: () => logout() }, 'Cambiar perfil'),
  );
  root.append(top);

  if (needsLogin) return renderPicker();

  const tabs = [['venta', 'Vender'], ['fabricar', 'Fabricar'], ...(isAdmin() ? ADMIN_TABS.map(([k, l]) => [`admin/${k}`, l]) : [])];
  const current = view === 'admin' ? `admin/${sub ?? 'resumen'}` : view;
  root.append(h('nav', { class: 'tabs' }, tabs.map(([k, l]) => h('a', { href: `#/${k}`, class: k === current ? 'on' : '' }, l))));
  const main = h('main');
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
  const main = h('main', {},
    h('h1', {}, '¿Quién está vendiendo?'),
    h('p', { class: 'muted' }, 'Toca tu nombre para empezar.'),
    cloudConfigured && !(await signedIn()) && h('div', { class: 'banner' },
      'La nube no está conectada: todo se guarda en este dispositivo. ',
      h('button', { class: 'btn small', onClick: cloudLogin }, 'Conectar ahora')),
    h('div', { class: 'picker' }, profiles.map((p) =>
      h('button', { class: 'profile', onClick: () => pickProfile(p) },
        h('span', { class: 'avatar', style: { background: p.color } }, p.name.replace(/^\W+/u, '').charAt(0).toUpperCase()),
        p.name,
        p.kind === KIND.OWNER_ADMIN && h('small', {}, '🔒 con contraseña')))));
  root.append(main);
}

export function start() {
  onSyncStatus((s) => {
    const changed = s.state !== syncInfo.state || s.pending !== syncInfo.pending;
    syncInfo = s;
    if (changed && root.firstChild) {
      const old = root.querySelector('.top .chip');
      const next = syncChip();
      old?.replaceWith(next);
    }
  });
  window.addEventListener('hashchange', render);
  // Al abrir o recargar la app nadie ha elegido perfil: se empieza siempre en el selector.
  history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  render();
}
