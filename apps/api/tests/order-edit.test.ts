import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Modifica di un ordine aperto dal pannello: cliente, giorno, ora e prodotti. Le vecchie prenotazioni tornano
// alla quota e le nuove si prenotano sullo stesso canale, tutto in una transazione. Password fittizie, valide solo qui.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { addDays, romeToday } = await import('../src/lib/orders.js');
const { Order, Product, StockPlan } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const NOT_FOUND = { error: 'Not found' };
const v1 = (p: string) => `/api/v1${p}`;
const TODAY = romeToday();
const DAY = addDays(TODAY, 1);
const DAY2 = addDays(TODAY, 2);
const SLUG = 'macelleria-esempio';

const ADMIN = { email: 'admin.edit@test.local', password: 'admin-edit-password' };
const OWNER_A = { email: 'owner.edit.a@test.local', password: 'owner-edit-a-password' };
const OWNER_B = { email: 'owner.edit.b@test.local', password: 'owner-edit-b-password' };
const HOURS = Array.from({ length: 7 }, (_, day) => ({ day, slots: [{ open: '08:00', close: '12:00' }] }));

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
});

let ownerA: ReturnType<typeof as>;
let ownerB: ReturnType<typeof as>;
let storeA: string;
let storeB: string;
let salsiccia: string; // kg, 12,90 €/kg nei test
let hamburger: string; // pz

const orders = (storeId: string, path = '') => `/admin/stores/${storeId}/orders${path}`;
const stock = (storeId: string, path = '') => `/admin/stores/${storeId}/stock${path}`;
const customer = { firstName: 'Mario', lastName: 'Rossi', phone: '+39 333 1234567' };
const body = (lines: { productId: string; quantity: number }[], extra: object = {}) =>
  ({ customer, pickupDate: DAY, pickupTime: '10:30', lines, ...extra });
const reserved = async (productId: string, date: string) =>
  (await StockPlan.findOne({ storeId: storeA, productId, date }).lean())?.reserved;

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_order_edit');
  await seedStores(await loadSeedFiles(FIXTURES));
  await createAdminIfMissing(ADMIN.email, ADMIN.password);
  const admin = as(await login(ADMIN));
  const { body: list } = await admin.get('/admin/stores');
  storeA = list.stores.find((s: { slug: string }) => s.slug === SLUG).id;
  storeB = list.stores.find((s: { slug: string }) => s.slug === 'negozio-test').id;
  for (const [acc, storeId] of [[OWNER_A, storeA], [OWNER_B, storeB]] as const) {
    expect((await admin.post('/admin/users').send({ ...acc, role: 'shop_owner', storeId })).status).toBe(201);
  }
  ownerA = as(await login(OWNER_A));
  ownerB = as(await login(OWNER_B));
  const productsA = await Product.find({ storeId: storeA }).lean();
  salsiccia = String(productsA.find((p) => p.slug === 'salsiccia')!._id);
  hamburger = String(productsA.find((p) => p.slug === 'hamburger-di-bovino')!._id);
  await Product.updateOne({ _id: salsiccia }, { $set: { priceCents: 1290 } });
  for (const storeId of [storeA, storeB]) {
    expect((await admin.patch(`/admin/stores/${storeId}`).send({ modules: { orders: true } })).status).toBe(200);
  }
  expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ openingHours: HOURS })).status).toBe(200);
  expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: true })).status).toBe(200);
  // Salsiccia: 5 kg al telefono e 2 kg online, in entrambi i giorni. Hamburger: 10 al telefono e 10 online, solo il primo giorno.
  for (const date of [DAY, DAY2]) {
    expect((await ownerA.put(stock(storeA, `/${salsiccia}/${date}`)).send({ mode: 'qty', total: 20_000, alloc: { shop: 13_000, phone: 5000, online: 2000 } })).status).toBe(201);
  }
  expect((await ownerA.put(stock(storeA, `/${hamburger}/${DAY}`)).send({ mode: 'qty', total: 30, alloc: { shop: 10, phone: 10, online: 10 } })).status).toBe(201);
});

afterAll(async () => {
  await disconnectDb();
});

