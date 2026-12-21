import { all, inRange } from '../db.js';
import { categoryLabel } from './cash.js';

const esc = (v) => {
  if (v == null) return '';
  let s = typeof v === 'number' ? String(v) : String(v);
  // Evita que Excel ejecute fórmulas escritas por alguien en un concepto ("=...", "+...", "@...")
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV con BOM y CRLF para que Excel abra bien los acentos. */
export function toCSV(columns, rows) {
  const head = columns.map(([, label]) => esc(label)).join(',');
  const body = rows.map((r) => columns.map(([key]) => esc(typeof key === 'function' ? key(r) : r[key])).join(','));
  return '\ufeff' + [head, ...body].join('\r\n') + '\r\n';
}

const pad = (n) => String(n).padStart(2, '0');
const date = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const time = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

async function profileNames() {
  return new Map((await all('profiles')).map((p) => [p.id, p.name]));
}

/** Todo lo que entra y sale de dinero (incluye cancelados, marcados). */
export async function movementsCSV(from, to) {
  const names = await profileNames();
  const rows = (await inRange('movements', from, to)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return toCSV(
    [
      [(r) => date(r.created_at), 'Fecha'],
      [(r) => time(r.created_at), 'Hora'],
      [(r) => (r.type === 'in' ? 'Entrada' : 'Salida'), 'Tipo'],
      [(r) => categoryLabel(r.category), 'Categoría'],
      ['concept', 'Concepto'],
      ['amount', 'Monto'],
      [(r) => names.get(r.profile_id) ?? '', 'Registró'],
      [(r) => (r.voided ? 'Cancelado' : ''), 'Estado'],
    ],
    rows,
  );
}

export async function salesCSV(from, to) {
  const names = await profileNames();
  const sales = (await inRange('sales', from, to)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const items = await all('sale_items');
  const bySale = Map.groupBy(items, (i) => i.sale_id);
  const rows = sales.flatMap((s) =>
    (bySale.get(s.id) ?? []).map((i) => ({ s, i })),
  );
  return toCSV(
    [
      [({ s }) => date(s.created_at), 'Fecha'],
      [({ s }) => time(s.created_at), 'Hora'],
      [({ i }) => i.name, 'Producto'],
      [({ i }) => i.qty, 'Cantidad'],
      [({ i }) => i.price, 'Precio'],
      [({ i }) => Math.round(i.qty * i.price * 100) / 100, 'Importe'],
      [({ s }) => names.get(s.profile_id) ?? '', 'Vendió'],
      [({ s }) => (s.voided ? 'Cancelada' : ''), 'Estado'],
    ],
    rows,
  );
}

/** Fabricación + insumos usados + entradas/salidas de inventario. */
export async function stockCSV(from, to) {
  const names = await profileNames();
  const ing = new Map((await all('ingredients')).map((i) => [i.id, i]));
  const prod = new Map((await all('products')).map((p) => [p.id, p]));
  const rows = (await inRange('stock_moves', from, to)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const reasons = { compra: 'Compra', produccion: 'Fabricación', venta: 'Venta', cancelacion: 'Venta cancelada', ajuste: 'Ajuste' };
  return toCSV(
    [
      [(r) => date(r.created_at), 'Fecha'],
      [(r) => time(r.created_at), 'Hora'],
      [(r) => (r.item_type === 'ingredient' ? 'Insumo' : 'Producto'), 'Tipo'],
      [(r) => (r.item_type === 'ingredient' ? ing.get(r.item_id)?.name : prod.get(r.item_id)?.name) ?? '', 'Artículo'],
      [(r) => reasons[r.reason] ?? r.reason, 'Motivo'],
      ['qty', 'Cantidad (+entra / −sale)'],
      [(r) => (r.item_type === 'ingredient' ? ing.get(r.item_id)?.unit : 'pza') ?? '', 'Unidad'],
      [(r) => names.get(r.profile_id) ?? '', 'Registró'],
      ['note', 'Nota'],
    ],
    rows,
  );
}
