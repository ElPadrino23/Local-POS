import { TABLES, all, nowISO } from '../db.js';

/** Copia completa de los datos de la tienda en JSON (sin el hash de la contraseña). */
export async function backupJSON() {
  const tables = {};
  for (const t of TABLES) {
    const rows = await all(t);
    tables[t] = t === 'settings' ? rows.filter((r) => r.id !== 'owner_password') : rows;
  }
  return JSON.stringify({ app: 'local-pos', version: 1, exported_at: nowISO(), tables }, null, 1);
}
