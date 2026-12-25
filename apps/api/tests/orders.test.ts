import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Modulo ordini, fase 2: ordini telefonici inseriti dall'owner, prenotati sulla quota "telefono" in
// transazione. Password fittizie, valide solo in questi test.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { addDays, anonymizeExpiredOrders, lineEstimate, romeToday } = await import('../src/lib/orders.js');
const { Order, Product, StockPlan } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const NOT_FOUND = { error: 'Not found' };
const v1 = (p: string) => `/api/v1${p}`;
const TODAY = romeToday();
const DAY = addDays(TODAY, 1);

const ADMIN = { email: 'admin.orders@test.local', password: 'admin-orders-password' };
const OWNER_A = { email: 'owner.orders.a@test.local', password: 'owner-orders-a-password' };
const OWNER_B = { email: 'owner.orders.b@test.local', password: 'owner-orders-b-password' };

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
let storeA: string;
let storeB: string;
let salsiccia: string; // kg, 12,90 €/kg nei test
let hamburger: string; // pz, senza prezzo
let costine: string; // senza disponibilità nel giorno
let prodottoB: string;

const orders = (storeId: string, path = '') => `/admin/stores/${storeId}/orders${path}`;
const stock = (storeId: string, path = '') => `/admin/stores/${storeId}/stock${path}`;
const customer = { firstName: 'Mario', lastName: 'Rossi', phone: '+39 333 1234567' };
const phoneOrder = (lines: { productId: string; quantity: number }[], extra: object = {}) =>
  ({ customer, pickupDate: DAY, pickupTime: '10:30', lines, ...extra });
const reservedPhone = async (productId: string, date = DAY) =>
  (await StockPlan.findOne({ storeId: storeA, productId, date }).lean())?.reserved?.phone;

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_orders');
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
  const productsA = await Product.find({ storeId: storeA }).lean();
  salsiccia = String(productsA.find((p) => p.slug === 'salsiccia')!._id);
  hamburger = String(productsA.find((p) => p.slug === 'hamburger-di-bovino')!._id);
  costine = String(productsA.find((p) => p.unit && p.slug !== 'salsiccia' && p.slug !== 'hamburger-di-bovino')!._id);
  prodottoB = String((await Product.findOne({ storeId: storeB }).lean())!._id);
  await Product.updateOne({ _id: salsiccia }, { $set: { priceCents: 1290 } });
});

afterAll(async () => {
  await disconnectDb();
});

