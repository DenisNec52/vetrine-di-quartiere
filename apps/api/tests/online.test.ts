import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Modulo ordini, fase 3: ordini online dei clienti dalla vetrina, prenotati solo sulla quota online.
// Password fittizie, valide solo in questi test.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { addDays, romeToday } = await import('../src/lib/orders.js');
const { availabilityOf, orderingOf, slotsFor } = await import('../src/lib/ordering.js');
const { Order, Product, StockPlan } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const v1 = (p: string) => `/api/v1${p}`;
const TODAY = romeToday();
const DAY = addDays(TODAY, 1);
const SLUG = 'macelleria-esempio';

const ADMIN = { email: 'admin.online@test.local', password: 'admin-online-password' };
const OWNER_A = { email: 'owner.online.a@test.local', password: 'owner-online-a-password' };
const OWNER_B = { email: 'owner.online.b@test.local', password: 'owner-online-b-password' };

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
const pub = {
  get: (p: string) => request(app).get(v1(`/public${p}`)),
  post: (p: string) => request(app).post(v1(`/public${p}`)).set('Origin', ORIGIN),
};

let admin: ReturnType<typeof as>;
let ownerA: ReturnType<typeof as>;
let ownerB: ReturnType<typeof as>;
let storeA: string;
let storeB: string;
let salsiccia: string; // kg, quota online 2 kg
let hamburger: string; // pz, quota online 10
let senzaQuota: string; // nessuna disponibilità
let prodottoB: string;

const customer = { firstName: 'Giulia', lastName: "D'Angelo", phone: '333 765 4321' };
const order = (lines: { productId: string; quantity: number }[], extra: object = {}) =>
  ({ customer, pickupDate: DAY, pickupTime: '09:00', lines, privacyAccepted: true, website: '', ...extra });
const reserved = async (productId: string) => (await StockPlan.findOne({ storeId: storeA, productId, date: DAY }).lean())?.reserved;

// Tutti i giorni 08:00-12:00 => fasce da 30 minuti 08:00 ... 11:30.
const HOURS = Array.from({ length: 7 }, (_, day) => ({ day, slots: [{ open: '08:00', close: '12:00' }] }));

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_online');
  await seedStores(await loadSeedFiles(FIXTURES));
  await createAdminIfMissing(ADMIN.email, ADMIN.password);
  admin = as(await login(ADMIN));
  const { body } = await admin.get('/admin/stores');
  storeA = body.stores.find((s: { slug: string }) => s.slug === SLUG).id;
  storeB = body.stores.find((s: { slug: string }) => s.slug === 'negozio-test').id;
  for (const [acc, storeId] of [[OWNER_A, storeA], [OWNER_B, storeB]] as const) {
    expect((await admin.post('/admin/users').send({ ...acc, role: 'shop_owner', storeId })).status).toBe(201);
  }
  ownerA = as(await login(OWNER_A));
  ownerB = as(await login(OWNER_B));
  const productsA = await Product.find({ storeId: storeA }).lean();
  salsiccia = String(productsA.find((p) => p.slug === 'salsiccia')!._id);
  hamburger = String(productsA.find((p) => p.slug === 'hamburger-di-bovino')!._id);
  senzaQuota = String(productsA.find((p) => p.unit && p.isAvailable && ![salsiccia, hamburger].includes(String(p._id)))!._id);
  prodottoB = String((await Product.findOne({ storeId: storeB }).lean())!._id);
  await Product.updateOne({ _id: salsiccia }, { $set: { priceCents: 1290 } });
  expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ openingHours: HOURS })).status).toBe(200);
});

afterAll(async () => {
  await disconnectDb();
});