describe('modifica di un ordine telefonico', () => {
  let id: string;
  let code: string;

  it('cambia cliente, giorno, ora e prodotti: la quota del vecchio giorno torna, quella del nuovo si impegna', async () => {
    const created = await ownerA.post(orders(storeA)).send(body([{ productId: salsiccia, quantity: 1000 }, { productId: hamburger, quantity: 4 }]));
    expect(created.status).toBe(201);
    ({ id, code } = created.body.order);
    expect(await reserved(salsiccia, DAY)).toEqual({ phone: 1000, online: 0 });
    expect(await reserved(hamburger, DAY)).toEqual({ phone: 4, online: 0 });

    const res = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 1500 }], {
      customer: { firstName: 'Maria', lastName: 'Bianchi', phone: '333 999 0000', note: 'Ritira la figlia' },
      pickupDate: DAY2, pickupTime: null,
    }));
    expect(res.status).toBe(200);
    const o = res.body.order;
    expect(o).toMatchObject({
      id, code, channel: 'phone', status: 'confirmed', pickupDate: DAY2, pickupTime: null, overQuota: false,
      estimatedTotalCents: 1935, hasUnpricedLines: false,
      customer: { name: 'Maria Bianchi', firstName: 'Maria', lastName: 'Bianchi', phone: '333 999 0000', note: 'Ritira la figlia', email: null },
    });
    expect(o.lines).toEqual([expect.objectContaining({ productId: salsiccia, quantity: 1500, reserved: 1500, estimateCents: 1935 })]);
    expect(o.editedAt).toEqual(expect.any(String));
    expect(o.history.map((h: { status: string }) => h.status)).toEqual(['confirmed']); // lo stato non cambia
    expect(await reserved(salsiccia, DAY)).toEqual({ phone: 0, online: 0 });
    expect(await reserved(hamburger, DAY)).toEqual({ phone: 0, online: 0 });
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: 1500, online: 0 });
    // La cancellazione dei dati del cliente segue il nuovo giorno di ritiro.
    const saved = await Order.findById(id).lean();
    expect(saved!.purgeAt.toISOString().slice(0, 10)).toBe(addDays(DAY2, 90));
  });

  it('l\'ordine può riprendersi la propria quota: tutta la quota del giorno resta usabile', async () => {
    // Prima prende tutti i 5 kg del secondo giorno, poi resta a 5 kg: le vecchie prenotazioni tornano prima del controllo.
    expect((await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 5000 }], { pickupDate: DAY2 }))).status).toBe(200);
    const again = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 5000 }], { pickupDate: DAY2 }));
    expect(again.status).toBe(200);
    expect(again.body.order.overQuota).toBe(false);
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: 5000, online: 0 });
  });

  it('oltre la quota: 409 con cosa manca e niente cambia; con "salva comunque" passa ed è segnato oltre quota', async () => {
    const before = await Order.findById(id).lean();
    const res = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 6000 }], { pickupDate: DAY2 }));
    expect(res.status).toBe(409);
    expect(res.body.canOverride).toBe(true);
    expect(res.body.shortages).toEqual([{ productId: salsiccia, name: 'Salsiccia', requested: 6000, available: 5000 }]);
    expect(await Order.findById(id).lean()).toEqual(before);
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: 5000, online: 0 });

    const forced = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 6000 }], { pickupDate: DAY2, allowOverQuota: true }));
    expect(forced.status).toBe(200);
    expect(forced.body.order.overQuota).toBe(true);
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: 6000, online: 0 });
    // Tornando entro la quota il segno sparisce.
    const back = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 2000 }], { pickupDate: DAY2 }));
    expect(back.body.order.overQuota).toBe(false);
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: 2000, online: 0 });
  });

  it('l\'annullamento dopo una modifica restituisce le quantità nuove, non quelle vecchie', async () => {
    expect((await ownerA.patch(orders(storeA, `/${id}/status`)).send({ status: 'cancelled' })).status).toBe(200);
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: 0, online: 0 });
    expect(await reserved(salsiccia, DAY)).toEqual({ phone: 0, online: 0 });
  });

  it('ordini ritirati o annullati non si modificano', async () => {
    const r = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 100 }]));
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/annullato non si può modificare/);
    const { body: { order } } = await ownerA.post(orders(storeA)).send(body([{ productId: salsiccia, quantity: 100 }]));
    expect((await ownerA.patch(orders(storeA, `/${order.id}/status`)).send({ status: 'picked_up' })).status).toBe(200);
    const picked = await ownerA.put(orders(storeA, `/${order.id}`)).send(body([{ productId: salsiccia, quantity: 200 }]));
    expect(picked.status).toBe(409);
    expect(picked.body.error).toMatch(/ritirato non si può modificare/);
    expect(await reserved(salsiccia, DAY)).toEqual({ phone: 100, online: 0 });
  });
});

