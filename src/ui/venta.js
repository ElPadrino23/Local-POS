import { h, clear, modal, toast, confirmModal } from './dom.js';
import { session } from './session.js';
import { askOwnerPassword } from './session.js';
import { listProducts } from '../services/catalog.js';
import { stockMap } from '../services/inventory.js';
import { createSale, salesBetween, voidSale } from '../services/sales.js';
import { rangeFor } from '../services/reports.js';
import { money, moneyShort, fmtTime, round2 } from '../util.js';

// Todos con contraste >= 4.5:1 contra texto blanco (WCAG AA).
const COLORS = ['#c22a62', '#0f7b72', '#a65a00', '#5b45d1', '#1f66ad', '#1b7a42', '#7a479f', '#4f5d6b', '#0e6e8c'];
const EMOJI = [['paletas de agua', '🍧'], ['paletas de leche', '🍦'], ['paleta', '🍭'], ['agua', '💧'], ['trolles', '🍬'], ['palomita', '🍿'], ['hielo', '🧊'], ['banana', '🍌'], ['sandwich', '🥪']];
const emojiFor = (c) => EMOJI.find(([k]) => c.toLowerCase().includes(k))?.[1] ?? '🍨';
let openCat = null; // categoría abierta (null = lista de categorías)
// Una venta en curso por cada sesión abierta: perfil -> (product_id -> cantidad)
const carts = new Map();
const cartFor = (profileId) => carts.get(profileId) ?? carts.set(profileId, new Map()).get(profileId);
export const cartCount = (profileId) => [...(carts.get(profileId)?.values() ?? [])].reduce((a, b) => a + b, 0);
export const discardCart = (profileId) => carts.delete(profileId);
const notifyCart = () => window.dispatchEvent(new Event('cart-change'));