describe('calcoli', () => {
  it('stima per riga: prezzo per unità di vendita, arrotondato al centesimo; senza prezzo => null', () => {
    expect(lineEstimate(1290, 1500, 'kg')).toBe(1935); // 1,5 kg a 12,90 €/kg
    expect(lineEstimate(250, 300, 'etto')).toBe(750); // 3 etti a 2,50 €/etto
    expect(lineEstimate(180, 4, 'pz')).toBe(720);
    expect(lineEstimate(null, 4, 'pz')).toBeNull();
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('ordini telefonici', () => {
  it('modulo spento => 403', async () => {
    const res = await ownerA.get(orders(storeA, `?date=${DAY}`));
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Modulo ordini non attivo/);
    expect((await ownerA.post(orders(storeA)).send(phoneOrder([{ productId: salsiccia, quantity: 1000 }]))).status).toBe(403);
  });

  it('entro la quota: 201, confermato, codice breve, righe con copia di nome e prezzo, quota telefono impegnata', async () => {
    expect((await admin.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true } })).status).toBe(200);
    // Salsiccia 20 kg: 5 kg al telefono. Hamburger 40 pz: 10 al telefono.
    expect((await ownerA.put(stock(storeA, `/${salsiccia}/${DAY}`)).send({ mode: 'qty', total: 20_000, alloc: { shop: 10_000, phone: 5000, online: 5000 } })).status).toBe(201);
    expect((await ownerA.put(stock(storeA, `/${hamburger}/${DAY}`)).send({ mode: 'qty', total: 40, alloc: { shop: 30, phone: 10, online: 0 } })).status).toBe(201);

    const res = await ownerA.post(orders(storeA)).send(phoneOrder([{ productId: salsiccia, quantity: 1500 }, { productId: hamburger, quantity: 4 }], { customer: { ...customer, note: 'Tagliata fine' } }));
    expect(res.status).toBe(201);
    const o = res.body.order;
    expect(o).toMatchObject({ channel: 'phone', status: 'confirmed', pickupDate: DAY, pickupTime: '10:30', overQuota: false, estimatedTotalCents: 1935, hasUnpricedLines: true });
    expect(o.code).toMatch(/^[A-Z0-9]{5}$/);
    expect(o.customer).toEqual({ name: 'Mario Rossi', firstName: 'Mario', lastName: 'Rossi', phone: '+39 333 1234567', note: 'Tagliata fine', wantsAccount: false, email: null });
    expect(o.lines[0]).toMatchObject({ productId: salsiccia, name: 'Salsiccia', unit: 'kg', priceCents: 1290, quantity: 1500, reserved: 1500, estimateCents: 1935 });
    expect(o.lines[1]).toMatchObject({ unit: 'pz', quantity: 4, reserved: 4, estimateCents: null });
    expect(o.history).toHaveLength(1);
    expect(o).not.toHaveProperty('_id');
    expect(await reservedPhone(salsiccia)).toBe(1500);
    expect(await reservedPhone(hamburger)).toBe(4);
    // La quota online non si tocca.
    expect((await StockPlan.findOne({ storeId: storeA, productId: salsiccia, date: DAY }).lean())?.reserved?.online).toBe(0);

    const list = await ownerA.get(orders(storeA, `?date=${DAY}`));
    expect(list.body.orders.map((x: { id: string }) => x.id)).toContain(o.id);
    expect((await ownerA.get(orders(storeA, `/${o.id}`))).body.order.code).toBe(o.code);
  });

  it('oltre la quota: 409 con l\'elenco di cosa manca e NESSUNA riga prenotata, nessun ordine creato', async () => {
    const before = await Order.countDocuments({ storeId: storeA });
    // Salsiccia: restano 3,5 kg al telefono => 1 kg va bene. Hamburger: restano 6 => 7 non basta.
    const res = await ownerA.post(orders(storeA)).send(phoneOrder([{ productId: salsiccia, quantity: 1000 }, { productId: hamburger, quantity: 7 }]));
    expect(res.status).toBe(409);
    expect(res.body.canOverride).toBe(true);
    expect(res.body.shortages).toEqual([{ productId: hamburger, name: expect.any(String), requested: 7, available: 6 }]);
    expect(await reservedPhone(salsiccia)).toBe(1500);
    expect(await reservedPhone(hamburger)).toBe(4);
    expect(await Order.countDocuments({ storeId: storeA })).toBe(before);

    // Prodotto senza disponibilità per quel giorno: available null.
    const none = await ownerA.post(orders(storeA)).send(phoneOrder([{ productId: costine, quantity: 1 }]));
    expect(none.status).toBe(409);
    expect(none.body.shortages[0]).toMatchObject({ productId: costine, available: null });
  });

  it('l\'owner può forzare: ordine segnato "oltre quota"; senza disponibilità la riga non impegna nulla', async () => {
    const res = await ownerA.post(orders(storeA)).send(phoneOrder(
      [{ productId: hamburger, quantity: 7 }, { productId: costine, quantity: 1 }], { allowOverQuota: true, pickupTime: null }));
    expect(res.status).toBe(201);
    expect(res.body.order.overQuota).toBe(true);
    expect(res.body.order.pickupTime).toBeNull();
    expect(res.body.order.lines.map((l: { reserved: number }) => l.reserved)).toEqual([7, 0]);
    expect(await reservedPhone(hamburger)).toBe(11); // oltre la quota di 10, per scelta dell'owner
    expect(await StockPlan.exists({ storeId: storeA, productId: costine, date: DAY })).toBeNull();
    // Con la quota superata, non la si può abbassare né eliminare il giorno.
    expect((await ownerA.put(stock(storeA, `/${hamburger}/${DAY}`)).send({ mode: 'qty', total: 40, alloc: { shop: 30, phone: 10, online: 0 } })).status).toBe(409);
    expect((await ownerA.del(stock(storeA, `/${hamburger}/${DAY}`))).status).toBe(409);
  });

  it('annullamento: la quota torna disponibile una sola volta; stati finali bloccati', async () => {
    const { body } = await ownerA.post(orders(storeA)).send(phoneOrder([{ productId: salsiccia, quantity: 500 }]));
    const id = body.order.id;
    expect(await reservedPhone(salsiccia)).toBe(2000);

    // Due annullamenti contemporanei: uno solo passa, la quota torna una volta sola.
    const [r1, r2] = await Promise.all([
      ownerA.patch(orders(storeA, `/${id}/status`)).send({ status: 'cancelled' }),
      ownerA.patch(orders(storeA, `/${id}/status`)).send({ status: 'cancelled' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(await reservedPhone(salsiccia)).toBe(1500);
    const cancelled = (await ownerA.get(orders(storeA, `/${id}`))).body.order;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.history.map((h: { status: string }) => h.status)).toEqual(['confirmed', 'cancelled']);
    expect((await ownerA.patch(orders(storeA, `/${id}/status`)).send({ status: 'confirmed' })).status).toBe(409);
  });

  it('percorso confermato → pronto → ritirato; il ritirato non si annulla e non restituisce quota', async () => {
    const { body } = await ownerA.post(orders(storeA)).send(phoneOrder([{ productId: salsiccia, quantity: 250 }]));
    const id = body.order.id;
    for (const status of ['ready', 'picked_up']) {
      const r = await ownerA.patch(orders(storeA, `/${id}/status`)).send({ status });
      expect(r.status, status).toBe(200);
      expect(r.body.order.status).toBe(status);
    }
    const r = await ownerA.patch(orders(storeA, `/${id}/status`)).send({ status: 'cancelled' });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/ritirato/);
    expect(await reservedPhone(salsiccia)).toBe(1750);
    const filtered = await ownerA.get(orders(storeA, `?date=${DAY}&status=picked_up&channel=phone`));
    expect(filtered.body.orders.map((o: { id: string }) => o.id)).toEqual([id]);
  });

  it('ordini in parallelo sulla stessa quota: mai oltre il limite', async () => {
    const date = addDays(TODAY, 2);
    expect((await ownerA.put(stock(storeA, `/${salsiccia}/${date}`)).send({ mode: 'qty', total: 10_000, alloc: { shop: 5000, phone: 5000, online: 0 } })).status).toBe(201);
    const results = await Promise.all(Array.from({ length: 10 }, () =>
      ownerA.post(orders(storeA)).send({ customer, pickupDate: date, lines: [{ productId: salsiccia, quantity: 1000 }] })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    expect(await reservedPhone(salsiccia, date)).toBe(5000);
  });

  it('input non validi => 400', async () => {
    const line = [{ productId: salsiccia, quantity: 100 }];
    const bad: object[] = [
      phoneOrder(line, { pickupDate: addDays(TODAY, -1) }), // giorno passato
      phoneOrder(line, { pickupDate: addDays(TODAY, 61) }), // troppo in anticipo
      phoneOrder(line, { pickupTime: '25:00' }),
      phoneOrder([]),
      phoneOrder([{ productId: salsiccia, quantity: 0 }]),
      phoneOrder([{ productId: salsiccia, quantity: 1.5 }]),
      phoneOrder([{ productId: salsiccia, quantity: 100 }, { productId: salsiccia, quantity: 200 }]), // doppione
      phoneOrder(line, { customer: { ...customer, firstName: '  ' } }),
      phoneOrder(line, { customer: { ...customer, lastName: '' } }),
      phoneOrder(line, { customer: { firstName: 'Mario', lastName: 'Rossi' } }), // telefono obbligatorio
      phoneOrder(line, { customer: { ...customer, phone: '<script>' } }),
      phoneOrder(line, { customer: { ...customer, firstName: '<b>Mario</b>' } }),
      phoneOrder(line, { customer: { name: 'Mario Rossi', phone: '333 1234567' } }), // vecchio formato
      phoneOrder(line, { channel: 'online' }), // campo extra
      phoneOrder(line, { status: 'picked_up' }),
      phoneOrder([{ productId: 'abc', quantity: 1 }]),
    ];
    for (const b of bad) expect((await ownerA.post(orders(storeA)).send(b)).status, JSON.stringify(b)).toBe(400);
    expect((await ownerA.get(orders(storeA, '?date=ieri'))).status).toBe(400);
    expect((await ownerA.get(orders(storeA, `?date=${DAY}&status=boh`))).status).toBe(400);
    const anyId = (await Order.findOne({ storeId: storeA }).lean())!._id;
    expect((await ownerA.patch(orders(storeA, `/${anyId}/status`)).send({ status: 'perso' })).status).toBe(400);
    // Oggi è accettato.
    expect((await ownerA.post(orders(storeA)).send(phoneOrder(line, { pickupDate: TODAY, allowOverQuota: true }))).status).toBe(201);
  });

  it('riepilogo del giorno: prenotato telefono e conteggio ordini per stato', async () => {
    const { body } = await ownerA.get(stock(storeA, `/summary?date=${DAY}`));
    const row = body.rows.find((r: { productId: string }) => r.productId === salsiccia);
    expect(row.channels.phone).toMatchObject({ alloc: 5000, reserved: 1750, remaining: 3250, usedPercent: 35 });
    expect(body.orders.phone).toEqual({ active: 2, pickedUp: 1, cancelled: 1 });
    expect(body.orders.online).toEqual({ active: 0, pickedUp: 0, cancelled: 0 });
  });
});

describe('isolamento tra negozi', () => {
  it('owner di B: ordini di A irraggiungibili (404), anche con il modulo attivo su B', async () => {
    expect((await admin.patch(`/admin/stores/${storeB}`).send({ modules: { orders: true } })).status).toBe(200);
    const orderA = String((await Order.findOne({ storeId: storeA }).lean())!._id);
    for (const res of [
      await ownerB.get(orders(storeA, `?date=${DAY}`)),
      await ownerB.get(orders(storeA, `/${orderA}`)),
      await ownerB.post(orders(storeA)).send(phoneOrder([{ productId: salsiccia, quantity: 100 }])),
      await ownerB.patch(orders(storeA, `/${orderA}/status`)).send({ status: 'cancelled' }),
      // Dal proprio negozio, puntando a un ordine di A.
      await ownerB.get(orders(storeB, `/${orderA}`)),
      await ownerB.patch(orders(storeB, `/${orderA}/status`)).send({ status: 'cancelled' }),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
    expect((await Order.findById(orderA).lean())!.status).not.toBe('cancelled');
    // Prodotto di A ordinato dal negozio B => 400, nessuna prenotazione su A.
    const before = await reservedPhone(salsiccia);
    expect((await ownerB.post(orders(storeB)).send(phoneOrder([{ productId: salsiccia, quantity: 100 }], { allowOverQuota: true }))).status).toBe(400);
    expect(await reservedPhone(salsiccia)).toBe(before);
    // Il proprio prodotto, forzando, funziona.
    expect((await ownerB.post(orders(storeB)).send(phoneOrder([{ productId: prodottoB, quantity: 1 }], { allowOverQuota: true }))).status).toBe(201);
    expect((await ownerB.get(orders(storeB, `?date=${DAY}`))).body.orders).toHaveLength(1);
  });

  it('l\'admin vede gli ordini di qualunque negozio; senza login 401, senza Origin 403', async () => {
    expect((await admin.get(orders(storeA, `?date=${DAY}`))).body.orders.length).toBeGreaterThan(1);
    expect((await request(app).get(v1(orders(storeA, `?date=${DAY}`)))).status).toBe(401);
    const cookie = await login(OWNER_A);
    expect((await request(app).post(v1(orders(storeA))).set('Cookie', cookie).send(phoneOrder([{ productId: salsiccia, quantity: 1 }]))).status).toBe(403);
  });
});

describe('privacy', () => {
  it('dopo la scadenza nome, telefono e nota si cancellano; l\'ordine resta per le statistiche', async () => {
    const o = await Order.findOne({ storeId: storeA, 'customer.note': 'Tagliata fine' }).lean();
    expect(o!.purgeAt.toISOString().slice(0, 10)).toBe(addDays(DAY, 90));
    expect(await anonymizeExpiredOrders(new Date(`${addDays(TODAY, 89)}T12:00:00Z`))).toBe(0);
    await Order.updateOne({ _id: o!._id }, { $set: { purgeAt: new Date(Date.now() - 1000) } });
    expect(await anonymizeExpiredOrders()).toBe(1);
    const after = await Order.findById(o!._id).lean();
    expect(after!.customer).toEqual({ name: 'Cliente', firstName: null, lastName: null, phone: null, note: null, email: null, wantsAccount: false });
    expect(after!.anonymizedAt).toBeInstanceOf(Date);
    expect(after!.lines).toHaveLength(2);
    expect(await anonymizeExpiredOrders()).toBe(0);
  });
});
