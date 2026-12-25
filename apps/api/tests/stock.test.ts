import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Modulo ordini, fase 1: disponibilità giornaliera per canale (negozio, telefono, online) e riepilogo.
// Nessuna API pubblica in questa fase. Password fittizie, valide solo in questi test.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { allocationOf, planDate, usedPercent } = await import('../src/lib/stock.js');
const { Product, StockPlan, Store } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const NOT_FOUND = { error: 'Not found' };
const DAY = '2026-12-01';
const v1 = (p: string) => `/api/v1${p}`;

const ADMIN = { email: 'admin.stock@test.local', password: 'admin-stock-password' };
const OWNER_A = { email: 'owner.stock.a@test.local', password: 'owner-stock-a-password' };
const OWNER_B = { email: 'owner.stock.b@test.local', password: 'owner-stock-b-password' };

async function login(acc: { email: string; password: string }) {
  const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(acc);
  expect(res.status, `login ${acc.email}`).toBe(200);
  return ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith('sid='))!.split(';')[0];
}
const as = (cookie: string) => ({
  get: (p: string) => request(app).get(v1(p)).set('Cookie', cookie),
  post: (p: string) => request(app).post(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  put: (p: string) => request(app).put(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  patch: (p: string) => request(app).patch(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  del: (p: string) => request(app).delete(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
});

let admin: ReturnType<typeof as>;
let ownerA: ReturnType<typeof as>;
let ownerB: ReturnType<typeof as>;
let storeA: string; // macelleria-esempio (modulo attivato nei test)
let storeB: string; // negozio-test
let salsiccia: string; // kg
let hamburger: string; // pz
let prodottoB: string; // prodotto di B

const stock = (storeId: string, path = '') => `/admin/stores/${storeId}/stock${path}`;

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_stock');
  await seedStores(await loadSeedFiles(FIXTURES));
  await createAdminIfMissing(ADMIN.email, ADMIN.password);
  admin = as(await login(ADMIN));
  const { body } = await admin.get('/admin/stores');
  storeA = body.stores.find((s: { slug: string }) => s.slug === 'macelleria-esempio').id;
  storeB = body.stores.find((s: { slug: string }) => s.slug === 'negozio-test').id;
  for (const [acc, storeId] of [[OWNER_A, storeA], [OWNER_B, storeB]] as const) {
    expect((await admin.post('/admin/users').send({ ...acc, role: 'shop_owner', storeId })).status).toBe(201);
  }
  ownerA = as(await login(OWNER_A));
  ownerB = as(await login(OWNER_B));
  salsiccia = String((await Product.findOne({ storeId: storeA, slug: 'salsiccia' }).lean())!._id);
  hamburger = String((await Product.findOne({ storeId: storeA, slug: 'hamburger-di-bovino' }).lean())!._id);
  prodottoB = String((await Product.findOne({ storeId: storeB }).lean())!._id);
});

afterAll(async () => {
  await disconnectDb();
});

describe('funzioni di calcolo', () => {
  it('percentuali: telefono e online per difetto, il resto al negozio; la somma è sempre il totale', () => {
    expect(allocationOf({ mode: 'percent', total: 20_000, percent: { shop: 50, phone: 25, online: 25 } })).toEqual({ shop: 10_000, phone: 5000, online: 5000 });
    expect(allocationOf({ mode: 'percent', total: 1000, percent: { shop: 33, phone: 33, online: 34 } })).toEqual({ shop: 330, phone: 330, online: 340 });
    expect(allocationOf({ mode: 'percent', total: 7, percent: { shop: 0, phone: 50, online: 50 } })).toEqual({ shop: 1, phone: 3, online: 3 });
    for (const total of [0, 1, 999, 12_345]) {
      const a = allocationOf({ mode: 'percent', total, percent: { shop: 10, phone: 45, online: 45 } });
      expect(a.shop + a.phone + a.online).toBe(total);
    }
  });

  it('date di calendario reali, percentuale usata con una cifra decimale', () => {
    expect(planDate.safeParse('2026-12-01').success).toBe(true);
    expect(planDate.safeParse('2028-02-29').success).toBe(true);
    for (const bad of ['2026-02-30', '2027-02-29', '26-12-01', '2026-1-1', '2019-12-31', '2026-13-01', 'oggi']) {
      expect(planDate.safeParse(bad).success, bad).toBe(false);
    }
    expect(usedPercent(1, 3)).toBe(33.3);
    expect(usedPercent(0, 0)).toBeNull();
  });
});

describe('modulo ordini: attivazione solo admin', () => {
  it('modulo spento => 403 per owner e admin; l\'owner non può attivarlo; l\'admin sì', async () => {
    for (const api of [ownerA, admin]) {
      const res = await api.get(stock(storeA, `?date=${DAY}`));
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Modulo ordini non attivo/);
    }
    expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true } })).status).toBe(400);
    expect((await Store.findById(storeA).lean())?.modules?.orders).toBeFalsy();

    const on = await admin.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true } });
    expect(on.status).toBe(200);
    expect(on.body.store.modules).toEqual({ orders: true, guides: false });
    expect((await ownerA.get(stock(storeA, `?date=${DAY}`))).status).toBe(200);
    // Il campo non compare nella vetrina pubblica.
    const pub = await request(app).get(v1('/public/stores/macelleria-esempio'));
    expect(pub.body.store).not.toHaveProperty('modules');
  });
});

