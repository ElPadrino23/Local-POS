import { all, get, put, uuid } from '../db.js';
import { round2, round3 } from '../util.js';

export const KIND = { EMPLOYEE: 'employee', OWNER_SALES: 'owner_sales', OWNER_ADMIN: 'owner_admin' };

const COLORS = ['#e85d8a', '#f0a030', '#3aaea3', '#7a6ff0', '#4b9be0', '#8bc34a'];
export const profileColor = (i) => COLORS[i % COLORS.length];

/** Crea perfiles iniciales la primera vez que se abre la app. */
export async function seedIfEmpty() {
  if ((await all('profiles')).length) return;
  await put('profiles', { name: 'Dueña · Ventas', kind: KIND.OWNER_SALES, color: '#e85d8a', active: true });
  await put('profiles', { name: 'Dueña · Admin', kind: KIND.OWNER_ADMIN, color: '#7a6ff0', active: true });
  await put('profiles', { name: 'Empleado 1', kind: KIND.EMPLOYEE, color: '#3aaea3', active: true });
}

// --- perfiles ---
export async function listProfiles({ includeInactive = false } = {}) {
  const rows = await all('profiles');
  return rows
    .filter((p) => includeInactive || p.active)
    .sort((a, b) => order(a) - order(b) || a.created_at.localeCompare(b.created_at));
}
const order = (p) => ({ [KIND.OWNER_SALES]: 0, [KIND.OWNER_ADMIN]: 1, [KIND.EMPLOYEE]: 2 })[p.kind] ?? 3;

export async function saveProfile({ id, name, color, kind = KIND.EMPLOYEE, active = true }) {
  name = String(name ?? '').trim();
  if (!name) throw new Error('El nombre es obligatorio');
  const prev = id ? await get('profiles', id) : null;
  return put('profiles', { ...(prev ?? {}), id, name, color, kind: prev?.kind ?? kind, active });
}

// --- productos ---
// recipe: [{ ingredient_id, qty }]  (cantidad de insumo por cada unidad fabricada)
export async function listProducts({ includeInactive = false } = {}) {
  const rows = await all('products');
  return rows
    .filter((p) => includeInactive || p.active)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name, 'es'));
}

export async function saveProduct({ id, name, price, recipe = [], track_stock = true, active = true }) {
  name = String(name ?? '').trim();
  if (!name) throw new Error('El nombre es obligatorio');
  price = round2(price);
  if (!(price >= 0)) throw new Error('Precio inválido');
  const clean = recipe
    .filter((r) => r.ingredient_id && Number(r.qty) > 0)
    .map((r) => ({ ingredient_id: r.ingredient_id, qty: round3(r.qty) }));
  const prev = id ? await get('products', id) : null;
  return put('products', { ...(prev ?? {}), id, name, price, recipe: clean, track_stock: !!track_stock, active });
}

/** Catálogo inicial de La Pale. Nombres pensados para que al ordenar alfabéticamente queden agrupados. */
export const STARTER_PRODUCTS = [
  ['Agua chica', 25], ['Agua grande', 40],
  ['Banana split', 45],
  ['Hielos', 5],
  ['Paleta de agua', 20], ['Paleta de agua grande', 30],
  ['Paleta de leche (veladora)', 10], ['Paleta de leche mediana', 25], ['Paleta de leche grande', 40],
  ['Paleta mini', 2],
  ['Palomitas', 10], ['Palomitas preparadas', 15],
  ['Sandwich', 45],
  ['Trolles', 25], ['Trolles preparados', 30],
];

/** Crea los productos del catálogo inicial que aún no existan (por nombre). Devuelve cuántos creó. */
export async function loadStarterCatalog() {
  const have = new Set((await all('products')).map((p) => p.name.trim().toLowerCase()));
  let n = 0;
  for (const [name, price] of STARTER_PRODUCTS) {
    if (have.has(name.toLowerCase())) continue;
    await saveProduct({ name, price, track_stock: false });
    n++;
  }
  return n;
}

// --- insumos (materia prima) ---
export async function listIngredients({ includeInactive = false } = {}) {
  const rows = await all('ingredients');
  return rows.filter((i) => includeInactive || i.active).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function saveIngredient({ id, name, unit, min_stock = 0, active = true }) {
  name = String(name ?? '').trim();
  if (!name) throw new Error('El nombre es obligatorio');
  const prev = id ? await get('ingredients', id) : null;
  return put('ingredients', {
    ...(prev ?? {}),
    id,
    name,
    unit: String(unit || 'pza').trim(),
    min_stock: round3(min_stock || 0),
    active,
  });
}

export const newId = uuid;
