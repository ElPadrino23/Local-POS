import { all, get, put, uuid } from '../db.js';
import { round2, round3 } from '../util.js';

export const KIND = { EMPLOYEE: 'employee', OWNER_SALES: 'owner_sales', OWNER_ADMIN: 'owner_admin' };

const COLORS = ['#c22a62', '#a65a00', '#0f7b72', '#5b45d1', '#1f66ad', '#1b7a42'];
export const profileColor = (i) => COLORS[i % COLORS.length];

/** Crea perfiles iniciales la primera vez que se abre la app. */
export async function seedIfEmpty() {
  if ((await all('profiles')).length) return;
  await put('profiles', { name: 'Dueña · Ventas', kind: KIND.OWNER_SALES, color: '#c22a62', active: true });
  await put('profiles', { name: 'Dueña · Admin', kind: KIND.OWNER_ADMIN, color: '#5b45d1', active: true });
  await put('profiles', { name: 'Empleado 1', kind: KIND.EMPLOYEE, color: '#0f7b72', active: true });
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

/** Colores de la primera versión (poco contraste) → equivalentes accesibles. Solo toca los que sigan en el color viejo. */
const OLD_COLORS = { '#e85d8a': '#c22a62', '#f0a030': '#a65a00', '#3aaea3': '#0f7b72', '#7a6ff0': '#5b45d1', '#4b9be0': '#1f66ad', '#8bc34a': '#1b7a42' };
export async function migrateProfileColors() {
  for (const p of await all('profiles')) {
    const next = OLD_COLORS[String(p.color).toLowerCase()];
    if (next) await put('profiles', { ...p, color: next });
  }
}

// --- productos ---
// recipe: [{ ingredient_id, qty }]  (cantidad de insumo por cada unidad fabricada)
export async function listProducts({ includeInactive = false } = {}) {
  const rows = await all('products');
  return rows
    .filter((p) => includeInactive || p.active)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name, 'es'));
}

export async function saveProduct({ id, name, price, category = '', variant = '', recipe = [], track_stock = true, active = true }) {
  name = String(name ?? '').trim();
  if (!name) throw new Error('El nombre es obligatorio');
  price = round2(price);
  if (!(price >= 0)) throw new Error('Precio inválido');
  const clean = recipe
    .filter((r) => r.ingredient_id && Number(r.qty) > 0)
    .map((r) => ({ ingredient_id: r.ingredient_id, qty: round3(r.qty) }));
  const prev = id ? await get('products', id) : null;
  return put('products', {
    ...(prev ?? {}), id, name, price, category: String(category ?? '').trim(), variant: String(variant ?? '').trim(),
    recipe: clean, track_stock: !!track_stock, active,
  });
}

/**
 * Catálogo inicial de La Pale: [nombre, precio, categoría, variante].
 * En la pantalla de venta se elige la categoría y luego la variante (tamaño / tipo).
 */
export const STARTER_PRODUCTS = [
  ['Agua chica', 25, 'Aguas', 'Chica'], ['Agua grande', 40, 'Aguas', 'Grande'],
  ['Paleta de agua', 20, 'Paletas de agua', 'Chica'], ['Paleta de agua grande', 30, 'Paletas de agua', 'Grande'],
  ['Paleta de leche (veladora)', 10, 'Paletas de leche', 'Veladora'], ['Paleta de leche mediana', 25, 'Paletas de leche', 'Mediana'], ['Paleta de leche grande', 40, 'Paletas de leche', 'Grande'],
  ['Paleta mini', 2, 'Paletas mini', ''],
  ['Trolles', 25, 'Trolles', 'Normal'], ['Trolles preparados', 30, 'Trolles', 'Preparado'],
  ['Palomitas', 10, 'Palomitas', 'Normal'], ['Palomitas preparadas', 15, 'Palomitas', 'Preparadas'],
  ['Hielos', 5, 'Hielos', ''],
  ['Banana split', 45, 'Banana split', ''],
  ['Sandwich', 45, 'Sandwiches', ''],
];

/** Crea los productos del catálogo inicial que aún no existan (por nombre). Devuelve cuántos creó. */
export async function loadStarterCatalog() {
  const have = new Set((await all('products')).map((p) => p.name.trim().toLowerCase()));
  let n = 0;
  for (const [name, price, category, variant] of STARTER_PRODUCTS) {
    if (have.has(name.toLowerCase())) continue;
    await saveProduct({ name, price, category, variant, track_stock: false });
    n++;
  }
  return n;
}

/** Productos cargados antes de existir las categorías: se les asigna la que les toca (una sola vez). */
export async function migrateStarterCategories() {
  const byName = new Map(STARTER_PRODUCTS.map(([name, , category, variant]) => [name.toLowerCase(), { category, variant }]));
  for (const p of await all('products')) {
    if (p.category != null) continue;
    const m = byName.get(p.name.trim().toLowerCase()) ?? { category: '', variant: '' };
    await saveProduct({ ...p, category: m.category, variant: m.variant });
  }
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
