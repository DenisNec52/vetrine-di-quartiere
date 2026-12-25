import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Due difetti trovati nella revisione del 24/12: quota scritta in un'unità diversa da quella del prodotto
// e ordine anonimizzato che, modificato, non veniva più cancellato. Password fittizie, valide solo qui.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { addDays, anonymizeExpiredOrders, romeToday } = await import('../src/lib/orders.js');
const { Order, Product } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const DAY = addDays(romeToday(), 1);
const ADMIN = { email: 'admin.review@test.local', password: 'admin-review-password' };
const HOURS = Array.from({ length: 7 }, (_, day) => ({ day, slots: [{ open: '08:00', close: '12:00' }] }));
const SLUG = 'macelleria-esempio';
const customer = { firstName: 'Mario', lastName: 'Rossi', phone: '+39 333 1234567' };

let cookie: string;
let store: string;
let salsiccia: string;
const api = {
  post: (p: string) => request(app).post(`/api/v1${p}`).set('Cookie', cookie).set('Origin', ORIGIN),
  put: (p: string) => request(app).put(`/api/v1${p}`).set('Cookie', cookie).set('Origin', ORIGIN),
  patch: (p: string) => request(app).patch(`/api/v1${p}`).set('Cookie', cookie).set('Origin', ORIGIN),
};
const order = (quantity: number) => ({ customer, pickupDate: DAY, pickupTime: '10:30', lines: [{ productId: salsiccia, quantity }] });

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_review');
  await seedStores(await loadSeedFiles(FIXTURES));
  await createAdminIfMissing(ADMIN.email, ADMIN.password);
  const login = await request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send(ADMIN);
  cookie = (login.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('sid='))!.split(';')[0];
  const list = await request(app).get('/api/v1/admin/stores').set('Cookie', cookie);
  store = list.body.stores.find((s: { slug: string }) => s.slug === SLUG).id;
  salsiccia = String((await Product.findOne({ storeId: store, slug: 'salsiccia' }).lean())!._id);
  expect((await api.patch(`/admin/stores/${store}`).send({ modules: { orders: true }, openingHours: HOURS })).status).toBe(200);
  expect((await api.patch(`/admin/stores/${store}/ordering`).send({ onlineEnabled: true })).status).toBe(200);
  // 10 kg al telefono e 10 kg online.
  expect((await api.put(`/admin/stores/${store}/stock/${salsiccia}/${DAY}`)
    .send({ mode: 'qty', total: 20_000, alloc: { shop: 0, phone: 10_000, online: 10_000 } })).status).toBe(201);
});

afterAll(async () => {
  await disconnectDb();
});

describe('ordine anonimizzato e poi modificato', () => {
  it('i nuovi dati del cliente tornano a essere cancellati alla scadenza', async () => {
    const created = await api.post(`/admin/stores/${store}/orders`).send(order(1000));
    expect(created.status).toBe(201);
    const { id } = created.body.order;
    await anonymizeExpiredOrders(new Date(Date.now() + 200 * 86_400_000));
    expect((await api.put(`/admin/stores/${store}/orders/${id}`).send(order(1000))).status).toBe(200);
    expect((await Order.findById(id).lean())!.anonymizedAt).toBeNull();
    await anonymizeExpiredOrders(new Date(Date.now() + 200 * 86_400_000));
    expect((await Order.findById(id).lean())!.customer!.phone).toBeNull();
  });
});

describe('unità del prodotto cambiata dopo aver scritto la quota', () => {
  beforeAll(async () => {
    // La quota del giorno è in grammi; il prodotto ora si vende a pezzi.
    expect((await api.patch(`/admin/stores/${store}/products/${salsiccia}`).send({ unit: 'pz' })).status).toBe(200);
  });

  it('la vetrina non lo dà per disponibile', async () => {
    const res = await request(app).get(`/api/v1/public/stores/${SLUG}/ordering`);
    expect(res.body.days.find((d: { date: string }) => d.date === DAY).availability[salsiccia]).toBe('unavailable');
  });

  it('i grammi non diventano pezzi ordinabili', async () => {
    const res = await request(app).post(`/api/v1/public/stores/${SLUG}/orders`).set('Origin', ORIGIN)
      .send({ ...order(500), privacyAccepted: true });
    expect(res.status).toBe(409);
  });
});
