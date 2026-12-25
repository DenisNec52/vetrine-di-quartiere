import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Chiusure e ferie, offerta in vetrina, link recensioni, tipi di negozio, statistiche di visita.
// Password fittizie, valide solo in questi test.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { addDays, romeToday } = await import('../src/lib/orders.js');
const { isClosedOn, activeOffer } = await import('../src/lib/storeExtras.js');
const { Category, PageView, Product } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
const v1 = (p: string) => `/api/v1${p}`;
const SLUG = 'macelleria-esempio';
const TODAY = romeToday();
const DAY = addDays(TODAY, 1);

const ADMIN = { email: 'admin.extra@test.local', password: 'admin-extra-password' };
const OWNER_A = { email: 'owner.extra.a@test.local', password: 'owner-extra-a-password' };
const OWNER_B = { email: 'owner.extra.b@test.local', password: 'owner-extra-b-password' };

async function login(acc: { email: string; password: string }) {
  const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(acc);
  expect(res.status, `login ${acc.email}`).toBe(200);
  return ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith('sid='))!.split(';')[0];
}
const as = (cookie: string) => ({
  get: (p: string) => request(app).get(v1(p)).set('Cookie', cookie),
  post: (p: string) => request(app).post(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  patch: (p: string) => request(app).patch(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
});
const pub = (p: string) => request(app).get(v1(`/public${p}`));
const visit = (body: object, ua = UA) => request(app).post(v1(`/public/stores/${SLUG}/visit`)).set('Origin', ORIGIN).set('User-Agent', ua).send(body);

let admin: ReturnType<typeof as>;
let ownerA: ReturnType<typeof as>;
let ownerB: ReturnType<typeof as>;
let storeA: string;
let storeB: string;

const HOURS = Array.from({ length: 7 }, (_, day) => ({ day, slots: [{ open: '08:00', close: '12:00' }] }));

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_extras');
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
});

afterAll(async () => {
  await disconnectDb();
});

describe('regole', () => {
  it('chiusura con estremi compresi; offerta visibile fino al giorno indicato', () => {
    const c = [{ from: '2026-12-24', to: '2026-12-26', note: null }];
    expect(isClosedOn(c, '2026-12-24')).toBe(true);
    expect(isClosedOn(c, '2026-12-26')).toBe(true);
    expect(isClosedOn(c, '2026-12-27')).toBe(false);
    expect(activeOffer({ validUntil: '2026-12-01' }, '2026-12-01')).not.toBeNull();
    expect(activeOffer({ validUntil: '2026-12-01' }, '2026-12-02')).toBeNull();
    expect(activeOffer({ validUntil: null }, '2030-01-01')).not.toBeNull();
  });
});

describe('impostazioni dell’owner', () => {
  it('salva chiusure, offerta e link recensioni; la vetrina mostra solo chiusure future e offerte valide', async () => {
    const res = await ownerA.patch(`/admin/stores/${storeA}`).send({
      closures: [
        { from: addDays(TODAY, -10), to: addDays(TODAY, -5), note: 'passata' },
        { from: DAY, to: DAY, note: 'Inventario' },
      ],
      offer: { title: 'Arrosto di vitello', text: 'Solo questa settimana', priceText: '18 €/kg', validUntil: addDays(TODAY, 3) },
      reviewUrl: 'https://g.page/r/macelleria-esempio/review',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { store } = (await pub(`/stores/${SLUG}`)).body;
    expect(store.closures).toEqual([{ from: DAY, to: DAY, note: 'Inventario' }]);
    expect(store.offer.title).toBe('Arrosto di vitello');
    expect(store.reviewUrl).toBe('https://g.page/r/macelleria-esempio/review');

    await ownerA.patch(`/admin/stores/${storeA}`).send({ offer: { title: 'Scaduta', validUntil: addDays(TODAY, -1) } });
    expect((await pub(`/stores/${SLUG}`)).body.store.offer).toBeNull();
    expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ offer: null })).status).toBe(200);
  });

  it('link recensioni solo https di Google; chiusura con fine prima dell’inizio => 400', async () => {
    for (const reviewUrl of ['https://evil.example/review', 'http://g.page/r/x', 'javascript:alert(1)', 'https://google.com.evil.example/x', 'https://evilgoogle.com/x']) {
      expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ reviewUrl })).status, reviewUrl).toBe(400);
    }
    for (const ok of ['https://maps.app.goo.gl/abc', 'https://www.google.com/maps/place/x', 'https://search.google.com/local/writereview?placeid=x']) {
      expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ reviewUrl: ok })).status, ok).toBe(200);
    }
    expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ closures: [{ from: DAY, to: TODAY }] })).status).toBe(400);
  });

  it('l’owner di un altro negozio non modifica le chiusure', async () => {
    expect((await ownerB.patch(`/admin/stores/${storeA}`).send({ closures: [] })).status).toBe(404);
  });
});

describe('ordini online nei giorni di chiusura', () => {
  it('giorno chiuso: nessuna fascia e ordine rifiutato', async () => {
    await admin.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true }, openingHours: HOURS });
    expect((await ownerA.patch(`/admin/stores/${storeA}/ordering`).send({ onlineEnabled: true })).status).toBe(200);
    const { body } = await pub(`/stores/${SLUG}/ordering`);
    const day = body.days.find((d: { date: string }) => d.date === DAY);
    expect(day).toMatchObject({ closed: true, slots: [] });
    const productId = String((await Product.findOne({ storeId: storeA, unit: 'kg' }).lean())!._id);
    const res = await request(app).post(v1(`/public/stores/${SLUG}/orders`)).set('Origin', ORIGIN).send({
      customer: { firstName: 'Giulia', lastName: 'Rossi', phone: '333 765 4321' },
      pickupDate: DAY, pickupTime: '09:00', lines: [{ productId, quantity: 500 }], privacyAccepted: true, website: '',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Il negozio è chiuso quel giorno');
  });
});

