// Base de datos local (IndexedDB). Toda escritura queda en la "bandeja de salida"
// (outbox) y se sube a Supabase cuando hay internet.
import { openDB, deleteDB } from 'idb';

// El orden importa: es el orden en que se sube a Supabase (dependencias primero).
export const TABLES = [
  'settings',
  'profiles',
  'products',
  'ingredients',
  'sales',
  'sale_items',
  'movements',
  'productions',
  'stock_moves',
  'cash_cuts',
];

const INDEXES = {
  sales: ['created_at'],
  sale_items: ['sale_id'],
  movements: ['created_at'],
  productions: ['created_at'],
  stock_moves: ['item_id', 'created_at'],
  cash_cuts: ['created_at'],
};

const DB_NAME = 'local-pos';
let dbPromise;
const listeners = new Set();

export function getDB() {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(db) {
      for (const t of TABLES) {
        const store = db.createObjectStore(t, { keyPath: 'id' });
        for (const idx of INDEXES[t] ?? []) store.createIndex(idx, idx);
      }
      db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
    },
  });
  return dbPromise;
}

/** Solo para pruebas: borra todo y reinicia la conexión. */
export async function resetDB() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = undefined;
  await deleteDB(DB_NAME);
}

export const uuid = () => crypto.randomUUID();
export const nowISO = () => new Date().toISOString();

/** Avisa a la interfaz que hubo cambios locales (para sincronizar / refrescar). */
export function onLocalChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Guarda varias filas de forma atómica: [[tabla, fila], ...].
 * Cada fila recibe updated_at y se agrega a la bandeja de salida.
 */
export async function commit(ops) {
  const db = await getDB();
  const tx = db.transaction([...new Set(ops.map(([t]) => t)), 'outbox'], 'readwrite');
  const stamp = nowISO();
  for (const [table, row] of ops) {
    row.id ??= uuid();
    row.updated_at = stamp;
    row.created_at ??= stamp;
    await tx.objectStore(table).put(row);
    await tx.objectStore('outbox').add({ table, row: { ...row } });
  }
  await tx.done;
  listeners.forEach((fn) => fn());
  return ops.map(([, row]) => row);
}

export const put = async (table, row) => (await commit([[table, row]]))[0];
export async function get(table, id) {
  return (await getDB()).get(table, id);
}
export async function all(table) {
  return (await getDB()).getAll(table);
}
export async function byIndex(table, index, key) {
  return (await getDB()).getAllFromIndex(table, index, key);
}
/** Filas con created_at en [from, to). Fechas ISO. */
export async function inRange(table, from, to, index = 'created_at') {
  return (await getDB()).getAllFromIndex(table, index, IDBKeyRange.bound(from, to, false, true));
}

// --- bandeja de salida ---
export async function outboxAll() {
  return (await getDB()).getAll('outbox');
}
export async function outboxCount() {
  return (await getDB()).count('outbox');
}
export async function outboxRemove(seqs) {
  const db = await getDB();
  const tx = db.transaction('outbox', 'readwrite');
  for (const s of seqs) tx.store.delete(s);
  await tx.done;
}
/** Guarda filas que vienen de la nube sin volver a subirlas. */
export async function bulkPutNoSync(table, rows) {
  const db = await getDB();
  const tx = db.transaction(table, 'readwrite');
  for (const r of rows) tx.store.put(r);
  await tx.done;
}

/** Vacía todas las tablas y la bandeja de salida (solo para restaurar desde la nube en un equipo nuevo). */
export async function clearAll() {
  const db = await getDB();
  const names = [...TABLES, 'outbox'];
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  await tx.done;
}