describe('calcoli', () => {
  it('fasce di ritiro: dentro gli orari, fine entro la chiusura; oggi solo dopo adesso + anticipo', () => {
    const o = orderingOf({}); // default: 30 minuti, chiusura 2 ore prima
    // Martedì 1 dicembre 2026, ore 10:00 in Italia (09:00 UTC).
    const now = new Date('2026-12-01T09:00:00Z');
    const hours = [{ day: 2, slots: [{ open: '08:00', close: '13:00' }, { open: '16:00', close: '17:15' }] }];
    expect(slotsFor(hours, '2026-12-01', o, now)).toEqual(['12:00', '12:30', '16:00', '16:30']);
    expect(slotsFor(hours, '2026-12-08', o, now)).toHaveLength(12); // martedì dopo: tutte
    expect(slotsFor(hours, '2026-12-02', o, now)).toEqual([]); // mercoledì chiuso
    expect(slotsFor(hours, '2026-11-30', o, now)).toEqual([]); // passato
    expect(slotsFor(hours, '2026-12-08', { ...o, slotMinutes: 60 }, now)).toEqual(['08:00', '09:00', '10:00', '11:00', '12:00', '16:00']);
  });

  it('disponibilità mostrata: mai quantità, solo quattro stati', () => {
    expect(availabilityOf(null)).toBe('unavailable');
    expect(availabilityOf({ alloc: { online: 0 } })).toBe('unavailable');
    expect(availabilityOf({ alloc: { online: 100 }, reserved: { online: 0 } })).toBe('available');
    expect(availabilityOf({ alloc: { online: 100 }, reserved: { online: 80 } })).toBe('low');
    expect(availabilityOf({ alloc: { online: 100 }, reserved: { online: 100 } })).toBe('soldout');
  });
});

describe('apertura degli ordini online', () => {
  it('chiusi finché admin (modulo) e owner (vendita online) non li aprono; la vetrina dice solo sì/no', async () => {
    expect((await pub.get(`/stores/${SLUG}/ordering`)).status).toBe(404);
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: salsiccia, quantity: 500 }]))).status).toBe(404);
    // Modulo spento: l'owner non può accendere l'online.
    expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: true })).status).toBe(403);

    expect((await admin.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true } })).status).toBe(200);
    expect((await pub.get(`/stores/${SLUG}/ordering`)).status).toBe(404); // online ancora spento
    let store = (await pub.get(`/stores/${SLUG}`)).body.store;
    expect(store.onlineOrders).toBe(false);
    expect(store).not.toHaveProperty('modules');
    expect(store).not.toHaveProperty('ordering');

    for (const bad of [{ slotMinutes: 20 }, { daysAhead: 30 }, { cutoffMinutes: -1 }, { onlineEnabled: 'si' }, { boh: 1 }]) {
      expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const on = await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: true });
    expect(on.status).toBe(200);
    expect(on.body.store.ordering).toMatchObject({ onlineEnabled: true, autoConfirm: false, slotMinutes: 30, cutoffMinutes: 120, daysAhead: 2 });
    store = (await pub.get(`/stores/${SLUG}`)).body.store;
    expect(store.onlineOrders).toBe(true);
  });

  it('owner di B non tocca le impostazioni di A', async () => {
    expect((await ownerB.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: false })).status).toBe(404);
  });
});

