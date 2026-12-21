import { all, commit, get, inRange, put } from '../db.js';
import { round2 } from '../util.js';
import { summarize } from './reports.js';

export const CATEGORIES_OUT = [
  ['proveedor', 'Pago a proveedor'],
  ['compra_insumos', 'Compra de insumos'],
  ['sueldo', 'Sueldo / pago a empleado'],
  ['servicios', 'Servicios (luz, agua, gas...)'],
  ['mantenimiento', 'Mantenimiento'],
  ['retiro', 'Retiro de la dueña'],
  ['otro', 'Otro'],
];
export const CATEGORIES_IN = [
  ['venta', 'Venta'],
  ['ingreso_extra', 'Ingreso extra'],
  ['fondo', 'Fondo de caja'],
  ['otro', 'Otro'],
];
export const categoryLabel = (c) => [...CATEGORIES_OUT, ...CATEGORIES_IN].find(([k]) => k === c)?.[1] ?? c;

/** Entrada o salida manual de dinero (no ventas). */
export async function addMovement({ type, category, concept, amount, profile_id }) {
  amount = round2(amount);
  if (!['in', 'out'].includes(type)) throw new Error('Tipo inválido');
  if (!(amount > 0)) throw new Error('El monto debe ser mayor a 0');
  concept = String(concept ?? '').trim();
  if (!concept) throw new Error('Escribe un concepto');
  return put('movements', { type, category: category || 'otro', concept, amount, profile_id, voided: false });
}

export async function lastCut() {
  const cuts = (await all('cash_cuts')).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return cuts[0] ?? null;
}

export async function getInitialFund() {
  return Number((await get('settings', 'initial_fund'))?.value ?? 0);
}
export async function setInitialFund(n) {
  await put('settings', { id: 'initial_fund', value: round2(n) });
}

/** Estado de la caja desde el último corte: fondo + entradas − salidas. */
export async function currentPeriod(now = new Date().toISOString()) {
  const last = await lastCut();
  const since = last?.created_at ?? '0000';
  const opening = last ? last.counted : await getInitialFund();
  const movs = (await inRange('movements', since, '9999')).filter((m) => m.created_at > since && !m.voided && m.created_at <= now);
  const ins = round2(movs.filter((m) => m.type === 'in').reduce((s, m) => s + m.amount, 0));
  const outs = round2(movs.filter((m) => m.type === 'out').reduce((s, m) => s + m.amount, 0));
  return { since: last?.created_at ?? null, opening, ins, outs, expected: round2(opening + ins - outs), movements: movs };
}

/** Corte de caja: compara lo esperado contra el efectivo contado y lo deja guardado. */
export async function closeCut({ counted, profile_id, note = '' }) {
  counted = round2(counted);
  if (!(counted >= 0)) throw new Error('Cuenta el efectivo en caja e ingrésalo');
  const now = new Date().toISOString();
  const p = await currentPeriod(now);
  const summary = await summarize(p.since ?? '0000', now);
  return put('cash_cuts', {
    id: crypto.randomUUID(),
    created_at: now,
    period_start: p.since,
    opening: p.opening,
    ins: p.ins,
    outs: p.outs,
    expected: p.expected,
    counted,
    difference: round2(counted - p.expected),
    profile_id,
    note,
    summary: stripSummary(summary),
  });
}

// Guardamos un resumen compacto (sin listas largas) junto con el corte.
function stripSummary(s) {
  return {
    sales_count: s.sales.count,
    sales_total: s.sales.total,
    produced: s.produced,
    used: s.used,
    by_category: s.byCategory,
  };
}

export async function listCuts() {
  return (await all('cash_cuts')).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
