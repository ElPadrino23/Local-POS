// Sincronización con Supabase. La app funciona 100% sin esto; si no hay credenciales o internet,
// los cambios esperan en la bandeja de salida y se suben cuando se pueda.
import { createClient } from '@supabase/supabase-js';
import { TABLES, all, bulkPutNoSync, clearAll, onLocalChange, outboxAll, outboxCount, outboxRemove } from './db.js';

// La conexión se puede definir de dos formas (la primera tiene prioridad):
//  1) En la propia tablet: Conectar con la nube > pegar URL y llave (se guarda en este navegador).
//  2) Variables de compilación VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
const LS_KEY = 'lapale.cloud';

function readConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null');
    if (c?.url && c?.key) return c;
  } catch { /* configuración dañada: se ignora */ }
  const url = import.meta.env?.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env?.VITE_SUPABASE_ANON_KEY?.trim();
  return url && key ? { url, key } : null;
}

let client; // undefined = aún no creado
function getClient() {
  if (client === undefined) {
    const c = readConfig();
    client = c ? createClient(c.url, c.key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
  }
  return client;
}
export const isCloudConfigured = () => Boolean(getClient());
export const configSource = () => {
  try { if (JSON.parse(localStorage.getItem(LS_KEY) ?? 'null')?.url) return 'tablet'; } catch { /* nada */ }
  return isCloudConfigured() ? 'compilación' : null;
};

export function normalizeUrl(raw) {
  let u = String(raw ?? '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  if (!/^https:\/\/[^/\s]+\.[^/\s]+$/i.test(u)) throw new Error('La URL no parece válida. Debe verse como https://xxxx.supabase.co');
  return u;
}

/** Detecta llaves de servidor (secret / service_role) para no guardarlas nunca en la tablet. */
function isSecretKey(key) {
  if (/^sb_secret_/i.test(key)) return true;
  try {
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.role === 'service_role';
  } catch { return false; }
}

const friendly = (e) => {
  const m = e?.message ?? String(e);
  if (/invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos';
  if (/invalid api key|apikey/i.test(m)) return 'La llave no es válida. Copia la llave "anon" o "publishable" completa';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'No se pudo conectar. Revisa la URL y que haya internet';
  return m;
};

/** Primera conexión desde la tablet: prueba URL + llave + usuario y, si funcionan, los guarda. */
export async function connectCloud({ url, key, email, password }) {
  url = normalizeUrl(url);
  key = String(key ?? '').trim();
  if (!key) throw new Error('Falta la llave (anon / publishable)');
  if (isSecretKey(key)) throw new Error('Esa es una llave SECRETA y no debe usarse aquí. Usa la llave pública (anon o publishable).');
  const test = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  const { error } = await test.auth.signInWithPassword({ email: String(email).trim(), password });
  if (error) throw new Error(friendly(error));
  localStorage.setItem(LS_KEY, JSON.stringify({ url, key }));
  client = undefined; // se vuelve a crear con la nueva configuración (comparte la sesión guardada)
  set({ state: 'idle', message: '' });
  const restored = await restoreIfEmpty();
  syncNow();
  return { restored };
}

/** Olvida la URL/llave guardadas en la tablet y cierra la sesión (los datos locales no se borran). */
export async function forgetCloud() {
  try { await getClient()?.auth.signOut(); } catch { /* sin internet: igual se olvida */ }
  localStorage.removeItem(LS_KEY);
  client = undefined;
  set({ state: isCloudConfigured() ? 'idle' : 'off', message: '' });
}

const status = { state: isCloudConfigured() ? 'idle' : 'off', pending: 0, message: '' };
const subs = new Set();
const emit = () => subs.forEach((fn) => fn({ ...status }));
export function onSyncStatus(fn) {
  subs.add(fn);
  fn({ ...status });
  return () => subs.delete(fn);
}
const set = (patch) => { Object.assign(status, patch); emit(); };

export async function signedIn() {
  const c = getClient();
  if (!c) return false;
  const { data } = await c.auth.getSession();
  return !!data.session;
}
/** La URL y la llave ya están guardadas; solo se vuelve a iniciar sesión. */
export async function signIn(email, password) {
  const c = getClient();
  if (!c) throw new Error('Primero conecta la nube (URL y llave)');
  const { error } = await c.auth.signInWithPassword({ email: String(email).trim(), password });
  if (error) throw new Error(friendly(error));
  const restored = await restoreIfEmpty();
  syncNow();
  return { restored };
}
export async function signOut() {
  await getClient()?.auth.signOut();
  set({ state: 'idle', message: '' });
}

let running = false;
export async function syncNow() {
  const supabase = getClient();
  if (!supabase || running) return;
  const pending = await outboxCount();
  if (!(await signedIn())) return set({ state: 'idle', pending, message: 'Sin sesión en la nube' });
  if (!navigator.onLine) return set({ state: 'offline', pending });
  if (!pending) return set({ state: 'ok', pending: 0, message: '' });
  running = true;
  set({ state: 'syncing', pending });
  try {
    const entries = await outboxAll();
    for (const table of TABLES) {
      // Si una fila cambió varias veces, solo sube la última versión.
      const mine = entries.filter((e) => e.table === table);
      if (!mine.length) continue;
      const latest = new Map(mine.map((e) => [e.row.id, e.row]));
      const rows = [...latest.values()];
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await supabase.from(table).upsert(rows.slice(i, i + 200), { onConflict: 'id' });
        if (error) throw new Error(`${table}: ${error.message}`);
      }
      await outboxRemove(mine.map((e) => e.seq));
    }
    set({ state: 'ok', pending: await outboxCount(), message: '' });
  } catch (e) {
    set({ state: navigator.onLine ? 'error' : 'offline', pending: await outboxCount(), message: e.message });
  } finally {
    running = false;
  }
}

/**
 * Equipo nuevo: si aquí todavía no hay datos reales (solo los perfiles de ejemplo) y la nube ya tiene
 * perfiles, se reemplaza lo local por lo de la nube. `fetchRows(tabla)` devuelve todas las filas.
 */
export async function restoreFrom(fetchRows) {
  const real = await Promise.all(['products', 'ingredients', 'sales', 'movements'].map((t) => all(t)));
  if (real.some((r) => r.length)) return false; // ya hay trabajo local: no lo pisamos
  const cloudProfiles = await fetchRows('profiles');
  if (!cloudProfiles.length) return false; // la nube está vacía: lo local sube tal cual
  await clearAll();
  for (const table of TABLES) {
    const rows = table === 'profiles' ? cloudProfiles : await fetchRows(table);
    await bulkPutNoSync(table, rows.map(numify));
  }
  return true;
}

async function fetchAllRows(table) {
  const supabase = getClient();
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order('created_at').range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
export const restoreIfEmpty = () => (getClient() ? restoreFrom(fetchAllRows) : false);

// PostgREST devuelve numeric como número en JSON; esto solo es un seguro por si llega como texto.
const NUMERIC = ['price', 'min_stock', 'total', 'received', 'change', 'amount', 'qty', 'opening', 'ins', 'outs', 'expected', 'counted', 'difference'];
function numify(row) {
  for (const k of NUMERIC) if (typeof row[k] === 'string') row[k] = Number(row[k]);
  // Normaliza fechas al mismo formato que usa la app (comparables como texto).
  for (const k of ['created_at', 'updated_at', 'period_start']) if (row[k]) row[k] = new Date(row[k]).toISOString();
  return row;
}

export function startSync() {
  onLocalChange(() => setTimeout(syncNow, 300));
  window.addEventListener('online', syncNow);
  window.addEventListener('offline', () => syncNow());
  setInterval(syncNow, 30_000);
  syncNow();
}
