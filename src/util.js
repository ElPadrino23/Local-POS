export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export const money = (n) => mxn.format(n || 0);
export const qtyFmt = (n) => new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 }).format(n || 0);

const pad = (n) => String(n).padStart(2, '0');
/** Fecha local YYYY-MM-DD de un ISO o Date. */
export function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}
export const fmtDateTime = (iso) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString('es-MX', { timeStyle: 'short' });
export const fmtDay = (d) =>
  new Date(d).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
