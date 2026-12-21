import { all, byIndex, inRange } from '../db.js';
import { dayKey, round2, round3 } from '../util.js';

/** Rango [from, to) en ISO para día / semana (lun-dom) / mes que contiene `date`. */
export function rangeFor(kind, date = new Date()) {
  const d = new Date(date);
  let start;
  let end;
  if (kind === 'day') {
    start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  } else if (kind === 'week') {
    const back = (d.getDay() + 6) % 7; // lunes = 0
    start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  } else if (kind === 'month') {
    start = new Date(d.getFullYear(), d.getMonth(), 1);
    end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  } else throw new Error('Rango inválido');
  return { kind, from: start.toISOString(), to: end.toISOString(), start, end };
}

/** Mueve el rango hacia atrás/adelante (steps = -1, +1). */
export function shiftRange(kind, date, steps) {
  const d = new Date(date);
  if (kind === 'day') d.setDate(d.getDate() + steps);
  else if (kind === 'week') d.setDate(d.getDate() + 7 * steps);
  else d.setMonth(d.getMonth() + steps, 1);
  return d;
}

export function rangeLabel(r) {
  const f = (x, o) => x.toLocaleDateString('es-MX', o);
  const last = new Date(r.end.getTime() - 1);
  if (r.kind === 'day') return f(r.start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (r.kind === 'month') return f(r.start, { month: 'long', year: 'numeric' });
  return `${f(r.start, { day: 'numeric', month: 'short' })} – ${f(last, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/**
 * Resumen de un periodo: ventas, dinero que entró y salió, qué se fabricó y qué materia prima se usó.
 * Las ventas/movimientos cancelados no cuentan.
 */
export async function summarize(from, to) {
  const [sales, movsAll, prods, stock, products, ingredients, profiles] = await Promise.all([
    inRange('sales', from, to),
    inRange('movements', from, to),
    inRange('productions', from, to),
    inRange('stock_moves', from, to),
    all('products'),
    all('ingredients'),
    all('profiles'),
  ]);
  const movements = movsAll.filter((m) => !m.voided).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const okSales = sales.filter((s) => !s.voided);

  // ventas por producto
  const byProd = new Map();
  for (const s of okSales) {
    for (const it of await byIndex('sale_items', 'sale_id', s.id)) {
      const row = byProd.get(it.product_id) ?? { name: it.name, qty: 0, total: 0 };
      row.qty += it.qty;
      row.total = round2(row.total + it.price * it.qty);
      byProd.set(it.product_id, row);
    }
  }

  // dinero
  const byCategory = {};
  const perDayMap = new Map();
  let ins = 0;
  let outs = 0;
  for (const m of movements) {
    const c = (byCategory[m.category] ??= { in: 0, out: 0 });
    const day = perDayMap.get(dayKey(m.created_at)) ?? { day: dayKey(m.created_at), ins: 0, outs: 0 };
    if (m.type === 'in') {
      ins += m.amount; c.in = round2(c.in + m.amount); day.ins = round2(day.ins + m.amount);
    } else {
      outs += m.amount; c.out = round2(c.out + m.amount); day.outs = round2(day.outs + m.amount);
    }
    perDayMap.set(day.day, day);
  }

  // fabricación
  const producedMap = new Map();
  for (const p of prods) producedMap.set(p.product_id, { name: p.product_name, qty: (producedMap.get(p.product_id)?.qty ?? 0) + p.qty });
  const ingName = new Map(ingredients.map((i) => [i.id, i]));
  const usedMap = new Map();
  for (const m of stock) {
    if (m.item_type !== 'ingredient' || m.reason !== 'produccion') continue;
    const ing = ingName.get(m.item_id);
    const row = usedMap.get(m.item_id) ?? { name: ing?.name ?? '(borrado)', unit: ing?.unit ?? '', qty: 0 };
    row.qty = round3(row.qty - m.qty);
    usedMap.set(m.item_id, row);
  }
  void products;

  // ventas por persona
  const pname = new Map(profiles.map((x) => [x.id, x.name]));
  const byPerson = new Map();
  for (const sale of okSales) {
    const row = byPerson.get(sale.profile_id) ?? { name: pname.get(sale.profile_id) ?? '(sin perfil)', count: 0, total: 0 };
    row.count += 1;
    row.total = round2(row.total + sale.total);
    byPerson.set(sale.profile_id, row);
  }

  return {
    from,
    to,
    sales: {
      count: okSales.length,
      total: round2(okSales.reduce((s, x) => s + x.total, 0)),
      voided: sales.length - okSales.length,
      byProduct: [...byProd.values()].sort((a, b) => b.qty - a.qty),
      byPerson: [...byPerson.values()].sort((a, b) => b.total - a.total),
    },
    ins: round2(ins),
    outs: round2(outs),
    net: round2(ins - outs),
    byCategory,
    produced: [...producedMap.values()].sort((a, b) => b.qty - a.qty),
    used: [...usedMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    perDay: [...perDayMap.values()].sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({ ...d, net: round2(d.ins - d.outs) })),
    movements,
  };
}
