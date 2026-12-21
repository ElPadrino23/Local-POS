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
/** $25 en vez de $25.00 cuando no hay centavos (para botones compactos). */
export const moneyShort = (n) => (Number.isInteger(Number(n)) ? `$${Number(n).toLocaleString('es-MX')}` : money(n));

/** Blanco u oscuro, el que mejor contraste dé sobre `hex` (para texto sobre colores de perfil). */
export function textOn(hex) {
  const lum = (h) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? '')) return '#fff';
  const l = lum(hex);
  // luminancia de #251d2b ≈ 0.0145  →  (0.0145 + 0.05) = 0.0645
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0645 ? '#fff' : '#251d2b';
}