describe('modifica di un ordine online', () => {
  it('si riprenota sulla quota online; email e richiesta di account restano', async () => {
    const created = await request(app).post(v1(`/public/stores/${SLUG}/orders`)).set('Origin', ORIGIN).send({
      customer: { firstName: 'Giulia', lastName: 'Verdi', phone: '333 765 4321' }, pickupDate: DAY, pickupTime: '09:00',
      lines: [{ productId: salsiccia, quantity: 500 }], privacyAccepted: true, website: '', accountRequest: { email: 'giulia@example.it' },
    });
    expect(created.status).toBe(201);
    const saved = await Order.findOne({ code: created.body.order.code }).lean();
    const id = String(saved!._id);
    expect(await reserved(salsiccia, DAY)).toEqual({ phone: 100, online: 500 });

    // La quota telefono non conta: online restano 1,5 kg.
    const tooMuch = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 2500 }], { customer: { firstName: 'Giulia', lastName: 'Verdi', phone: '333 765 4321' } }));
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.shortages[0]).toMatchObject({ requested: 2500, available: 2000 });

    const res = await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 2000 }, { productId: hamburger, quantity: 3 }], {
      customer: { firstName: 'Giulia', lastName: 'Verdi', phone: '333 765 4321' },
    }));
    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({ channel: 'online', status: 'received', customer: { email: 'giulia@example.it', wantsAccount: true } });
    expect(await reserved(salsiccia, DAY)).toEqual({ phone: 100, online: 2000 });
    expect(await reserved(hamburger, DAY)).toEqual({ phone: 0, online: 3 });
  });
});

describe('regole e isolamento', () => {
  it('input non validi => 400 senza modifiche', async () => {
    const o = await Order.findOne({ storeId: storeA, status: 'received' }).lean();
    const id = String(o!._id);
    const line = [{ productId: salsiccia, quantity: 100 }];
    for (const b of [
      body(line, { pickupDate: addDays(TODAY, -1) }),
      body(line, { pickupDate: addDays(TODAY, 61) }),
      body([]),
      body([{ productId: salsiccia, quantity: 1.5 }]),
      body(line, { customer: { firstName: 'Mario', lastName: 'Rossi' } }),
      body(line, { status: 'picked_up' }),
      body(line, { channel: 'phone' }),
    ]) expect((await ownerA.put(orders(storeA, `/${id}`)).send(b)).status, JSON.stringify(b)).toBe(400);
    expect((await ownerA.put(orders(storeA, '/abc')).send(body(line))).status).toBe(400);
    expect(await Order.findById(id).lean()).toEqual(o);
  });

  it('owner di B: l\'ordine di A non si raggiunge (404) e nulla cambia; prodotto di un altro negozio => 400', async () => {
    const o = await Order.findOne({ storeId: storeA, status: 'received' }).lean();
    const id = String(o!._id);
    for (const res of [
      await ownerB.put(orders(storeA, `/${id}`)).send(body([{ productId: salsiccia, quantity: 100 }])),
      await ownerB.put(orders(storeB, `/${id}`)).send(body([{ productId: salsiccia, quantity: 100 }])),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
    const prodottoB = String((await Product.findOne({ storeId: storeB }).lean())!._id);
    expect((await ownerA.put(orders(storeA, `/${id}`)).send(body([{ productId: prodottoB, quantity: 1 }], { allowOverQuota: true }))).status).toBe(400);
    expect(await Order.findById(id).lean()).toEqual(o);
  });

  it('modifiche in parallelo dello stesso ordine: le prenotazioni restano uguali a quanto segnato nell\'ordine', async () => {
    const { body: { order } } = await ownerA.post(orders(storeA)).send(body([{ productId: salsiccia, quantity: 1000 }], { pickupDate: DAY2 }));
    const results = await Promise.all([1500, 2000, 2500, 3000].map((quantity) =>
      ownerA.put(orders(storeA, `/${order.id}`)).send(body([{ productId: salsiccia, quantity }], { pickupDate: DAY2 }))));
    for (const r of results) expect([200, 409]).toContain(r.status);
    const final = await Order.findById(order.id).lean();
    expect(await reserved(salsiccia, DAY2)).toEqual({ phone: final!.lines[0].reserved, online: 0 });
  });
});