describe('disponibilità giornaliera', () => {
  it('elenco del giorno: tutti i prodotti del negozio, piano null dove manca', async () => {
    const res = await ownerA.get(stock(storeA, `?date=${DAY}`));
    expect(res.body.date).toBe(DAY);
    expect(res.body.items).toHaveLength(5);
    expect(res.body.items.every((i: { plan: unknown }) => i.plan === null)).toBe(true);
    expect(res.body.items.find((i: { product: { id: string } }) => i.product.id === salsiccia).product.unit).toBe('kg');
  });

  it('in quantità: la somma dei canali deve fare il totale; 201 alla creazione, 200 all\'aggiornamento', async () => {
    const bad = await ownerA.put(stock(storeA, `/${salsiccia}/${DAY}`)).send({ mode: 'qty', total: 20_000, alloc: { shop: 10_000, phone: 5000, online: 4000 } });
    expect(bad.status).toBe(400);
    const created = await ownerA.put(stock(storeA, `/${salsiccia}/${DAY}`)).send({ mode: 'qty', total: 20_000, alloc: { shop: 10_000, phone: 5000, online: 5000 } });
    expect(created.status).toBe(201);
    expect(created.body.plan).toMatchObject({ unit: 'kg', baseUnit: 'g', total: 20_000, mode: 'qty', percent: null, reserved: { phone: 0, online: 0 } });
    const updated = await ownerA.put(stock(storeA, `/${salsiccia}/${DAY}`)).send({ mode: 'qty', total: 18_000, alloc: { shop: 8000, phone: 5000, online: 5000 } });
    expect(updated.status).toBe(200);
    expect(await StockPlan.countDocuments({ storeId: storeA, productId: salsiccia, date: DAY })).toBe(1);
  });

  it('in percentuale: devono sommare 100; le quantità si calcolano sul server e le percentuali restano salvate', async () => {
    expect((await ownerA.put(stock(storeA, `/${hamburger}/${DAY}`)).send({ mode: 'percent', total: 40, percent: { shop: 50, phone: 30, online: 30 } })).status).toBe(400);
    const res = await ownerA.put(stock(storeA, `/${hamburger}/${DAY}`)).send({ mode: 'percent', total: 40, percent: { shop: 50, phone: 25, online: 25 } });
    expect(res.status).toBe(201);
    expect(res.body.plan).toMatchObject({ unit: 'pz', baseUnit: 'pz', alloc: { shop: 20, phone: 10, online: 10 }, percent: { shop: 50, phone: 25, online: 25 } });
  });

  it('input non validi => 400: decimali, negativi, enormi, campi extra, modalità sconosciuta, data o id non validi', async () => {
    const url = stock(storeA, `/${salsiccia}/${DAY}`);
    for (const body of [
      { mode: 'qty', total: 1.5, alloc: { shop: 1.5, phone: 0, online: 0 } },
      { mode: 'qty', total: -1, alloc: { shop: -1, phone: 0, online: 0 } },
      { mode: 'qty', total: 20_000_000, alloc: { shop: 20_000_000, phone: 0, online: 0 } },
      { mode: 'qty', total: 10, alloc: { shop: 10, phone: 0, online: 0 }, storeId: storeB },
      { mode: 'qty', total: 10, alloc: { shop: 10, phone: 0, online: 0 }, reserved: { phone: 0, online: 0 } },
      { mode: 'tutto', total: 10 },
      { mode: 'percent', total: 10, percent: { shop: 100.5, phone: 0, online: -0.5 } },
    ]) expect((await ownerA.put(url).send(body)).status, JSON.stringify(body)).toBe(400);
    const ok = { mode: 'qty', total: 10, alloc: { shop: 10, phone: 0, online: 0 } };
    expect((await ownerA.put(stock(storeA, `/${salsiccia}/2026-02-30`)).send(ok)).status).toBe(400);
    expect((await ownerA.put(stock(storeA, `/abc/${DAY}`)).send(ok)).status).toBe(400);
    expect((await ownerA.get(stock(storeA, '?date=domani'))).status).toBe(400);
    expect((await ownerA.get(stock(storeA))).status).toBe(400);
  });

  it('prodotto senza unità => 400 con messaggio chiaro', async () => {
    const p = await Product.create({ storeId: storeA, name: 'Senza unità', slug: 'senza-unita', unit: null });
    const res = await ownerA.put(stock(storeA, `/${p._id}/${DAY}`)).send({ mode: 'qty', total: 10, alloc: { shop: 10, phone: 0, online: 0 } });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/unità del prodotto/);
    await Product.deleteOne({ _id: p._id });
  });

  it('non si scende sotto il già prenotato (409) e non si elimina un giorno con prenotazioni', async () => {
    await StockPlan.updateOne({ storeId: storeA, productId: salsiccia, date: DAY }, { $set: { 'reserved.online': 3000 } });
    const tooLow = await ownerA.put(stock(storeA, `/${salsiccia}/${DAY}`)).send({ mode: 'qty', total: 18_000, alloc: { shop: 14_000, phone: 2000, online: 2000 } });
    expect(tooLow.status).toBe(409);
    expect(tooLow.body.reserved).toEqual({ phone: 0, online: 3000 });
    expect((await ownerA.put(stock(storeA, `/${salsiccia}/${DAY}`)).send({ mode: 'qty', total: 18_000, alloc: { shop: 12_000, phone: 3000, online: 3000 } })).status).toBe(200);
    const plan = await StockPlan.findOne({ storeId: storeA, productId: salsiccia, date: DAY }).lean();
    expect(plan?.reserved?.online).toBe(3000); // le prenotazioni non si azzerano modificando la quota

    expect((await ownerA.del(stock(storeA, `/${salsiccia}/${DAY}`))).status).toBe(409);
    expect(await StockPlan.exists({ storeId: storeA, productId: salsiccia, date: DAY })).toBeTruthy();
    expect((await ownerA.del(stock(storeA, `/${hamburger}/${DAY}`))).status).toBe(204);
    expect((await ownerA.del(stock(storeA, `/${hamburger}/${DAY}`))).status).toBe(404);
  });

  it('copia di un giorno: non sovrascrive i prodotti già pianificati e non copia le prenotazioni', async () => {
    const NEXT = '2026-12-02';
    await ownerA.put(stock(storeA, `/${hamburger}/${DAY}`)).send({ mode: 'qty', total: 30, alloc: { shop: 20, phone: 5, online: 5 } });
    await ownerA.put(stock(storeA, `/${hamburger}/${NEXT}`)).send({ mode: 'qty', total: 99, alloc: { shop: 99, phone: 0, online: 0 } });
    const res = await ownerA.post(stock(storeA, '/copy')).send({ from: DAY, to: NEXT });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ copied: 1, skipped: 1 });
    const next = await StockPlan.find({ storeId: storeA, date: NEXT }).lean();
    expect(next.find((p) => String(p.productId) === hamburger)?.total).toBe(99);
    const copiedSalsiccia = next.find((p) => String(p.productId) === salsiccia);
    expect(copiedSalsiccia).toMatchObject({ total: 18_000, reserved: { phone: 0, online: 0 } });
    expect((await ownerA.post(stock(storeA, '/copy')).send({ from: DAY, to: DAY })).status).toBe(400);
  });

  it('eliminando un prodotto si eliminano anche le sue disponibilità', async () => {
    const p = await admin.post(`/admin/stores/${storeA}/products`).send({ name: 'Temporaneo', unit: 'pz' });
    await ownerA.put(stock(storeA, `/${p.body.product.id}/${DAY}`)).send({ mode: 'qty', total: 5, alloc: { shop: 5, phone: 0, online: 0 } });
    expect((await admin.del(`/admin/stores/${storeA}/products/${p.body.product.id}`)).status).toBe(204);
    expect(await StockPlan.exists({ productId: p.body.product.id })).toBeNull();
  });
});

