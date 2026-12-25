import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Limite degli ordini dalla vetrina: al massimo 5 ogni 15 minuti per IP (ORDER_RATE_LIMIT_MAX). Gli altri file
// lo alzano a 1000 (vitest.config.ts); qui si toglie per provare il valore predefinito, letto da env.ts all'import.
// Password fittizie, valide solo in questi test.
delete process.env.ORDER_RATE_LIMIT_MAX;

const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { addDays, romeToday } = await import('../src/lib/orders.js');
const { env } = await import('../src/env.js');
const { Order, Product } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const v1 = (p: string) => `/api/v1${p}`;
const DAY = addDays(romeToday(), 1);
const SLUG = 'macelleria-esempio';
const ADMIN = { email: 'admin.limite@test.local', password: 'admin-limite-password' };
const HOURS = Array.from({ length: 7 }, (_, day) => ({ day, slots: [{ open: '08:00', close: '12:00' }] }));

async function login(acc: { email: string; password: string }) {
  const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(acc);
  expect(res.status, `login ${acc.email}`).toBe(200);
  return ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith('sid='))!.split(';')[0];
}

let storeA: string;
let hamburger: string; // pz, quota online 10
const order = (quantity: number, extra: object = {}) => ({
  customer: { firstName: 'Mario', lastName: 'Rossi', phone: '333 111 2222' },
  pickupDate: DAY, pickupTime: '09:00', lines: [{ productId: hamburger, quantity }], privacyAccepted: true, website: '', ...extra,
});
const send = (body: object) => request(app).post(v1(`/public/stores/${SLUG}/orders`)).set('Origin', ORIGIN).send(body);

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_order_limit');
  await seedStores(await loadSeedFiles(FIXTURES));
  await createAdminIfMissing(ADMIN.email, ADMIN.password);
  const cookie = await login(ADMIN);
  const api = {
    get: (p: string) => request(app).get(v1(p)).set('Cookie', cookie),
    patch: (p: string) => request(app).patch(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
    put: (p: string) => request(app).put(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  };
  storeA = (await api.get('/admin/stores')).body.stores.find((s: { slug: string }) => s.slug === SLUG).id;
  hamburger = String((await Product.findOne({ storeId: storeA, slug: 'hamburger-di-bovino' }).lean())!._id);
  expect((await api.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true }, openingHours: HOURS })).status).toBe(200);
  expect((await api.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: true })).status).toBe(200);
  expect((await api.put(`/admin/stores/${storeA}/stock/${hamburger}/${DAY}`).send({ mode: 'qty', total: 30, alloc: { shop: 20, phone: 0, online: 10 } })).status).toBe(201);
});

afterAll(async () => {
  await disconnectDb();
});

describe('limite degli ordini per IP', () => {
  it('il valore predefinito è 5', () => {
    expect(env.ORDER_RATE_LIMIT_MAX).toBe(5);
  });

  it('i 409 di quota non contano, i 400 sì; al sesto ordine 429 con messaggio chiaro e nessun ordine in più', async () => {
    // Oltre la quota online: rifiutati ma non consumano il limite (il cliente può correggere e riprovare).
    for (let i = 0; i < 3; i++) expect((await send(order(50))).status).toBe(409);
    // Dati non validi: contano.
    expect((await send(order(1, { privacyAccepted: false }))).status).toBe(400);
    for (let i = 0; i < 4; i++) expect((await send(order(1))).status, `ordine ${i + 1}`).toBe(201);

    const blocked = await send(order(1));
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Troppi ordini in poco tempo: riprova più tardi o chiama il negozio' });
    expect(await Order.countDocuments({ storeId: storeA, channel: 'online' })).toBe(4);
    // Anche un ordine che sarebbe 409 ora è bloccato prima di essere valutato.
    expect((await send(order(50))).status).toBe(429);
  });
});
