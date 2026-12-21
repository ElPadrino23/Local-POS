import { h, clear, modal, formModal, toast } from './dom.js';
import { session, askOwnerPassword } from './session.js';
import { KIND, STARTER_PRODUCTS, loadStarterCatalog, listIngredients, listProducts, listProfiles, profileColor, saveIngredient, saveProduct, saveProfile } from '../services/catalog.js';
import { adjustStock, buyIngredient, stockMap } from '../services/inventory.js';
import { CATEGORIES_IN, CATEGORIES_OUT, addMovement, categoryLabel, closeCut, currentPeriod, getInitialFund, listCuts, setInitialFund } from '../services/cash.js';
import { rangeFor, rangeLabel, shiftRange, summarize } from '../services/reports.js';
import { movementsCSV, salesCSV, stockCSV } from '../services/csv.js';
import { setOwnerPassword } from '../services/auth.js';
import { cloudConfigured, signOut, signedIn, syncNow } from '../sync.js';
import { cloudLogin } from './app.js';
import { dayKey, fmtDateTime, fmtTime, money, qtyFmt } from '../util.js';

export const ADMIN_TABS = [
  ['resumen', 'Resumen y corte'],
  ['movimientos', 'Entradas / Salidas'],
  ['inventario', 'Inventario'],
  ['productos', 'Productos'],
  ['reportes', 'Reportes'],
  ['ajustes', 'Ajustes'],
];

export async function renderAdmin(main, tab, rerender) {
  const views = { resumen, movimientos, inventario, productos, reportes, ajustes };
  await (views[tab] ?? resumen)(main, rerender);
}

const stat = (label, value, cls = '') => h('div', { class: 'stat' }, h('span', { class: 'muted' }, label), h('b', { class: cls }, value));
const me = () => session.profile.id;

export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ───────────────────────── Resumen y corte ─────────────────────────
async function resumen(main, rerender) {
  const r = rangeFor('day');
  const [s, cash, cuts] = await Promise.all([summarize(r.from, r.to), currentPeriod(), listCuts()]);
  main.append(
    h('h2', {}, 'Hoy'),
    h('div', { class: 'stats', style: { marginTop: '.6rem' } },
      stat('Ventas', `${money(s.sales.total)} (${s.sales.count})`),
      stat('Entró', money(s.ins), 'pos'),
      stat('Salió', money(s.outs), 'neg'),
      stat('Neto del día', money(s.net), s.net < 0 ? 'neg' : '')),
    h('div', { class: 'grid cols-2' },
      h('div', { class: 'card' },
        h('h3', {}, 'Caja (desde el último corte)'),
        h('table', {}, h('tbody', {},
          h('tr', {}, h('td', {}, cash.since ? 'Dejado en el último corte' : 'Fondo inicial'), h('td', { class: 'num' }, money(cash.opening))),
          h('tr', {}, h('td', {}, '+ Entradas'), h('td', { class: 'num pos' }, money(cash.ins))),
          h('tr', {}, h('td', {}, '− Salidas'), h('td', { class: 'num neg' }, money(cash.outs))),
          h('tr', {}, h('td', {}, h('b', {}, 'Debe haber en caja')), h('td', { class: 'num' }, h('b', {}, money(cash.expected)))))),
        h('div', { class: 'actions' },
          !cash.since && h('button', { class: 'btn', onClick: () => fondo(rerender) }, 'Fondo inicial'),
          h('button', { class: 'btn primary', onClick: () => corte(cash, rerender) }, 'Hacer corte de caja'))),
      h('div', { class: 'card' },
        h('h3', {}, 'Fabricación de hoy'),
        s.produced.length ? h('ul', {}, s.produced.map((p) => h('li', {}, `${p.qty} × ${p.name}`))) : h('p', { class: 'muted' }, 'Nada fabricado todavía'),
        h('h3', {}, 'Materia prima usada'),
        s.used.length ? h('ul', {}, s.used.map((u) => h('li', {}, `${u.name}: ${qtyFmt(u.qty)} ${u.unit}`))) : h('p', { class: 'muted' }, '—')),
      h('div', { class: 'card' },
        h('h3', {}, 'Vendido hoy'),
        s.sales.byProduct.length ? h('ul', {}, s.sales.byProduct.map((p) => h('li', {}, `${p.qty} × ${p.name} — ${money(p.total)}`))) : h('p', { class: 'muted' }, 'Sin ventas')),
      h('div', { class: 'card' },
        h('h3', {}, 'Últimos cortes'),
        cuts.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', { class: 'num' }, 'Esperado'), h('th', { class: 'num' }, 'Contado'), h('th', { class: 'num' }, 'Dif.'))),
          h('tbody', {}, cuts.slice(0, 8).map((c) => h('tr', {}, h('td', {}, fmtDateTime(c.created_at)), h('td', { class: 'num' }, money(c.expected)), h('td', { class: 'num' }, money(c.counted)),
            h('td', { class: `num ${c.difference < 0 ? 'neg' : c.difference > 0 ? 'pos' : ''}` }, money(c.difference)))))) : h('p', { class: 'muted' }, 'Aún no hay cortes'))));
}

