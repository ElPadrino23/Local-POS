// Sincronización con Supabase. La app funciona 100% sin esto; si no hay credenciales o internet,
// los cambios esperan en la bandeja de salida y se suben cuando se pueda.
import { createClient } from '@supabase/supabase-js';
import { TABLES, all, bulkPutNoSync, clearAll, onLocalChange, outboxAll, outboxCount, outboxRemove } from './db.js';

const URL = import.meta.env?.VITE_SUPABASE_URL?.trim();
const KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY?.trim();
export const cloudConfigured = Boolean(URL && KEY);

const supabase = cloudConfigured
  ? createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

const status = { state: cloudConfigured ? 'idle' : 'off', pending: 0, message: '' };
const subs = new Set();
const emit = () => subs.forEach((fn) => fn({ ...status }));
export function onSyncStatus(fn) {
  subs.add(fn);
  fn({ ...status });
  return () => subs.delete(fn);
}
const set = (patch) => { Object.assign(status, patch); emit(); };

export async function signedIn() {
  if (!supabase) return false;
  const { data } = await supabase.auth.getSession();
  return !!data.session;
}
export async function signIn(email, password) {
  if (!supabase) throw new Error('Falta configurar Supabase (.env.local)');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos' : error.message);
  await restoreIfEmpty();
  syncNow();
}
export async function signOut() {
  await supabase?.auth.signOut();
  set({ state: 'idle', message: '' });
}

let running = false;
export async function syncNow() {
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
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order('created_at').range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
export const restoreIfEmpty = () => (supabase ? restoreFrom(fetchAllRows) : false);

// PostgREST devuelve numeric como número en JSON; esto solo es un seguro por si llega como texto.
const NUMERIC = ['price', 'min_stock', 'total', 'received', 'change', 'amount', 'qty', 'opening', 'ins', 'outs', 'expected', 'counted', 'difference'];
function numify(row) {
  for (const k of NUMERIC) if (typeof row[k] === 'string') row[k] = Number(row[k]);
  // Normaliza fechas al mismo formato que usa la app (comparables como texto).
  for (const k of ['created_at', 'updated_at', 'period_start']) if (row[k]) row[k] = new Date(row[k]).toISOString();
  return row;
}

export function startSync() {
  if (!supabase) return;
  onLocalChange(() => setTimeout(syncNow, 300));
  window.addEventListener('online', syncNow);
  window.addEventListener('offline', () => syncNow());
  setInterval(syncNow, 30_000);
  syncNow();
}