describe('riepilogo per canale', () => {
  it('quote, prenotato, residuo e % usata per prodotto; totali separati per grammi e pezzi', async () => {
    const res = await ownerA.get(stock(storeA, `/summary?date=${DAY}`));
    expect(res.status).toBe(200);
    const s = res.body.rows.find((r: { productId: string }) => r.productId === salsiccia);
    expect(s).toMatchObject({
      name: 'Salsiccia', unit: 'kg', baseUnit: 'g', total: 18_000,
      channels: {
        shop: { alloc: 12_000, sharePercent: 66.7 },
        phone: { alloc: 3000, reserved: 0, remaining: 3000, usedPercent: 0 },
        online: { alloc: 3000, reserved: 3000, remaining: 0, usedPercent: 100 },
      },
    });
    expect(res.body.totals.g).toMatchObject({ total: 18_000, alloc: { shop: 12_000, phone: 3000, online: 3000 }, reserved: { phone: 0, online: 3000 } });
    expect(res.body.totals.pz).toMatchObject({ total: 30, alloc: { shop: 20, phone: 5, online: 5 } });
    expect(res.body.productsWithoutPlan).toBe(3);
  });
});

describe('isolamento tra negozi (controllo lato server)', () => {
  it('owner di B: le route di A rispondono 404 anche cambiando l\'id; nessun effetto su A', async () => {
    await admin.patch(`/admin/stores/${storeB}`).send({ modules: { orders: true } });
    const before = JSON.stringify(await StockPlan.find({ storeId: storeA }).sort({ _id: 1 }).lean());
    const ok = { mode: 'qty', total: 10, alloc: { shop: 10, phone: 0, online: 0 } };
    for (const res of [
      await ownerB.get(stock(storeA, `?date=${DAY}`)),
      await ownerB.get(stock(storeA, `/summary?date=${DAY}`)),
      await ownerB.put(stock(storeA, `/${salsiccia}/${DAY}`)).send(ok),
      await ownerB.del(stock(storeA, `/${salsiccia}/${DAY}`)),
      await ownerB.post(stock(storeA, '/copy')).send({ from: DAY, to: '2026-12-09' }),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
    // Prodotto di A passando dal proprio negozio B => 404, nessun piano creato.
    expect((await ownerB.put(stock(storeB, `/${salsiccia}/${DAY}`)).send(ok)).status).toBe(404);
    expect(await StockPlan.exists({ storeId: storeB, productId: salsiccia })).toBeNull();
    expect(JSON.stringify(await StockPlan.find({ storeId: storeA }).sort({ _id: 1 }).lean())).toBe(before);

    // Nel proprio negozio funziona e vede solo i propri prodotti.
    expect((await ownerB.put(stock(storeB, `/${prodottoB}/${DAY}`)).send(ok)).status).toBe(201);
    const list = await ownerB.get(stock(storeB, `?date=${DAY}`));
    expect(list.body.items.map((i: { product: { id: string } }) => i.product.id)).toEqual([prodottoB]);
  });

  it('l\'admin gestisce le disponibilità di qualunque negozio con il modulo attivo', async () => {
    for (const [storeId, productId] of [[storeA, hamburger], [storeB, prodottoB]]) {
      expect((await admin.put(stock(storeId, `/${productId}/2026-12-10`)).send({ mode: 'percent', total: 10, percent: { shop: 100, phone: 0, online: 0 } })).status).toBe(201);
    }
  });

  it('senza login => 401; senza Origin le scritture => 403', async () => {
    expect((await request(app).get(v1(stock(storeA, `?date=${DAY}`)))).status).toBe(401);
    const cookie = (await login(OWNER_A));
    expect((await request(app).put(v1(stock(storeA, `/${salsiccia}/${DAY}`))).set('Cookie', cookie)
      .send({ mode: 'qty', total: 10, alloc: { shop: 10, phone: 0, online: 0 } })).status).toBe(403);
  });
});
