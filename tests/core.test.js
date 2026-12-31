import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { resetDB } from '../src/db.js';
import { saveIngredient, saveProduct, seedIfEmpty, listProfiles } from '../src/services/catalog.js';
import { buyIngredient, checkProduction, produce, stockMap } from '../src/services/inventory.js';
import { createSale, voidSale } from '../src/services/sales.js';
import { addMovement, closeCut, currentPeriod, setInitialFund } from '../src/services/cash.js';
import { rangeFor, summarize } from '../src/services/reports.js';
import { movementsCSV, toCSV } from '../src/services/csv.js';
import { hasOwnerPassword, setOwnerPassword, verifyOwnerPassword } from '../src/services/auth.js';
import { outboxCount } from '../src/db.js';

let fresa, leche, paleta;
const day = () => rangeFor('day');

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  await resetDB();
  fresa = await saveIngredient({ name: 'Fresa', unit: 'g' });
  leche = await saveIngredient({ name: 'Leche', unit: 'ml' });
  paleta = await saveProduct({
    name: 'Paleta de fresa',
    price: 20,
    recipe: [{ ingredient_id: fresa.id, qty: 100 }, { ingredient_id: leche.id, qty: 50 }],
  });
});

describe('inventario y fabricación', () => {
  it('compra suma insumo y registra salida de dinero', async () => {
    await buyIngredient({ ingredient_id: fresa.id, qty: 1000, cost: 80 });
    expect((await stockMap())[fresa.id]).toBe(1000);
    const s = await summarize(day().from, day().to);
    expect(s.outs).toBe(80);
  });

  it('fabricar descuenta insumos y suma producto', async () => {
    await buyIngredient({ ingredient_id: fresa.id, qty: 1000, cost: 80 });
    await buyIngredient({ ingredient_id: leche.id, qty: 1000, cost: 25 });
    await produce({ product_id: paleta.id, qty: 10 });
    const st = await stockMap();
    expect(st[fresa.id]).toBe(0);
    expect(st[leche.id]).toBe(500);
    expect(st[paleta.id]).toBe(10);
    const s = await summarize(day().from, day().to);
    expect(s.produced).toEqual([{ name: 'Paleta de fresa', qty: 10 }]);
    expect(s.used.find((u) => u.name === 'Fresa').qty).toBe(1000);
  });

  it('avisa faltantes', async () => {
    await buyIngredient({ ingredient_id: fresa.id, qty: 100, cost: 0 });
    const r = await checkProduction(paleta.id, 3);
    expect(r.shortages.map((x) => x.ingredient.name)).toEqual(['Fresa', 'Leche']);
    expect(r.shortages[0].missing).toBe(200);
  });
});

describe('ventas y caja', () => {
  beforeEach(async () => {
    await buyIngredient({ ingredient_id: fresa.id, qty: 1000, cost: 0 });
    await buyIngredient({ ingredient_id: leche.id, qty: 1000, cost: 0 });
    await produce({ product_id: paleta.id, qty: 10 });
  });

  it('venta calcula cambio, baja stock y entra a caja', async () => {
    const sale = await createSale({ items: [{ product_id: paleta.id, qty: 3 }], received: 100 });
    expect(sale.total).toBe(60);
    expect(sale.change).toBe(40);
    expect((await stockMap())[paleta.id]).toBe(7);
    expect((await summarize(day().from, day().to)).ins).toBe(60);
  });

  it('rechaza pago insuficiente', async () => {
    await expect(createSale({ items: [{ product_id: paleta.id, qty: 1 }], received: 5 })).rejects.toThrow();
  });

  it('cancelar venta la saca de totales y regresa stock', async () => {
    const sale = await createSale({ items: [{ product_id: paleta.id, qty: 2 }] });
    await voidSale({ sale_id: sale.id });
    const s = await summarize(day().from, day().to);
    expect(s.sales.count).toBe(0);
    expect(s.ins).toBe(0);
    expect((await stockMap())[paleta.id]).toBe(10);
    await expect(voidSale({ sale_id: sale.id })).rejects.toThrow();
  });

  it('corte de caja: esperado, diferencia y siguiente fondo', async () => {
    await setInitialFund(200);
    await createSale({ items: [{ product_id: paleta.id, qty: 5 }] }); // +100
    await addMovement({ type: 'out', category: 'servicios', concept: 'Luz', amount: 30 });
    const p = await currentPeriod();
    expect(p.expected).toBe(270);
    const cut = await closeCut({ counted: 265 });
    expect(cut.difference).toBe(-5);
    const next = await currentPeriod();
    expect(next.opening).toBe(265);
    expect(next.expected).toBe(265);
    await createSale({ items: [{ product_id: paleta.id, qty: 1 }] });
    expect((await currentPeriod()).expected).toBe(285);
  });
});