function fondo(rerender) {
  getInitialFund().then((v) => formModal({
    title: 'Fondo inicial de caja',
    fields: [{ name: 'n', label: 'Efectivo con el que arranca la caja', type: 'number', min: 0, step: '0.5', value: v, required: true }],
    onSubmit: async ({ n }) => { await setInitialFund(n); rerender(); },
  }));
}

function corte(cash, rerender) {
  const m = modal({ title: 'Corte de caja', wide: true });
  const counted = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal', placeholder: 'Cuenta el efectivo y escríbelo' });
  const note = h('input', { placeholder: 'Nota (opcional)' });
  const diff = h('div', { class: 'total' }, '—');
  const err = h('p', { class: 'form-error' });
  counted.addEventListener('input', () => {
    if (counted.value === '') { diff.textContent = '—'; diff.className = 'total'; return; }
    const d = Math.round((Number(counted.value) - cash.expected) * 100) / 100;
    diff.textContent = d === 0 ? 'Cuadra ✓' : `${d > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(d))}`;
    diff.className = `total ${d === 0 ? 'pos' : 'neg'}`;
  });
  const ok = h('button', { class: 'btn primary', onClick: async () => {
    ok.disabled = true;
    try {
      if (counted.value === '') throw new Error('Escribe cuánto efectivo contaste');
      const c = await closeCut({ counted: Number(counted.value), profile_id: me(), note: note.value });
      m.close();
      toast(c.difference === 0 ? 'Corte guardado: la caja cuadra ✓' : `Corte guardado. Diferencia: ${money(c.difference)}`);
      rerender();
    } catch (e) { err.textContent = e.message; ok.disabled = false; }
  } }, 'Guardar corte');
  m.body.append(
    h('table', {}, h('tbody', {},
      h('tr', {}, h('td', {}, 'Fondo / dejado en el corte anterior'), h('td', { class: 'num' }, money(cash.opening))),
      h('tr', {}, h('td', {}, '+ Entradas'), h('td', { class: 'num' }, money(cash.ins))),
      h('tr', {}, h('td', {}, '− Salidas'), h('td', { class: 'num' }, money(cash.outs))),
      h('tr', {}, h('td', {}, h('b', {}, 'Debe haber')), h('td', { class: 'num' }, h('b', {}, money(cash.expected)))))),
    h('label', { class: 'field', style: { marginTop: '1rem' } }, h('span', {}, 'Efectivo contado en caja'), counted),
    diff,
    h('label', { class: 'field', style: { marginTop: '.8rem' } }, h('span', {}, 'Nota'), note),
    h('p', { class: 'muted' }, 'Lo contado queda como fondo para el siguiente corte. Si retiras dinero de la caja, regístralo antes como salida (categoría "Retiro de la dueña").'),
    err,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onClick: () => m.close() }, 'Cancelar'), ok));
  counted.focus();
}