describe('tipi di negozio', () => {
  it('panetteria: categorie già pronte alla creazione', async () => {
    const res = await admin.post('/admin/stores').send({ name: 'Forno di Prova', slug: 'forno-di-prova', kind: 'panetteria' });
    expect(res.status).toBe(201);
    const cats = await Category.find({ storeId: res.body.store.id }).sort({ sortOrder: 1 }).lean();
    expect(cats.map((c) => c.slug)).toEqual(['pane', 'focacce-e-pizze', 'dolci', 'biscotti', 'grissini-e-cracker']);
    expect((await admin.post('/admin/stores').send({ name: 'X', slug: 'x-prova', kind: 'gioielleria' })).status).toBe(400);
  });

  it('il tipo resta salvato, esce in vetrina e lo cambia solo l\'admin', async () => {
    expect((await pub('/stores/forno-di-prova')).body.store.kind).toBe('panetteria');
    expect((await pub(`/stores/${SLUG}`)).body.store.kind).toBeNull(); // negozio creato prima: nessun tipo
    expect((await admin.patch(`/admin/stores/${storeA}`).send({ kind: 'macelleria' })).status).toBe(200);
    expect((await pub(`/stores/${SLUG}`)).body.store.kind).toBe('macelleria');
    expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ kind: 'panetteria' })).status).toBe(400);
    expect((await admin.patch(`/admin/stores/${storeA}`).send({ kind: 'gioielleria' })).status).toBe(400);
  });
});

describe('elenco pubblico dei negozi (home e sitemap)', () => {
  it('solo negozi attivi, pagine prodotto pubblicate e guide pubblicate; nessun dato interno', async () => {
    const product = await Product.findOne({ storeId: storeA }).lean();
    await Product.updateOne({ _id: product!._id }, { $set: { pagePublished: true } });
    expect((await admin.patch(`/admin/stores/${storeB}`).send({ isActive: false })).status).toBe(200);

    const res = await pub('/directory');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    const slugs = res.body.stores.map((s: { slug: string }) => s.slug);
    expect(slugs).toContain(SLUG);
    expect(slugs).not.toContain('negozio-test');
    const a = res.body.stores.find((s: { slug: string }) => s.slug === SLUG);
    expect(a).toMatchObject({ name: expect.any(String), kind: 'macelleria', updatedAt: expect.any(String) });
    expect(a.products).toContainEqual({ slug: product!.slug, updatedAt: expect.any(String) });
    expect(a.guides).toEqual([]); // modulo guide spento
    for (const leak of ['modules', 'ordering', 'phone', 'storeId', '_id', 'passwordHash']) expect(JSON.stringify(res.body)).not.toContain(leak);
    expect((await admin.patch(`/admin/stores/${storeB}`).send({ isActive: true })).status).toBe(200);
  });
});

describe('statistiche', () => {
  it('pagine aperte e visitatori unici; i bot non contano; prodotti più visti', async () => {
    await PageView.deleteMany({});
    expect((await visit({ page: 'store' })).status).toBe(204);
    await visit({ page: 'store' });
    await visit({ page: 'product', productSlug: 'salsiccia' });
    await visit({ page: 'guide' });
    await visit({ page: 'store' }, 'Googlebot/2.1');
    expect((await visit({ page: 'store', storeId: storeB })).status).toBe(204); // campo estraneo: ignorata
    const day = await PageView.findOne({ storeId: storeA, date: TODAY }).lean();
    expect(day).toMatchObject({ visits: 1, views: 4, guideViews: 1 });

    const stats = await ownerA.get(`/admin/stores/${storeA}/stats`);
    expect(stats.status).toBe(200);
    expect(stats.body.days).toHaveLength(30);
    expect(stats.body.days.at(-1)).toMatchObject({ date: TODAY, visits: 1, views: 4 });
    expect(stats.body.topProducts).toEqual([expect.objectContaining({ name: 'Salsiccia', views: 1 })]);
  });

  it('clic sui pulsanti e visite dal QR: una volta al giorno per persona, bot e azioni sconosciute ignorati', async () => {
    const click = (action: string, ua = UA) =>
      request(app).post(v1(`/public/stores/${SLUG}/click`)).set('Origin', ORIGIN).set('User-Agent', ua).send({ action });
    for (const action of ['call', 'call', 'directions', 'order', 'share', 'review']) expect((await click(action)).status).toBe(204);
    await click('call', 'Googlebot/2.1');
    expect((await click('balla')).status).toBe(204);
    expect((await request(app).post(v1('/public/stores/non-esiste/click')).set('Origin', ORIGIN).set('User-Agent', UA).send({ action: 'call' })).status).toBe(204);
    await visit({ page: 'store', source: 'qr' });
    await visit({ page: 'store', source: 'qr' });
    expect((await visit({ page: 'store', source: 'volantino' })).status).toBe(204); // ignorata

    const day = await PageView.findOne({ storeId: storeA, date: TODAY }).lean();
    expect(day!.qrVisits).toBe(1);
    expect(day!.clicks).toEqual({ call: 1, directions: 1, order: 1, share: 1, review: 1 });
    const stats = await ownerA.get(`/admin/stores/${storeA}/stats`);
    expect(stats.body.clicks).toEqual({ call: 1, directions: 1, order: 1, share: 1, review: 1 });
    expect(stats.body.qrVisits).toBe(1);
  });

  it('l’owner di un altro negozio non vede le statistiche', async () => {
    expect((await ownerB.get(`/admin/stores/${storeA}/stats`)).status).toBe(404);
  });
});