describe('csv, contraseña, sincronización local', () => {
  it('CSV escapa comillas y fórmulas', async () => {
    const csv = toCSV([['a', 'A']], [{ a: '=1+1' }, { a: 'di "hola", ok' }]);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain('"di ""hola"", ok"');
  });

  it('CSV de movimientos', async () => {
    await addMovement({ type: 'out', category: 'sueldo', concept: 'Pago Ana', amount: 150 });
    const csv = await movementsCSV(day().from, day().to);
    expect(csv).toContain('Salida,Sueldo / pago a empleado,Pago Ana,150');
  });

  it('contraseña de dueña', async () => {
    expect(await hasOwnerPassword()).toBe(false);
    await setOwnerPassword('1234');
    expect(await verifyOwnerPassword('1234')).toBe(true);
    expect(await verifyOwnerPassword('0000')).toBe(false);
    await expect(setOwnerPassword('1')).rejects.toThrow();
  });

  it('toda escritura queda en la bandeja de salida y hay perfiles semilla', async () => {
    await seedIfEmpty();
    expect((await listProfiles()).length).toBe(3);
    expect(await outboxCount()).toBeGreaterThan(3);
  });
});

describe('restaurar desde la nube en equipo nuevo', () => {
  it('reemplaza perfiles de ejemplo por los de la nube y no sube nada', async () => {
    const { restoreFrom } = await import('../src/sync.js');
    const { all } = await import('../src/db.js');
    // Aquí beforeEach creó insumos/producto → hay datos locales: no debe pisar
    expect(await restoreFrom(async () => [{ id: 'x', created_at: '2026-01-01T00:00:00.000Z' }])).toBe(false);
    await resetDB();
    await seedIfEmpty(); // equipo nuevo: solo perfiles de ejemplo
    const cloud = {
      profiles: [{ id: 'p1', name: 'Ana', kind: 'employee', active: true, created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00' }],
      products: [{ id: 'pr1', name: 'Agua chica', price: '25.00', recipe: [], track_stock: false, active: true, created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00' }],
    };
    expect(await restoreFrom(async (t) => cloud[t] ?? [])).toBe(true);
    expect((await all('profiles')).map((p) => p.name)).toEqual(['Ana']);
    expect((await all('products'))[0].price).toBe(25);
    expect(await outboxCount()).toBe(0);
    // nube vacía: no toca lo local
    await resetDB();
    await seedIfEmpty();
    expect(await restoreFrom(async () => [])).toBe(false);
    expect((await all('profiles')).length).toBe(3);
  });

  it('catálogo inicial no duplica', async () => {
    const { loadStarterCatalog, STARTER_PRODUCTS, listProducts } = await import('../src/services/catalog.js');
    await resetDB();
    expect(await loadStarterCatalog()).toBe(STARTER_PRODUCTS.length);
    expect(await loadStarterCatalog()).toBe(0);
    expect((await listProducts()).length).toBe(STARTER_PRODUCTS.length);
  });
});

describe('categorías', () => {
  it('migra productos viejos sin categoría', async () => {
    const { migrateStarterCategories, listProducts } = await import('../src/services/catalog.js');
    const { put } = await import('../src/db.js');
    await resetDB();
    await put('products', { name: 'Agua grande', price: 40, recipe: [], track_stock: false, active: true });
    await put('products', { name: 'Cosa rara', price: 5, recipe: [], track_stock: false, active: true });
    await migrateStarterCategories();
    const ps = await listProducts();
    expect(ps.find((p) => p.name === 'Agua grande')).toMatchObject({ category: 'Aguas', variant: 'Grande' });
    expect(ps.find((p) => p.name === 'Cosa rara')).toMatchObject({ category: '', variant: '' });
    const before = await outboxCount();
    await migrateStarterCategories(); // idempotente
    expect(await outboxCount()).toBe(before);
  });
});

describe('textOn (contraste sobre colores de perfil)', () => {
  it('elige texto legible', async () => {
    const { textOn } = await import('../src/util.js');
    expect(textOn('#5b45d1')).toBe('#fff'); // morado oscuro → blanco
    expect(textOn('#7a6ff0')).toBe('#251d2b'); // color viejo: ninguna opción llega a 4.5, elige la mejor
    expect(textOn('#f0a030')).toBe('#251d2b'); // ámbar claro → oscuro
    expect(textOn('#ffffff')).toBe('#251d2b');
    expect(textOn(undefined)).toBe('#fff');
  });
});

describe('migración de colores de perfil', () => {
  it('cambia los colores viejos por los accesibles, una sola vez', async () => {
    const { migrateProfileColors, listProfiles } = await import('../src/services/catalog.js');
    const { put } = await import('../src/db.js');
    await resetDB();
    await put('profiles', { name: 'Ana', kind: 'employee', color: '#7a6ff0', active: true });
    await put('profiles', { name: 'Luis', kind: 'employee', color: '#123456', active: true });
    await migrateProfileColors();
    const ps = await listProfiles();
    expect(ps.find((p) => p.name === 'Ana').color).toBe('#5b45d1');
    expect(ps.find((p) => p.name === 'Luis').color).toBe('#123456'); // los personalizados no se tocan
    const before = await outboxCount();
    await migrateProfileColors();
    expect(await outboxCount()).toBe(before);
  });
});

describe('precios por categoría', () => {
  it('parsePrices acepta comas, espacios y $', async () => {
    const { parsePrices } = await import('../src/services/catalog.js');
    expect(parsePrices('10, 20 25; $30, 20, abc, 0')).toEqual([10, 20, 25, 30]);
  });

  it('agrega solo los precios que faltan y no duplica', async () => {
    const { loadStarterCatalog, addPriceTiers, missingSuggested, listProducts } = await import('../src/services/catalog.js');
    await resetDB();
    await loadStarterCatalog(); // leche: 10/25/40 · agua: 20/30
    const falta = await missingSuggested();
    expect(falta.find((t) => t.category === 'Paletas de leche').missing).toEqual([20, 30, 35]);
    expect(falta.find((t) => t.category === 'Paletas de agua').missing).toEqual([10, 25]);
    expect(falta.find((t) => t.category === 'Paletas de crema').missing).toEqual([10, 20, 25, 30, 35, 40]);
    for (const t of falta) await addPriceTiers(t);
    expect(await missingSuggested()).toEqual([]);
    const r = await addPriceTiers({ category: 'Paletas de leche', prices: '10, 20, 45', baseName: 'Paleta de leche' });
    expect(r).toEqual({ added: 1, skipped: 2 }); // solo el 45 es nuevo
    const leche = (await listProducts()).filter((p) => p.category === 'Paletas de leche').map((p) => p.price).sort((a, b) => a - b);
    expect(leche).toEqual([10, 20, 25, 30, 35, 40, 45]);
    await expect(addPriceTiers({ category: '', prices: '10' })).rejects.toThrow();
    await expect(addPriceTiers({ category: 'X', prices: 'nada' })).rejects.toThrow();
  });
});