// ───────────────────────── Entradas / Salidas ─────────────────────────
async function movimientos(main, rerender) {
  const date = new Date(main.dataset.date ?? Date.now());
  const r = rangeFor('day', date);
  const s = await summarize(r.from, r.to);
  const nav = (steps) => () => { main.dataset.date = shiftRange('day', date, steps).toISOString(); rerender(); };
  const names = new Map((await listProfiles({ includeInactive: true })).map((p) => [p.id, p.name]));
  const open = (type) => () => formModal({
    title: type === 'out' ? 'Registrar salida de dinero' : 'Registrar entrada de dinero',
    submit: 'Registrar',
    fields: [
      { name: 'amount', label: 'Monto', type: 'number', min: 0, step: '0.5', required: true },
      { name: 'category', label: 'Categoría', type: 'select', options: (type === 'out' ? CATEGORIES_OUT : CATEGORIES_IN.filter(([k]) => k !== 'venta')) },
      { name: 'concept', label: 'Concepto', placeholder: 'Ej. Pago de luz de diciembre', required: true },
    ],
    onSubmit: async (v) => { await addMovement({ type, ...v, profile_id: me() }); toast('Registrado ✓'); rerender(); },
  });
  main.append(
    h('div', { class: 'row between' },
      h('div', { class: 'row' }, h('button', { class: 'btn small', onClick: nav(-1) }, '‹'), h('b', {}, rangeLabel(r)), h('button', { class: 'btn small', onClick: nav(1) }, '›')),
      h('div', { class: 'row' }, h('button', { class: 'btn danger', onClick: open('out') }, '− Registrar salida'), h('button', { class: 'btn primary', onClick: open('in') }, '+ Registrar entrada'))),
    h('div', { class: 'stats', style: { marginTop: '1rem' } }, stat('Entró', money(s.ins), 'pos'), stat('Salió', money(s.outs), 'neg'), stat('Neto', money(s.net))),
    h('div', { class: 'card' }, s.movements.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Hora'), h('th', {}, 'Categoría'), h('th', {}, 'Concepto'), h('th', {}, 'Registró'), h('th', { class: 'num' }, 'Monto'))),
      h('tbody', {}, [...s.movements].reverse().map((m) => h('tr', {}, h('td', {}, fmtTime(m.created_at)), h('td', {}, h('span', { class: 'tag' }, categoryLabel(m.category))), h('td', {}, m.concept), h('td', {}, names.get(m.profile_id) ?? ''),
        h('td', { class: `num ${m.type === 'in' ? 'pos' : 'neg'}` }, `${m.type === 'in' ? '+' : '−'}${money(m.amount)}`))))) : h('p', { class: 'empty' }, 'Sin movimientos este día')));
}

// ───────────────────────── Inventario ─────────────────────────
async function inventario(main, rerender) {
  const [ings, products, stock] = await Promise.all([listIngredients(), listProducts(), stockMap()]);
  const ingForm = (ing) => formModal({
    title: ing ? 'Editar insumo' : 'Nuevo insumo',
    fields: [
      { name: 'name', label: 'Nombre', value: ing?.name, required: true },
      { name: 'unit', label: 'Unidad (g, ml, pza, kg, lt...)', value: ing?.unit ?? 'g', required: true },
      { name: 'min_stock', label: 'Avisar cuando baje de', type: 'number', min: 0, step: 'any', value: ing?.min_stock ?? 0 },
      ing && { name: 'active', label: 'Activo', type: 'checkbox', value: ing.active },
    ].filter(Boolean),
    onSubmit: async (v) => { await saveIngredient({ ...ing, ...v, active: ing ? v.active : true }); rerender(); },
  });
  const buy = (ing) => formModal({
    title: `Comprar · ${ing.name}`,
    submit: 'Registrar compra',
    fields: [
      { name: 'qty', label: `Cantidad (${ing.unit})`, type: 'number', min: 0, step: 'any', required: true },
      { name: 'cost', label: 'Costo pagado (sale de la caja; 0 si no se pagó de caja)', type: 'number', min: 0, step: '0.5', value: 0 },
    ],
    onSubmit: async (v) => { await buyIngredient({ ingredient_id: ing.id, qty: v.qty, cost: v.cost, profile_id: me() }); toast('Compra registrada ✓'); rerender(); },
  });
  const adjust = (type, item, unit) => formModal({
    title: `Ajustar existencia · ${item.name}`,
    submit: 'Aplicar ajuste',
    fields: [
      { name: 'delta', label: `Cambio (${unit}) — negativo si falta, positivo si sobra`, type: 'number', step: 'any', required: true },
      { name: 'note', label: 'Motivo (merma, conteo, regalo...)', required: true },
    ],
    onSubmit: async (v) => { await adjustStock({ item_type: type, item_id: item.id, delta: v.delta, reason: 'ajuste', profile_id: me(), note: v.note }); rerender(); },
  });
  main.append(h('div', { class: 'stack' },
    h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h3', {}, 'Materia prima'), h('button', { class: 'btn primary small', onClick: () => ingForm() }, '+ Nuevo insumo')),
      ings.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Insumo'), h('th', { class: 'num' }, 'Existencia'), h('th', {}))),
        h('tbody', {}, ings.map((i) => { const left = stock[i.id] ?? 0; const low = left <= i.min_stock;
          return h('tr', { class: low ? 'low' : '' }, h('td', {}, i.name, low && h('span', { class: 'tag red' }, left <= 0 ? 'agotado' : 'bajo')),
            h('td', { class: 'num' }, `${qtyFmt(left)} ${i.unit}`),
            h('td', { class: 'right nowrap' }, h('button', { class: 'btn small', onClick: () => buy(i) }, 'Comprar'), ' ', h('button', { class: 'btn small', onClick: () => adjust('ingredient', i, i.unit) }, 'Ajustar'), ' ', h('button', { class: 'btn small', onClick: () => ingForm(i) }, 'Editar'))); }))) : h('p', { class: 'empty' }, 'Agrega tus insumos (fruta, leche, azúcar, palitos, bolsas…)')),
    h('div', { class: 'card' }, h('h3', {}, 'Producto terminado'),
      products.filter((p) => p.track_stock).length ? h('table', {}, h('tbody', {}, products.filter((p) => p.track_stock).map((p) => h('tr', {}, h('td', {}, p.name), h('td', { class: 'num' }, `${stock[p.id] ?? 0} pzas`), h('td', { class: 'right' }, h('button', { class: 'btn small', onClick: () => adjust('product', p, 'pzas') }, 'Ajustar')))))) : h('p', { class: 'empty' }, 'Sin productos'))));
}

