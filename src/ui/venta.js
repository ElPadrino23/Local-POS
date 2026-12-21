import { h, clear, modal, toast, confirmModal } from './dom.js';
import { session } from './session.js';
import { askOwnerPassword } from './session.js';
import { listProducts } from '../services/catalog.js';
import { stockMap } from '../services/inventory.js';
import { createSale, salesBetween, voidSale } from '../services/sales.js';
import { rangeFor } from '../services/reports.js';
import { money, fmtTime, round2 } from '../util.js';

const COLORS = ['#e85d8a', '#3aaea3', '#f0a030', '#7a6ff0', '#4b9be0', '#2f9e5f', '#d6455d', '#8e6bbf'];
const cart = new Map(); // product_id -> cantidad (sobrevive al cambiar de pantalla)

export async function renderVenta(main) {
  const [products, stock] = await Promise.all([listProducts(), stockMap()]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const productsEl = h('div', { class: 'products' });
  const cartEl = h('div', { class: 'card cart' });

  const totalOf = () => round2([...cart].reduce((s, [id, q]) => s + (byId.get(id)?.price ?? 0) * q, 0));

  function drawProducts() {
    clear(productsEl);
    if (!products.length) {
      productsEl.append(h('p', { class: 'empty' }, 'Aún no hay productos. Entra al perfil de Admin > Productos para crearlos.'));
    }
    products.forEach((p, i) => {
      const left = stock[p.id] ?? 0;
      productsEl.append(h('button', { class: 'product', style: { background: COLORS[i % COLORS.length] }, onClick: () => { cart.set(p.id, (cart.get(p.id) ?? 0) + 1); drawCart(); drawProducts(); } },
        cart.get(p.id) && h('span', { class: 'badge' }, cart.get(p.id)),
        h('span', {}, p.name),
        h('span', { class: 'price' }, money(p.price)),
        p.track_stock && h('span', { class: 'stock' }, left > 0 ? `${left} disp.` : 'sin existencia')));
    });
  }

  function drawCart() {
    clear(cartEl);
    const lines = [...cart].filter(([id]) => byId.has(id));
    cartEl.append(h('h3', {}, 'Venta actual'));
    if (!lines.length) cartEl.append(h('p', { class: 'empty' }, 'Toca un producto para agregarlo'));
    for (const [id, q] of lines) {
      const p = byId.get(id);
      cartEl.append(h('div', { class: 'cart-line' },
        h('div', {}, h('b', {}, p.name), h('div', { class: 'muted' }, `${money(p.price)} c/u`)),
        h('div', { class: 'qty' },
          h('button', { 'aria-label': 'Quitar uno', onClick: () => { q > 1 ? cart.set(id, q - 1) : cart.delete(id); drawCart(); drawProducts(); } }, '−'),
          h('b', {}, q),
          h('button', { 'aria-label': 'Agregar uno', onClick: () => { cart.set(id, q + 1); drawCart(); drawProducts(); } }, '+')),
        h('b', { class: 'right' }, money(p.price * q))));
    }
    cartEl.append(
      h('div', { class: 'row between', style: { marginTop: '.8rem' } }, h('span', {}, 'Total'), h('span', { class: 'total' }, money(totalOf()))),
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
    const change = h('div', { class: 'change' }, money(0));
    const err = h('p', { class: 'form-error' });
    const ok = h('button', { class: 'btn primary', onClick: confirm }, 'Confirmar venta');
    const update = () => {
      const v = recv.value === '' ? total : Number(recv.value);
      change.textContent = v >= total ? `Cambio: ${money(round2(v - total))}` : `Faltan ${money(round2(total - v))}`;
      change.style.color = v >= total ? '' : 'var(--red)';
    };
    recv.addEventListener('input', update);
    async function confirm() {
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
        sales.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Hora'), h('th', {}, 'Detalle'), h('th', { class: 'num' }, 'Total'), h('th', {}))),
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