describe('vetrina: giorni, fasce e disponibilità', () => {
  it('giorni da oggi a +2, fasce da 30 minuti, prodotti ordinabili con il solo stato', async () => {
    expect((await ownerA.put(`/admin/stores/${storeA}/stock/${salsiccia}/${DAY}`).send({ mode: 'qty', total: 10_000, alloc: { shop: 6000, phone: 2000, online: 2000 } })).status).toBe(201);
    expect((await ownerA.put(`/admin/stores/${storeA}/stock/${hamburger}/${DAY}`).send({ mode: 'qty', total: 30, alloc: { shop: 20, phone: 0, online: 10 } })).status).toBe(201);

    const res = await pub.get(`/stores/${SLUG}/ordering`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.days.map((d: { date: string }) => d.date)).toEqual([TODAY, DAY, addDays(TODAY, 2)]);
    const day = res.body.days[1];
    expect(day.slots).toEqual(['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
    expect(day.availability[salsiccia]).toBe('available');
    expect(day.availability[hamburger]).toBe('available');
    expect(day.availability[senzaQuota]).toBe('unavailable');
    expect(res.body.privacyNotice).toMatch(/90 giorni/);
    const p = res.body.products.find((x: { id: string }) => x.id === salsiccia);
    expect(p).toEqual({ id: salsiccia, name: 'Salsiccia', unit: 'kg', priceCents: 1290, imageUrl: null, imageAlt: null, categoryId: expect.any(String) });
    // Nessuna quantità esce in pubblico.
    const raw = JSON.stringify(res.body);
    for (const leak of ['alloc', 'reserved', '2000', 'storeId']) expect(raw).not.toContain(leak);
  });
});

describe('ordine del cliente', () => {
  it('201: arriva come "ricevuto", impegna solo la quota online, il cliente vede solo il riepilogo', async () => {
    const res = await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: salsiccia, quantity: 500 }, { productId: hamburger, quantity: 2 }], { customer: { ...customer, note: 'Grazie' } }));
    expect(res.status).toBe(201);
    expect(res.body.order).toEqual({
      code: expect.stringMatching(/^[A-Z0-9]{5}$/), status: 'received', pickupDate: DAY, pickupTime: '09:00',
      lines: [
        { name: 'Salsiccia', unit: 'kg', quantity: 500, estimateCents: 645 },
        { name: expect.any(String), unit: 'pz', quantity: 2, estimateCents: null },
      ],
      estimatedTotalCents: 645, hasUnpricedLines: true,
    });
    expect(await reserved(salsiccia)).toEqual({ phone: 0, online: 500 });
    const saved = await Order.findOne({ code: res.body.order.code }).lean();
    expect(saved).toMatchObject({ channel: 'online', status: 'received', createdBy: null, customer: {
      name: "Giulia D'Angelo", firstName: 'Giulia', lastName: "D'Angelo", phone: '333 765 4321', note: 'Grazie', wantsAccount: false, email: null,
    } });

    // L'owner lo vede tra quelli da confermare e lo conferma.
    const pending = await ownerA.get(`/admin/stores/${storeA}/orders/pending`);
    expect(pending.body).toEqual({ count: 1, nextDate: DAY });
    const toConfirm = await ownerA.get(`/admin/stores/${storeA}/orders/to-confirm`);
    expect(toConfirm.status).toBe(200);
    expect(toConfirm.body.orders.map((o: { code: string }) => o.code)).toEqual([res.body.order.code]);
    expect((await ownerB.get(`/admin/stores/${storeA}/orders/to-confirm`)).status).toBe(404);
    expect((await ownerA.patch(`/admin/stores/${storeA}/orders/${saved!._id}/status`).send({ status: 'confirmed' })).status).toBe(200);
    expect((await ownerA.get(`/admin/stores/${storeA}/orders/pending`)).body.count).toBe(0);
  });

  it('oltre la quota online: 409 con i soli nomi, niente prenotato; il cliente non può forzare', async () => {
    const res = await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: salsiccia, quantity: 1000 }, { productId: hamburger, quantity: 9 }]));
    expect(res.status).toBe(409);
    expect(res.body.unavailable).toEqual([{ productId: hamburger, name: expect.any(String) }]);
    expect(JSON.stringify(res.body)).not.toMatch(/"available"|requested|canOverride/);
    expect(await reserved(salsiccia)).toEqual({ phone: 0, online: 500 });
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: hamburger, quantity: 9 }], { allowOverQuota: true }))).status).toBe(400);
    // Prodotto senza quota online.
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: senzaQuota, quantity: 1 }]))).status).toBe(409);
  });

  it('richiesta di account facoltativa: si salva l\'email e l\'owner la vede nell\'ordine', async () => {
    const res = await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: salsiccia, quantity: 250 }], { accountRequest: { email: ' Giulia@Example.IT ' } }));
    expect(res.status).toBe(201);
    expect(JSON.stringify(res.body)).not.toContain('example');
    const saved = await Order.findOne({ code: res.body.order.code }).lean();
    expect(saved!.customer).toMatchObject({ wantsAccount: true, email: 'giulia@example.it' });
    const { body } = await ownerA.get(`/admin/stores/${storeA}/orders?date=${DAY}`);
    expect(body.orders.find((o: { code: string }) => o.code === res.body.order.code).customer).toMatchObject({ wantsAccount: true, email: 'giulia@example.it' });
    // Riporta la quota come prima per i test successivi.
    expect((await ownerA.patch(`/admin/stores/${storeA}/orders/${saved!._id}/status`).send({ status: 'cancelled' })).status).toBe(200);
  });

  it('"ultimi pezzi" ed "esaurito" seguono le prenotazioni', async () => {
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: hamburger, quantity: 6 }], { pickupTime: '10:00' }))).status).toBe(201);
    let day = (await pub.get(`/stores/${SLUG}/ordering`)).body.days[1];
    expect(day.availability[hamburger]).toBe('low'); // restano 2 su 10
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: hamburger, quantity: 2 }], { pickupTime: '10:30' }))).status).toBe(201);
    day = (await pub.get(`/stores/${SLUG}/ordering`)).body.days[1];
    expect(day.availability[hamburger]).toBe('soldout');
  });

  it('input non validi o sospetti => 400; senza Origin => 403', async () => {
    const line = [{ productId: salsiccia, quantity: 100 }];
    const bad: object[] = [
      order(line, { website: 'http://spam.example' }), // campo esca riempito
      order(line, { privacyAccepted: false }),
      { ...order(line), privacyAccepted: undefined },
      order(line, { pickupTime: '09:10' }), // non è una fascia
      order(line, { pickupTime: '13:00' }), // negozio chiuso
      order(line, { pickupDate: addDays(TODAY, 3) }), // oltre i giorni ammessi
      order(line, { pickupDate: addDays(TODAY, -1) }),
      order(line, { customer: { ...customer, firstName: '' } }),
      order(line, { customer: { ...customer, lastName: ' ' } }),
      order(line, { customer: { ...customer, phone: '12' } }),
      order(line, { customer: { firstName: 'Giulia', lastName: 'Bianchi' } }), // senza telefono
      order(line, { customer: { name: 'Giulia Bianchi', phone: '333 765 4321' } }), // vecchio formato
      order(line, { accountRequest: { email: 'non-una-email' } }),
      order(line, { accountRequest: {} }),
      order(line, { accountRequest: { email: 'a@b.it', password: 'x' } }),
      order([]),
      order([{ productId: salsiccia, quantity: 100 }, { productId: salsiccia, quantity: 100 }]),
      order(Array.from({ length: 21 }, () => ({ productId: salsiccia, quantity: 1 }))),
      order([{ productId: prodottoB, quantity: 1 }]), // prodotto di un altro negozio
      order(line, { status: 'confirmed' }),
      order(line, { channel: 'phone' }),
    ];
    for (const b of bad) expect((await pub.post(`/stores/${SLUG}/orders`).send(b)).status, JSON.stringify(b)).toBe(400);

    // Prodotto nascosto in vetrina: non ordinabile.
    await Product.updateOne({ _id: salsiccia }, { $set: { isAvailable: false } });
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order(line))).status).toBe(400);
    await Product.updateOne({ _id: salsiccia }, { $set: { isAvailable: true } });

    expect((await request(app).post(v1(`/public/stores/${SLUG}/orders`)).send(order(line))).status).toBe(403);
    expect(await reserved(salsiccia)).toEqual({ phone: 0, online: 500 });
  });

  it('conferma automatica: l\'ordine nasce confermato; online spento => 404', async () => {
    expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ autoConfirm: true })).status).toBe(200);
    const res = await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: salsiccia, quantity: 100 }]));
    expect(res.body.order.status).toBe('confirmed');

    expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: false })).status).toBe(200);
    expect((await pub.get(`/stores/${SLUG}/ordering`)).status).toBe(404);
    expect((await pub.post(`/stores/${SLUG}/orders`).send(order([{ productId: salsiccia, quantity: 100 }]))).status).toBe(404);
    // Anche spegnendo il modulo (admin) si chiude tutto, qualunque sia l'impostazione dell'owner.
    expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: true })).status).toBe(200);
    expect((await admin.patch(`/admin/stores/${storeA}`).send({ modules: { orders: false } })).status).toBe(200);
    expect((await pub.get(`/stores/${SLUG}/ordering`)).status).toBe(404);
  });
});