// ───────────────────────── Productos ─────────────────────────
async function productos(main, rerender) {
  const [products, ings] = await Promise.all([listProducts({ includeInactive: true }), listIngredients()]);
  const ingMap = new Map(ings.map((i) => [i.id, i]));
  function edit(p) {
    const m = modal({ title: p ? 'Editar producto' : 'Nuevo producto', wide: true });
    const name = h('input', { value: p?.name ?? '', placeholder: 'Ej. Paleta de fresa con crema' });
    const price = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal', value: p?.price ?? '' });
    const cats = [...new Set(products.map((x) => x.category).filter(Boolean))];
    const category = h('input', { value: p?.category ?? '', placeholder: 'Ej. Aguas', list: 'cats', autocomplete: 'off' });
    const variant = h('input', { value: p?.variant ?? '', placeholder: 'Ej. Chica (vacío si solo hay uno)' });
    const track = h('input', { type: 'checkbox', checked: p ? p.track_stock : true });
    const active = h('input', { type: 'checkbox', checked: p ? p.active : true });
    const rows = h('div');
    const err = h('p', { class: 'form-error' });
    const addRow = (r = {}) => {
      const sel = h('select', {}, h('option', { value: '' }, '— insumo —'), ings.map((i) => h('option', { value: i.id, selected: i.id === r.ingredient_id }, `${i.name} (${i.unit})`)));
      const q = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', placeholder: 'cant.', value: r.qty ?? '' });
      const row = h('div', { class: 'recipe-row' }, sel, q, h('button', { class: 'icon', type: 'button', onClick: () => row.remove() }, '🗑'));
      row._get = () => ({ ingredient_id: sel.value, qty: Number(q.value) });
      rows.append(row);
    };
    (p?.recipe ?? []).forEach(addRow);
    m.body.append(
      h('label', { class: 'field' }, h('span', {}, 'Nombre'), name),
      h('label', { class: 'field' }, h('span', {}, 'Precio de venta'), price),
      h('datalist', { id: 'cats' }, cats.map((c) => h('option', { value: c }))),
      h('div', { class: 'grid cols-2', style: { gap: '.6rem' } },
        h('label', { class: 'field' }, h('span', {}, 'Categoría (se elige primero al vender)'), category),
        h('label', { class: 'field' }, h('span', {}, 'Tamaño / tipo'), variant)),
      h('h3', {}, 'Receta (por cada pieza fabricada)'),
      ings.length ? rows : h('p', { class: 'muted' }, 'Primero crea tus insumos en Inventario.'),
      ings.length > 0 && h('button', { class: 'btn small', type: 'button', onClick: () => addRow() }, '+ Agregar insumo'),
      h('label', { class: 'check', style: { marginTop: '1rem' } }, track, 'Llevar existencia de este producto (se descuenta al vender)'),
      p && h('label', { class: 'check' }, active, 'Activo (aparece en ventas)'),
      err,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onClick: () => m.close() }, 'Cancelar'),
        h('button', { class: 'btn primary', onClick: async () => {
          try {
            await saveProduct({ ...p, name: name.value, price: price.value, category: category.value, variant: variant.value, track_stock: track.checked, active: p ? active.checked : true, recipe: [...rows.children].map((r) => r._get()) });
            m.close(); rerender();
          } catch (e) { err.textContent = e.message; }
        } }, 'Guardar')));
    name.focus();
  }
  if (!products.length) {
    main.append(h('div', { class: 'banner' },
      `¿Quieres arrancar con los productos de La Pale (${STARTER_PRODUCTS.length} productos con sus precios)? Después puedes editarlos. `,
      h('button', { class: 'btn primary small', onClick: async () => { toast(`${await loadStarterCatalog()} productos cargados ✓`); rerender(); } }, 'Cargar catálogo')));
  }
  main.append(h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('h3', {}, 'Productos'), h('button', { class: 'btn primary small', onClick: () => edit() }, '+ Nuevo producto')),
    products.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Producto'), h('th', {}, 'Categoría'), h('th', { class: 'num' }, 'Precio'), h('th', {}, 'Receta'), h('th', {}))),
      h('tbody', {}, products.map((p) => h('tr', {}, h('td', {}, p.name, !p.active && h('span', { class: 'tag' }, 'inactivo')), h('td', { class: 'muted' }, [p.category, p.variant].filter(Boolean).join(' · ')), h('td', { class: 'num' }, money(p.price)),
        h('td', { class: 'muted' }, p.recipe?.length ? p.recipe.map((r) => `${qtyFmt(r.qty)} ${ingMap.get(r.ingredient_id)?.unit ?? ''} ${ingMap.get(r.ingredient_id)?.name ?? '?'}`).join(', ') : 'sin receta'),
        h('td', { class: 'right' }, h('button', { class: 'btn small', onClick: () => edit(p) }, 'Editar')))))) : h('p', { class: 'empty' }, 'Crea tu primer producto')));
}

