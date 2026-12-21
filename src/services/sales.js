import { all, byIndex, commit, get, inRange } from '../db.js';
import { round2 } from '../util.js';

/**
 * items: [{ product_id, qty }]  → el precio y nombre se toman del catálogo.
 * Registra venta + renglones + entrada de dinero + salida de producto terminado, todo junto.
 */
export async function createSale({ profile_id, items, received }) {
  if (!items?.length) throw new Error('La venta está vacía');
  const saleId = crypto.randomUUID();
  const ops = [];
  const lines = [];
  let total = 0;
  for (const it of items) {
    const p = await get('products', it.product_id);
    if (!p) throw new Error('Producto no encontrado');
    const qty = Math.round(it.qty);
    if (!(qty > 0)) continue;
    total = round2(total + p.price * qty);
    lines.push({ sale_id: saleId, product_id: p.id, name: p.name, price: p.price, qty });
    if (p.track_stock) {
      ops.push(['stock_moves', { item_type: 'product', item_id: p.id, qty: -qty, reason: 'venta', ref_id: saleId, profile_id }]);
    }
  }
  if (!lines.length) throw new Error('La venta está vacía');
  received = received == null || received === '' ? total : round2(received);
  if (received < total) throw new Error('El pago recibido es menor al total');
  const sale = { id: saleId, profile_id, total, received, change: round2(received - total), voided: false };
  return commitSale(sale, lines, ops);
}

async function commitSale(sale, lines, stockOps) {
  const ops = [
    ['sales', sale],
    ...lines.map((l) => ['sale_items', l]),
    ['movements', { type: 'in', category: 'venta', concept: `Venta (${lines.reduce((s, l) => s + l.qty, 0)} pzas)`, amount: sale.total, profile_id: sale.profile_id, ref_id: sale.id }],
    ...stockOps,
  ];
  await commit(ops);
  return sale;
}

/** Cancela una venta: la marca anulada (sale de los totales) y regresa el producto al inventario. */
export async function voidSale({ sale_id, profile_id }) {
  const sale = await get('sales', sale_id);
  if (!sale || sale.voided) throw new Error('La venta no existe o ya está cancelada');
  const items = await byIndex('sale_items', 'sale_id', sale_id);
  const movs = (await all('movements')).filter((m) => m.ref_id === sale_id);
  const products = new Map((await all('products')).map((p) => [p.id, p]));
  const ops = [['sales', { ...sale, voided: true }], ...movs.map((m) => ['movements', { ...m, voided: true }])];
  for (const it of items) {
    if (products.get(it.product_id)?.track_stock) {
      ops.push(['stock_moves', { item_type: 'product', item_id: it.product_id, qty: it.qty, reason: 'cancelacion', ref_id: sale_id, profile_id }]);
    }
  }
  await commit(ops);
}

export async function salesBetween(from, to) {
  const sales = (await inRange('sales', from, to)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const s of sales) s.items = await byIndex('sale_items', 'sale_id', s.id);
  return sales;
}
