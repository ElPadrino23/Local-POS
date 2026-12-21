import { h, clear, toast, confirmModal } from './dom.js';
import { session } from './session.js';
import { listProducts } from '../services/catalog.js';
import { checkProduction, produce } from '../services/inventory.js';
import { rangeFor, summarize } from '../services/reports.js';
import { qtyFmt } from '../util.js';

export async function renderFabricar(main) {
  const products = (await listProducts()).filter((p) => p.recipe?.length);
  const detail = h('div');
  const today = h('div', { class: 'card' });

  if (!products.length) {
    main.append(h('div', { class: 'card empty' }, 'Todavía no hay productos con receta. En Admin > Productos agrega los insumos que lleva cada producto.'));
    await drawToday();
    return;
  }

  const select = h('select', { onChange: drawDetail }, products.map((p) => h('option', { value: p.id }, p.name)));
  const qty = h('input', { type: 'number', min: 1, step: 1, value: 10, inputmode: 'numeric', onInput: drawDetail });
  const btn = h('button', { class: 'btn primary', onClick: save }, 'Registrar fabricación');

  async function drawDetail() {
    clear(detail);
    const n = Math.round(Number(qty.value));
    if (!(n > 0)) { btn.disabled = true; return; }
    const { needs, shortages } = await checkProduction(select.value, n);
    btn.disabled = false;
    detail.append(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Insumo'), h('th', { class: 'num' }, 'Se usa'), h('th', { class: 'num' }, 'Hay'))),
      h('tbody', {}, needs.map((x) => h('tr', { class: x.missing ? 'low' : '' },
        h('td', {}, x.ingredient?.name ?? '(borrado)'),
        h('td', { class: 'num' }, `${qtyFmt(x.need)} ${x.ingredient?.unit ?? ''}`),
        h('td', { class: 'num' }, `${qtyFmt(x.have)} ${x.ingredient?.unit ?? ''}`, x.missing > 0 && h('span', { class: 'tag red' }, `faltan ${qtyFmt(x.missing)}`)))))));
    detail.dataset.short = shortages.length;
  }

  async function save() {
    const n = Math.round(Number(qty.value));
    const { shortages } = await checkProduction(select.value, n);
    if (shortages.length && !(await confirmModal(`Faltan insumos en el inventario (${shortages.map((s) => s.ingredient?.name).join(', ')}). ¿Registrar de todos modos? El inventario quedará en negativo.`, 'Registrar igual'))) return;
    try {
      await produce({ product_id: select.value, qty: n, profile_id: session.profile.id });
      toast(`Fabricación registrada: ${n} pzas ✓`);
      await drawDetail();
      await drawToday();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function drawToday() {
    const r = rangeFor('day');
    const s = await summarize(r.from, r.to);
    clear(today);
    today.append(h('h2', { class: 'sec' }, 'Fabricado hoy'),
      s.produced.length ? h('ul', {}, s.produced.map((p) => h('li', {}, `${p.qty} × ${p.name}`))) : h('p', { class: 'muted' }, 'Nada todavía'),
      s.used.length > 0 && h('p', { class: 'muted' }, 'Insumos usados: ' + s.used.map((u) => `${u.name} ${qtyFmt(u.qty)} ${u.unit}`).join(' · ')));
  }

  main.append(h('div', { class: 'grid cols-2' },
    h('div', { class: 'card' }, h('h2', { class: 'sec' }, 'Registrar fabricación'),
      h('label', { class: 'field' }, h('span', {}, 'Producto'), select),
      h('label', { class: 'field' }, h('span', {}, 'Cuántas piezas se fabricaron'), qty),
      detail, h('div', { class: 'actions' }, btn)),
    today));
  await drawDetail();
  await drawToday();
}