// ───────────────────────── Reportes ─────────────────────────
async function reportes(main, rerender) {
  const kind = main.dataset.kind ?? 'week';
  const date = new Date(main.dataset.date ?? Date.now());
  const r = rangeFor(kind, date);
  const s = await summarize(r.from, r.to);
  const set = (patch) => () => { Object.assign(main.dataset, patch); rerender(); };
  const file = (what) => `lapale-${what}-${kind}-${dayKey(r.start)}.csv`;
  main.append(
    h('div', { class: 'row between' },
      h('div', { class: 'seg' }, [['day', 'Día'], ['week', 'Semana'], ['month', 'Mes']].map(([k, l]) => h('button', { class: k === kind ? 'on' : '', onClick: set({ kind: k }) }, l))),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onClick: set({ date: shiftRange(kind, date, -1).toISOString() }) }, '‹'), h('b', {}, rangeLabel(r)), h('button', { class: 'btn small', onClick: set({ date: shiftRange(kind, date, 1).toISOString() }) }, '›'))),
    h('div', { class: 'stats', style: { marginTop: '1rem' } },
      stat('Ventas', `${money(s.sales.total)} (${s.sales.count})`), stat('Entró', money(s.ins), 'pos'), stat('Salió', money(s.outs), 'neg'), stat('Neto', money(s.net), s.net < 0 ? 'neg' : '')),
    h('div', { class: 'card row', style: { marginBottom: '1rem' } },
      h('b', {}, 'Descargar CSV:'),
      h('button', { class: 'btn small', onClick: async () => download(file('entradas-salidas'), await movementsCSV(r.from, r.to)) }, 'Entradas y salidas de dinero'),
      h('button', { class: 'btn small', onClick: async () => download(file('ventas'), await salesCSV(r.from, r.to)) }, 'Ventas por producto'),
      h('button', { class: 'btn small', onClick: async () => download(file('inventario'), await stockCSV(r.from, r.to)) }, 'Fabricación e inventario')),
    h('div', { class: 'grid cols-2' },
      kind !== 'day' && h('div', { class: 'card' }, h('h3', {}, 'Por día'),
        s.perDay.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Día'), h('th', { class: 'num' }, 'Entró'), h('th', { class: 'num' }, 'Salió'), h('th', { class: 'num' }, 'Neto'))),
          h('tbody', {}, s.perDay.map((d) => h('tr', {}, h('td', {}, new Date(`${d.day}T12:00`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }), ), h('td', { class: 'num' }, money(d.ins)), h('td', { class: 'num' }, money(d.outs)), h('td', { class: 'num' }, money(d.net)))))) : h('p', { class: 'empty' }, 'Sin movimientos')),
      h('div', { class: 'card' }, h('h3', {}, 'Dinero por categoría'),
        Object.keys(s.byCategory).length ? h('table', {}, h('tbody', {}, Object.entries(s.byCategory).map(([c, v]) => h('tr', {}, h('td', {}, categoryLabel(c)), h('td', { class: 'num pos' }, v.in ? money(v.in) : ''), h('td', { class: 'num neg' }, v.out ? money(v.out) : ''))))) : h('p', { class: 'empty' }, '—')),
      h('div', { class: 'card' }, h('h3', {}, 'Productos vendidos'),
        s.sales.byProduct.length ? h('table', {}, h('tbody', {}, s.sales.byProduct.map((p) => h('tr', {}, h('td', {}, p.name), h('td', { class: 'num' }, p.qty), h('td', { class: 'num' }, money(p.total)))))) : h('p', { class: 'empty' }, '—')),
      h('div', { class: 'card' }, h('h3', {}, 'Fabricado'),
        s.produced.length ? h('ul', {}, s.produced.map((p) => h('li', {}, `${p.qty} × ${p.name}`))) : h('p', { class: 'empty' }, '—'),
        h('h3', {}, 'Materia prima usada'),
        s.used.length ? h('ul', {}, s.used.map((u) => h('li', {}, `${u.name}: ${qtyFmt(u.qty)} ${u.unit}`))) : h('p', { class: 'empty' }, '—'))));
}