export async function renderVenta(main) {
  const cart = cartFor(session.profile.id);
  openCat = null;
  const [products, stock] = await Promise.all([listProducts(), stockMap()]);
  const byId = new Map(products.map((p) => [p.id, p]));
  // Agrupa por categoría (un producto sin categoría es su propia categoría). Dentro, del más barato al más caro.
  const groups = new Map();
  for (const p of products) {
    const c = (p.category || p.name).trim();
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(p);
  }
  groups.forEach((l) => l.sort((a, b) => a.price - b.price));
  const catNames = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  const colorOf = (c) => COLORS[catNames.indexOf(c) % COLORS.length];
  if (!groups.has(openCat)) openCat = null;
  const productsEl = h('div');
  const cartEl = h('section', { class: 'card cart', 'aria-label': 'Venta actual' });

  const totalOf = () => round2([...cart].reduce((s, [id, q]) => s + (byId.get(id)?.price ?? 0) * q, 0));

  const add = (p) => { cart.set(p.id, (cart.get(p.id) ?? 0) + 1); openCat = null; drawCart(); drawProducts(); };
  const inCart = (list) => list.reduce((n, p) => n + (cart.get(p.id) ?? 0), 0);

  function drawProducts() {
    clear(productsEl);
    if (!products.length) {
      productsEl.append(h('p', { class: 'empty' }, 'Aún no hay productos. Entra al perfil de Admin > Productos para crearlos.'));
      return;
    }
    if (openCat) {
      const list = groups.get(openCat);
      productsEl.append(
        h('div', { class: 'cat-head' }, h('button', { class: 'btn', onClick: () => { openCat = null; drawProducts(); } }, '‹ Categorías'), h('h2', {}, h('span', { 'aria-hidden': 'true' }, `${emojiFor(openCat)} `), openCat)),
        h('div', { class: 'products' }, list.map((p) => {
          const left = stock[p.id] ?? 0;
          return h('button', { class: 'product', style: { background: colorOf(openCat) }, 'aria-label': `${p.variant || p.name}, ${money(p.price)}. Agregar a la venta`, onClick: () => add(p) },
            cart.get(p.id) && h('span', { class: 'badge' }, cart.get(p.id)),
            // Nombre de la variante (si tiene) pequeño arriba y el precio siempre grande: todos los botones se leen igual.
            p.variant ? h('span', { class: 'vname' }, p.variant) : null,
            h('span', { class: 'vprice' }, moneyShort(p.price)),
            p.track_stock && h('span', { class: 'stock' }, left > 0 ? `${left} disp.` : 'sin existencia'));
        })));
      return;
    }
    productsEl.append(h('div', { class: 'products' }, catNames.map((c) => {
      const list = groups.get(c);
      const prices = list.map((p) => p.price);
      const lo = Math.min(...prices);
      const hi = Math.max(...prices);
      const n = inCart(list);
      const priceText = lo === hi ? money(lo) : `de ${money(lo)} a ${money(hi)}`;
      return h('button', { class: 'product cat', style: { background: colorOf(c) }, 'aria-label': `${c}, ${priceText}${list.length > 1 ? `, ${list.length} opciones` : '. Agregar a la venta'}${n ? `, ${n} en la venta` : ''}`, onClick: () => (list.length === 1 ? add(list[0]) : (openCat = c, drawProducts())) },
        n > 0 && h('span', { class: 'badge' }, n),
        h('span', { class: 'emoji', 'aria-hidden': 'true' }, emojiFor(c)),
        h('span', {}, c),
        h('span', { class: 'price' }, lo === hi ? moneyShort(lo) : `${moneyShort(lo)} – ${moneyShort(hi)}`),
        list.length > 1 && h('span', { class: 'stock' }, `${list.length} opciones ›`));
    })));
  }

  function drawCart() {
    notifyCart();
    clear(cartEl);
    const lines = [...cart].filter(([id]) => byId.has(id));
    cartEl.append(h('h2', { class: 'sec' }, 'Venta actual'));
    if (!lines.length) cartEl.append(h('p', { class: 'empty' }, 'Toca un producto para agregarlo'));
    for (const [id, q] of lines) {
      const p = byId.get(id);
      cartEl.append(h('div', { class: 'cart-line' },
        h('div', {}, h('b', {}, p.name), h('div', { class: 'muted' }, `${money(p.price)} c/u`)),
        h('div', { class: 'qty' },
          h('button', { 'aria-label': `Quitar una pieza de ${p.name}`, onClick: () => { q > 1 ? cart.set(id, q - 1) : cart.delete(id); drawCart(); drawProducts(); } }, '−'),
          h('b', { 'aria-label': `${q} piezas` }, q),
          h('button', { 'aria-label': `Agregar una pieza de ${p.name}`, onClick: () => { cart.set(id, q + 1); drawCart(); drawProducts(); } }, '+')),
        h('b', { class: 'right' }, money(p.price * q))));
    }
    cartEl.append(
      h('div', { class: 'row between', style: { marginTop: '.8rem' } }, h('span', {}, 'Total'), h('span', { class: 'total', role: 'status', 'aria-live': 'polite', 'aria-label': `Total ${money(totalOf())}` }, money(totalOf()))),
      h('div', { class: 'row', style: { marginTop: '.6rem' } },
        h('button', { class: 'btn primary', style: { flex: 1 }, disabled: !lines.length, onClick: () => charge(lines) }, 'Cobrar'),
        h('button', { class: 'btn', disabled: !lines.length, onClick: () => { cart.clear(); drawCart(); drawProducts(); } }, 'Vaciar')),
      h('button', { class: 'btn small', style: { marginTop: '.8rem' }, onClick: showToday }, 'Ventas de hoy'),
    );
  }

  function charge(lines) {
    const total = totalOf();
    const m = modal({ title: 'Cobrar' });
    const recv = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: '0.5', placeholder: 'Con cuánto paga' });
    const change = h('div', { class: 'change', role: 'status', 'aria-live': 'polite' }, money(0));
    const err = h('p', { class: 'form-error', role: 'alert' });
    const ok = h('button', { class: 'btn primary', onClick: confirm }, 'Confirmar venta');
    const update = () => {
      const v = recv.value === '' ? total : Number(recv.value);
      change.textContent = v >= total ? `Cambio: ${money(round2(v - total))}` : `Faltan ${money(round2(total - v))}`;
      change.style.color = v >= total ? '' : 'var(--red)';
    };
    recv.addEventListener('input', update);
    recv.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } });
    async function confirm() {
      if (ok.disabled) return;
      ok.disabled = true;
      try {
        const received = recv.value === '' ? total : Number(recv.value);
        const sale = await createSale({ profile_id: session.profile.id, items: lines.map(([product_id, qty]) => ({ product_id, qty })), received });
        cart.clear();
        m.close();
        toast(sale.change > 0 ? `Cambio: ${money(sale.change)}` : 'Venta registrada ✓', sale.change > 0 ? 'big' : 'ok');
        await refresh();
      } catch (e) { err.textContent = e.message; ok.disabled = false; }
    }
    m.body.append(
      h('div', { class: 'total' }, money(total)),
      h('div', { class: 'quick' }, [['Exacto', total], ...[20, 50, 100, 200, 500].filter((n) => n >= total).map((n) => [money(n), n])].map(([l, v]) =>
        h('button', { class: 'btn small', onClick: () => { recv.value = v; update(); } }, l))),
      h('label', { class: 'field' }, h('span', {}, 'Recibido (vacío = exacto)'), recv),
      change, err,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onClick: () => m.close() }, 'Cancelar'), ok));
    update();
    recv.focus();
  }

  async function showToday() {
    const r = rangeFor('day');
    const m = modal({ title: 'Ventas de hoy', wide: true });
    async function draw() {
      const sales = await salesBetween(r.from, r.to);
      clear(m.body);
      const valid = sales.filter((s) => !s.voided);
      m.body.append(
        h('p', {}, `${valid.length} ventas · `, h('b', {}, money(round2(valid.reduce((s, x) => s + x.total, 0))))),
        sales.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Hora'), h('th', {}, 'Detalle'), h('th', { class: 'num' }, 'Total'), h('th', {}, h('span', { class: 'sr-only' }, 'Acciones')))),
          h('tbody', {}, sales.map((s) => h('tr', {},
            h('td', {}, fmtTime(s.created_at)),
            h('td', {}, s.items.map((i) => `${i.qty}× ${i.name}`).join(', '), s.voided && h('span', { class: 'tag red' }, 'cancelada')),
            h('td', { class: 'num' }, money(s.total)),
            h('td', {}, !s.voided && h('button', { class: 'btn small', onClick: () => cancel(s) }, 'Cancelar')))))) : h('p', { class: 'empty' }, 'Todavía no hay ventas hoy'));
    }
    async function cancel(s) {
      if (!(await confirmModal(`¿Cancelar la venta de ${money(s.total)}? Regresa el producto al inventario y sale de los totales.`, 'Cancelar venta', true))) return;
      if (!(await askOwnerPassword('Contraseña de la dueña para cancelar'))) return;
      try { await voidSale({ sale_id: s.id, profile_id: session.profile.id }); toast('Venta cancelada'); await draw(); await refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
    await draw();
  }

  async function refresh() {
    Object.assign(stock, await stockMap());
    drawProducts();
    drawCart();
  }

  drawProducts();
  drawCart();
  main.append(h('div', { class: 'pos-layout' }, productsEl, cartEl));
}
