import { all, byIndex, commit, get } from '../db.js';
import { round2, round3 } from '../util.js';

/** Existencia actual de cada artículo (insumo o producto): suma de sus movimientos. */
export async function stockMap() {
  const map = {};
  for (const m of await all('stock_moves')) map[m.item_id] = round3((map[m.item_id] ?? 0) + m.qty);
  return map;
}
export async function stockOf(itemId) {
  const rows = await byIndex('stock_moves', 'item_id', itemId);
  return round3(rows.reduce((s, m) => s + m.qty, 0));
}

/** Compra de materia prima: entra al inventario y sale dinero de la caja. */
export async function buyIngredient({ ingredient_id, qty, cost, profile_id, note = '' }) {
  qty = round3(qty);
  cost = round2(cost || 0);
  if (!(qty > 0)) throw new Error('La cantidad debe ser mayor a 0');
  const ing = await get('ingredients', ingredient_id);
  if (!ing) throw new Error('Insumo no encontrado');
  const ref = crypto.randomUUID();
  const ops = [
    ['stock_moves', { item_type: 'ingredient', item_id: ingredient_id, qty, reason: 'compra', ref_id: ref, profile_id, note }],
  ];
  if (cost > 0) {
    ops.push([
      'movements',
      { type: 'out', category: 'compra_insumos', concept: `Compra ${ing.name} (${qty} ${ing.unit})`, amount: cost, profile_id, ref_id: ref },
    ]);
  }
  await commit(ops);
}

/** Ajuste manual de existencia (merma, conteo físico). delta puede ser negativo. */
export async function adjustStock({ item_type, item_id, delta, reason = 'ajuste', profile_id, note = '' }) {
  delta = round3(delta);
  if (!delta) throw new Error('El ajuste no puede ser 0');
  await commit([['stock_moves', { item_type, item_id, qty: delta, reason, profile_id, note }]]);
}

/** Qué insumos requiere fabricar `qty` unidades y cuáles faltarían. */
export async function checkProduction(product_id, qty) {
  const product = await get('products', product_id);
  if (!product) throw new Error('Producto no encontrado');
  if (!product.recipe?.length) throw new Error(`"${product.name}" no tiene receta. Agrégala en Productos.`);
  const stock = await stockMap();
  const needs = [];
  for (const r of product.recipe) {
    const ing = await get('ingredients', r.ingredient_id);
    const need = round3(r.qty * qty);
    const have = stock[r.ingredient_id] ?? 0;
    needs.push({ ingredient: ing, need, have, missing: round3(Math.max(0, need - have)) });
  }
  return { product, needs, shortages: needs.filter((n) => n.missing > 0) };
}

/** Registra una fabricación: descuenta insumos y suma producto terminado. */
export async function produce({ product_id, qty, profile_id }) {
  qty = Math.round(Number(qty));
  if (!(qty > 0)) throw new Error('La cantidad debe ser mayor a 0');
  const { product, needs } = await checkProduction(product_id, qty);
  const prodId = crypto.randomUUID();
  const ops = [['productions', { id: prodId, product_id, product_name: product.name, qty, profile_id }]];
  for (const n of needs) {
    ops.push([
      'stock_moves',
      { item_type: 'ingredient', item_id: n.ingredient.id, qty: -n.need, reason: 'produccion', ref_id: prodId, profile_id },
    ]);
  }
  ops.push(['stock_moves', { item_type: 'product', item_id: product_id, qty, reason: 'produccion', ref_id: prodId, profile_id }]);
  await commit(ops);
}