// ───────────────────────── Ajustes ─────────────────────────
async function ajustes(main, rerender) {
  const profiles = await listProfiles({ includeInactive: true });
  const connected = await signedIn();
  const profileForm = (p) => formModal({
    title: p ? 'Editar perfil' : 'Nuevo empleado',
    fields: [
      { name: 'name', label: 'Nombre', value: p?.name, required: true },
      p && { name: 'active', label: 'Activo (aparece al elegir perfil)', type: 'checkbox', value: p.active },
    ].filter(Boolean),
    onSubmit: async (v) => { await saveProfile({ ...p, name: v.name, color: p?.color ?? profileColor(profiles.length), active: p ? v.active : true, kind: p?.kind ?? KIND.EMPLOYEE }); rerender(); },
  });
  main.append(h('div', { class: 'grid cols-2' },
    h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h3', {}, 'Perfiles'), h('button', { class: 'btn primary small', onClick: () => profileForm() }, '+ Empleado')),
      h('table', {}, h('tbody', {}, profiles.map((p) => h('tr', {}, h('td', {}, h('span', { class: 'dot', style: { background: p.color } }), ' ', p.name, !p.active && h('span', { class: 'tag' }, 'inactivo'), p.kind === KIND.OWNER_ADMIN && h('span', { class: 'tag' }, '🔒')),
        h('td', { class: 'right' }, h('button', { class: 'btn small', onClick: () => profileForm(p) }, 'Editar')))))),
      h('button', { class: 'btn', style: { marginTop: '1rem' }, onClick: () => formModal({
        title: 'Cambiar contraseña de la dueña',
        fields: [{ name: 'a', label: 'Nueva contraseña', type: 'password', required: true }, { name: 'b', label: 'Repítela', type: 'password', required: true }],
        onSubmit: async ({ a, b }) => { if (a !== b) throw new Error('No coinciden'); await setOwnerPassword(a); toast('Contraseña actualizada'); },
      }) }, 'Cambiar contraseña')),
    h('div', { class: 'card' }, h('h3', {}, 'Nube (Supabase)'),
      !cloudConfigured ? h('p', { class: 'muted' }, 'No está configurada. Crea el archivo .env.local con VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver README) y vuelve a compilar.')
        : connected ? h('div', {}, h('p', {}, 'Conectada ✓. Los cambios se suben solos cuando hay internet.'), h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => { syncNow(); toast('Sincronizando…'); } }, 'Sincronizar ahora'), h('button', { class: 'btn', onClick: async () => { await signOut(); rerender(); } }, 'Cerrar sesión de la nube')))
          : h('div', {}, h('p', {}, 'Sin sesión: todo se guarda en este dispositivo y se subirá cuando conectes.'), h('button', { class: 'btn primary', onClick: cloudLogin }, 'Conectar')),
      h('hr'),
      h('button', { class: 'btn', onClick: fondoBtn }, 'Fondo inicial de caja'))));
  function fondoBtn() {
    getInitialFund().then((v) => formModal({
      title: 'Fondo inicial de caja',
      fields: [{ name: 'n', label: 'Solo se usa antes del primer corte', type: 'number', min: 0, step: '0.5', value: v }],
      onSubmit: async ({ n }) => { await setInitialFund(n); toast('Guardado'); },
    }));
  }
}
