import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// Cloudinary simulato: i test verificano autorizzazione e validazione, senza caricare file veri.
vi.mock('../src/lib/media.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/lib/media.js')>();
  return {
    ...original,
    uploadImage: vi.fn(async (_buf: Buffer, storeId: string, kind: string) => {
      const publicId = `vetrine/${storeId}/${kind}/test-${Math.random().toString(36).slice(2)}`;
      return { url: `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/${publicId}`, publicId };
    }),
    deleteImage: vi.fn(async () => undefined),
  };
});

const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { Category, LoginAttempt, Product, Session, Store, User } = await import('../src/db/models.js');
const media = await import('../src/lib/media.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const NOT_FOUND = { error: 'Not found' };
const MISSING_ID = '000000000000000000000000';
const ACCOUNTS = {
  admin: { email: 'admin@test.local', password: 'admin-password-di-test-123' },
  owner: { email: 'owner@macelleria-esempio.test', password: 'owner-password-di-test-123' },
  testOwner: { email: 'owner@negozio-test.test', password: 'testowner-password-di-test-123' },
};
// JPEG minimo valido nell'intestazione: APP0 (JFIF) e SOF0 con 200 x 100 pixel.
const JPG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF'), Buffer.alloc(1), Buffer.alloc(9),
  Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0xc8, 0x03]), Buffer.alloc(100),
]);
const pngOf = (w: number, h: number) => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), ihdr, Buffer.alloc(100)]);
};
const PNG = pngOf(300, 200);

const v1 = (p: string) => `/api/v1${p}`;
const setCookies = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
const cookieValue = (res: request.Response, name: string) =>
  setCookies(res).find((c) => c.startsWith(`${name}=`))?.split(';')[0].slice(name.length + 1);

async function login(account: { email: string; password: string }) {
  const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(account);
  expect(res.status, res.body?.error).toBe(200);
  const sid = cookieValue(res, 'sid')!;
  const rt = cookieValue(res, 'rt')!;
  return { res, sid, rt, cookie: `sid=${sid}` };
}

let adminCookie: string;
let ownerTestCookie: string;
let esempioId: string;
let testStoreId: string;
let esempioProductId: string;
let esempioCategoryId: string;

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test');
  // Il seed crea solo i negozi; gli account nascono come in produzione: primo admin dalla CLI
  // (createAdminIfMissing), proprietari dal pannello admin.
  await seedStores(await loadSeedFiles(FIXTURES));
  expect((await createAdminIfMissing(ACCOUNTS.admin.email, ACCOUNTS.admin.password)).status).toBe('created');
  adminCookie = (await login(ACCOUNTS.admin)).cookie;

  const { body } = await request(app).get(v1('/admin/stores')).set('Cookie', adminCookie);
  esempioId = body.stores.find((s: { slug: string }) => s.slug === 'macelleria-esempio').id;
  testStoreId = body.stores.find((s: { slug: string }) => s.slug === 'negozio-test').id;
  for (const [acc, storeId] of [[ACCOUNTS.owner, esempioId], [ACCOUNTS.testOwner, testStoreId]] as const) {
    const res = await request(app).post(v1('/admin/users')).set('Cookie', adminCookie).set('Origin', ORIGIN)
      .send({ ...acc, role: 'shop_owner', storeId });
    expect(res.status, res.body?.error).toBe(201);
  }
  ownerTestCookie = (await login(ACCOUNTS.testOwner)).cookie;

  const pub = await request(app).get(v1('/public/stores/macelleria-esempio'));
  esempioProductId = pub.body.products[0].id;
  esempioCategoryId = pub.body.categories[0].id;
});

afterAll(async () => { await disconnectDb(); });
beforeEach(() => { vi.mocked(media.uploadImage).mockClear(); });

describe('health e routing', () => {
  it('/api/health => 200 con DB connesso', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('API senza /v1 o inesistenti => 404', async () => {
    expect((await request(app).get('/api/public/stores/macelleria-esempio')).status).toBe(404);
    expect((await request(app).get(v1('/nope'))).status).toBe(404);
  });
});

describe('vetrina pubblica', () => {
  it('mostra solo i dati del proprio negozio, senza campi interni', async () => {
    const res = await request(app).get(v1('/public/stores/macelleria-esempio'));
    expect(res.status).toBe(200);
    expect(res.body.store.name).toBe('Macelleria Esempio');
    expect(res.body.products).toHaveLength(5);
    expect(res.body.products.map((p: { name: string }) => p.name)).not.toContain('Prodotto Test');
    expect(res.body.products.every((p: { priceCents: unknown }) => p.priceCents === null)).toBe(true);
    for (const k of ['isActive', 'heroImagePublicId', '_id', '__v']) expect(res.body.store).not.toHaveProperty(k);
    expect(res.body.products[0]).not.toHaveProperty('imagePublicId');
    expect(res.body.products[0]).not.toHaveProperty('storeId');
  });

  it('slug inesistente o non valido => 404 identico', async () => {
    for (const slug of ['non-esiste', 'ADMIN', '..%2f..%2fetc']) {
      const res = await request(app).get(v1(`/public/stores/${slug}`));
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
  });
});

describe('autenticazione e cookie', () => {
  it('access e refresh cookie: httpOnly + Secure + SameSite=Lax, refresh limitato a /api/v1/auth', async () => {
    const { res } = await login(ACCOUNTS.owner);
    const sid = setCookies(res).find((c) => c.startsWith('sid='))!;
    const rt = setCookies(res).find((c) => c.startsWith('rt='))!;
    for (const c of [sid, rt]) {
      expect(c).toMatch(/HttpOnly/i);
      expect(c).toMatch(/Secure/i);
      expect(c).toMatch(/SameSite=Lax/i);
    }
    expect(sid).toMatch(/Path=\/api(;|$)/);
    expect(sid).toMatch(/Max-Age=900/);
    expect(rt).toMatch(/Path=\/api\/v1\/auth/);
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('/api/v1/admin senza login => 401', async () => {
    expect((await request(app).get(v1('/admin/stores'))).status).toBe(401);
    expect((await request(app).get(v1(`/admin/stores/${esempioId}/products`))).status).toBe(401);
    expect((await request(app).get(v1('/auth/me'))).status).toBe(401);
  });

  it('JWT manomesso, alg=none, scaduto o con audience sbagliata => 401', async () => {
    const sub = MISSING_ID;
    const secret = process.env.JWT_SECRET!;
    const tokens = [
      jwt.sign({ sid: MISSING_ID }, 'x'.repeat(40), { subject: sub }),
      jwt.sign({ sid: MISSING_ID }, '', { algorithm: 'none', subject: sub }),
      jwt.sign({ sid: MISSING_ID }, secret, { subject: sub, issuer: 'vetrine-api', audience: 'vetrine-web', expiresIn: -10 }),
      jwt.sign({ sid: MISSING_ID }, secret, { subject: sub, issuer: 'vetrine-api', audience: 'altro' }),
      'garbage',
    ];
    for (const t of tokens) {
      expect((await request(app).get(v1('/admin/stores')).set('Cookie', `sid=${t}`)).status).toBe(401);
    }
  });

  it('password errata => 401 generico', async () => {
    const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
      .send({ email: ACCOUNTS.admin.email, password: 'sbagliata-davvero' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
  });
});

describe('refresh token con rotazione', () => {
  it('refresh => nuovi cookie; il vecchio access resta valido fino a scadenza, il nuovo funziona', async () => {
    const s = await login(ACCOUNTS.owner);
    const r = await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${s.rt}`);
    expect(r.status).toBe(200);
    const newRt = cookieValue(r, 'rt');
    const newSid = cookieValue(r, 'sid');
    expect(newRt).toBeTruthy();
    expect(newRt).not.toBe(s.rt);
    expect((await request(app).get(v1('/auth/me')).set('Cookie', `sid=${newSid}`)).status).toBe(200);
  });

  it('riuso di un refresh token già ruotato => tutte le sessioni dell\'utente revocate', async () => {
    const s = await login(ACCOUNTS.owner);
    const r1 = await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${s.rt}`);
    const legit = { rt: cookieValue(r1, 'rt')!, sid: cookieValue(r1, 'sid')! };
    // Simula un attaccante che usa il vecchio token dopo la finestra di tolleranza (30 s).
    await Session.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 60_000) } });

    const attack = await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${s.rt}`);
    expect(attack.status).toBe(401);
    // Anche la sessione legittima è stata chiusa: refresh e access token non valgono più.
    expect((await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${legit.rt}`)).status).toBe(401);
    expect((await request(app).get(v1('/auth/me')).set('Cookie', `sid=${legit.sid}`)).status).toBe(401);
  });

  it('due refresh quasi contemporanei (due schede) non chiudono la sessione', async () => {
    const s = await login(ACCOUNTS.owner);
    const r1 = await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${s.rt}`);
    const r2 = await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${s.rt}`);
    expect(r2.status).toBe(401);
    expect(setCookies(r2).some((c) => c.startsWith('rt=;'))).toBe(false); // non cancella il cookie nuovo
    expect((await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${cookieValue(r1, 'rt')}`)).status).toBe(200);
  });

  it('logout revoca la sessione lato server (access e refresh non valgono più)', async () => {
    const s = await login(ACCOUNTS.owner);
    const out = await request(app).post(v1('/auth/logout')).set('Origin', ORIGIN).set('Cookie', `sid=${s.sid}; rt=${s.rt}`);
    expect(out.status).toBe(204);
    expect((await request(app).get(v1('/auth/me')).set('Cookie', `sid=${s.sid}`)).status).toBe(401);
    expect((await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', `rt=${s.rt}`)).status).toBe(401);
  });

  it('refresh senza cookie o con valore malformato => 401', async () => {
    expect((await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN)).status).toBe(401);
    expect((await request(app).post(v1('/auth/refresh')).set('Origin', ORIGIN).set('Cookie', 'rt=abc')).status).toBe(401);
  });
});

describe('blocco temporaneo dopo tentativi falliti', () => {
  it('5 password sbagliate => account bloccato anche con la password giusta (429)', async () => {
    const victim = { email: 'bloccato@negozio-test.test', password: 'password-giusta-123456' };
    const created = await request(app).post(v1(`/admin/stores/${testStoreId}/owners`)).set('Cookie', adminCookie)
      .set('Origin', ORIGIN).send(victim);
    expect(created.status).toBe(201);
    expect(created.body.user).not.toHaveProperty('passwordHash');

    for (let i = 0; i < 5; i++) {
      const r = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send({ email: victim.email, password: `errata-${i}` });
      expect(r.status).toBe(401);
    }
    const locked = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(victim);
    expect(locked.status).toBe(429);
    expect(locked.body).toEqual({ error: 'Account temporarily locked' });
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(800);

    // Dopo il blocco (simulato rimuovendo il record) il login torna possibile.
    await LoginAttempt.deleteMany({});
    expect((await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(victim)).status).toBe(200);
  });

  it('il blocco vale anche per email inesistenti (nessuna enumerazione degli account)', async () => {
    const ghost = { email: 'non-esiste@test.local', password: 'qualunque-password' };
    for (let i = 0; i < 5; i++) await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(ghost);
    const r = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(ghost);
    expect(r.status).toBe(429);
    expect(r.body).toEqual({ error: 'Account temporarily locked' });
    await LoginAttempt.deleteMany({});
  });

  it('account disattivato dall\'admin => sessioni aperte revocate subito', async () => {
    const user = { email: 'temporaneo@negozio-test.test', password: 'password-temporanea-123' };
    const created = await request(app).post(v1(`/admin/stores/${testStoreId}/owners`)).set('Cookie', adminCookie)
      .set('Origin', ORIGIN).send(user);
    const s = await login(user);
    expect((await request(app).get(v1('/auth/me')).set('Cookie', s.cookie)).status).toBe(200);
    const off = await request(app).patch(v1(`/admin/stores/${testStoreId}/owners/${created.body.user.id}`))
      .set('Cookie', adminCookie).set('Origin', ORIGIN).send({ isActive: false });
    expect(off.status).toBe(200);
    expect((await request(app).get(v1('/auth/me')).set('Cookie', s.cookie)).status).toBe(401);
    expect((await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(user)).status).toBe(401);
  });
});

describe('isolamento tenant (IDOR)', () => {
  it('shop_owner vede solo il proprio negozio', async () => {
    const res = await request(app).get(v1('/admin/stores')).set('Cookie', ownerTestCookie);
    expect(res.status).toBe(200);
    expect(res.body.stores.map((s: { id: string }) => s.id)).toEqual([testStoreId]);
  });

  it('negozio altrui => stesso 404 di un negozio inesistente, in lettura e in scrittura', async () => {
    const other = await request(app).get(v1(`/admin/stores/${esempioId}/products`)).set('Cookie', ownerTestCookie);
    const missing = await request(app).get(v1(`/admin/stores/${MISSING_ID}/products`)).set('Cookie', ownerTestCookie);
    expect(other.status).toBe(404);
    expect(other.body).toEqual(NOT_FOUND);
    expect(missing.body).toEqual(other.body);

    const attempts = [
      request(app).get(v1(`/admin/stores/${esempioId}`)),
      request(app).patch(v1(`/admin/stores/${esempioId}`)).send({ description: 'hacked' }),
      request(app).post(v1(`/admin/stores/${esempioId}/products`)).send({ name: 'Intruso' }),
      request(app).patch(v1(`/admin/stores/${esempioId}/products/${esempioProductId}`)).send({ name: 'x' }),
      request(app).delete(v1(`/admin/stores/${esempioId}/products/${esempioProductId}`)),
      request(app).post(v1(`/admin/stores/${esempioId}/categories`)).send({ name: 'X', slug: 'x' }),
      request(app).delete(v1(`/admin/stores/${esempioId}/categories/${esempioCategoryId}`)),
      request(app).delete(v1(`/admin/stores/${esempioId}/cover`)),
    ];
    for (const a of attempts) {
      const res = await a.set('Cookie', ownerTestCookie).set('Origin', ORIGIN);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
    const pub = await request(app).get(v1('/public/stores/macelleria-esempio'));
    expect(pub.body.store.description).not.toBe('hacked');
    expect(pub.body.products).toHaveLength(5);
  });

  it('prodotto o categoria altrui passando dal proprio negozio => 404', async () => {
    const base = v1(`/admin/stores/${testStoreId}`);
    for (const a of [
      request(app).patch(`${base}/products/${esempioProductId}`).send({ name: 'x' }),
      request(app).delete(`${base}/products/${esempioProductId}`),
      request(app).patch(`${base}/categories/${esempioCategoryId}`).send({ name: 'x' }),
      request(app).delete(`${base}/categories/${esempioCategoryId}`),
    ]) {
      expect((await a.set('Cookie', ownerTestCookie).set('Origin', ORIGIN)).status).toBe(404);
    }
  });

  it('storeId (o altri campi interni) nel body => 400, nessun prodotto creato', async () => {
    for (const extra of [{ storeId: esempioId }, { _id: MISSING_ID }, { imageUrl: 'https://evil.example/x.jpg' }, { imagePublicId: `vetrine/${esempioId}/x` }]) {
      const res = await request(app).post(v1(`/admin/stores/${testStoreId}/products`))
        .set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send({ name: 'Intruso', ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    const pub = await request(app).get(v1('/public/stores/negozio-test'));
    expect(pub.body.products.map((p: { name: string }) => p.name)).not.toContain('Intruso');
  });

  it('categoria di un altro negozio => 400', async () => {
    const res = await request(app).post(v1(`/admin/stores/${testStoreId}/products`))
      .set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send({ name: 'Furbo', categoryId: esempioCategoryId });
    expect(res.status).toBe(400);
  });

  it('shop_owner non può creare negozi né gestire account', async () => {
    const s = await request(app).post(v1('/admin/stores')).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
      .send({ name: 'Nuovo', slug: 'nuovo-negozio' });
    expect(s.status).toBe(403);
    const o = await request(app).post(v1(`/admin/stores/${testStoreId}/owners`)).set('Cookie', ownerTestCookie)
      .set('Origin', ORIGIN).send({ email: 'x@y.it', password: 'abcdefghijklmnopq' });
    expect(o.status).toBe(403);
    expect((await request(app).get(v1(`/admin/stores/${testStoreId}/owners`)).set('Cookie', ownerTestCookie)).status).toBe(403);
  });

  it('shop_owner non può cambiare nome, slug o stato del proprio negozio', async () => {
    const res = await request(app).patch(v1(`/admin/stores/${testStoreId}`)).set('Cookie', ownerTestCookie)
      .set('Origin', ORIGIN).send({ slug: 'macelleria-esempio' });
    expect(res.status).toBe(400);
  });

  it('admin accede a entrambi i negozi', async () => {
    for (const id of [esempioId, testStoreId]) {
      expect((await request(app).get(v1(`/admin/stores/${id}/products`)).set('Cookie', adminCookie)).status).toBe(200);
    }
  });
});

describe('gestione utenti (solo admin)', () => {
  const send = (method: 'get' | 'post' | 'patch', path: string, cookie: string) =>
    request(app)[method](v1(path)).set('Cookie', cookie).set('Origin', ORIGIN);

  it('elenco utenti con il negozio collegato, mai l\'hash della password', async () => {
    const res = await send('get', '/admin/users', adminCookie);
    expect(res.status).toBe(200);
    const owner = res.body.users.find((u: { email: string }) => u.email === ACCOUNTS.testOwner.email);
    expect(owner.store).toMatchObject({ id: testStoreId, slug: 'negozio-test' });
    const admin = res.body.users.find((u: { email: string }) => u.email === ACCOUNTS.admin.email);
    expect(admin).toMatchObject({ role: 'admin', store: null });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$argon2|\$2[aby]\$/);
  });

  it('nuovo admin con username: login sia con email sia con username', async () => {
    const created = await send('post', '/admin/users', adminCookie)
      .send({ email: 'Secondo.Admin@test.local', username: 'Secondo_Admin', password: 'password-secondo-admin' });
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ email: 'secondo.admin@test.local', username: 'secondo_admin', role: 'admin', store: null });

    const byEmail = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
      .send({ identifier: 'secondo.admin@test.local', password: 'password-secondo-admin' });
    expect(byEmail.status).toBe(200);
    const byUsername = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
      .send({ identifier: 'SECONDO_ADMIN', password: 'password-secondo-admin' });
    expect(byUsername.status).toBe(200);
    expect(byUsername.body.user.role).toBe('admin');
    const wrong = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
      .send({ identifier: 'secondo_admin', password: 'password-sbagliata' });
    expect(wrong.status).toBe(401);
  });

  it('email o username già usati => 409; username con "@" o campi extra => 400', async () => {
    const dupEmail = await send('post', '/admin/users', adminCookie).send({ email: ACCOUNTS.admin.email, password: 'abcdefghijklmnopq' });
    expect(dupEmail.status).toBe(409);
    const dupUser = await send('post', '/admin/users', adminCookie)
      .send({ email: 'altro@test.local', username: 'secondo_admin', password: 'abcdefghijklmnopq' });
    expect(dupUser.status).toBe(409);
    for (const body of [
      { email: 'a@test.local', username: 'a@b', password: 'abcdefghijklmnopq' },
      { email: 'b@test.local', password: 'corta' },
      { email: 'c@test.local', password: 'abcdefghijklmnopq', role: 'shop_owner' },
      { email: 'd@test.local', password: 'abcdefghijklmnopq', storeId: testStoreId },
    ]) {
      expect((await send('post', '/admin/users', adminCookie).send(body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('l\'admin non può disattivare sé stesso; può disattivare un altro admin (sessioni revocate)', async () => {
    const me = (await send('get', '/auth/me', adminCookie)).body.user;
    expect((await send('patch', `/admin/users/${me.id}`, adminCookie).send({ isActive: false })).status).toBe(400);

    const other = { email: 'terzo.admin@test.local', password: 'password-terzo-admin' };
    const created = await send('post', '/admin/users', adminCookie).send(other);
    const s = await login(other);
    const off = await send('patch', `/admin/users/${created.body.user.id}`, adminCookie).send({ isActive: false });
    expect(off.status).toBe(200);
    expect((await request(app).get(v1('/auth/me')).set('Cookie', s.cookie)).status).toBe(401);
  });

  it('shop_owner non vede né gestisce gli utenti', async () => {
    expect((await send('get', '/admin/users', ownerTestCookie)).status).toBe(403);
    expect((await send('post', '/admin/users', ownerTestCookie)
      .send({ email: 'x@y.it', password: 'abcdefghijklmnopq' })).status).toBe(403);
    expect((await send('patch', `/admin/users/${MISSING_ID}`, ownerTestCookie).send({ isActive: true })).status).toBe(403);
  });

  it('utente inesistente o ID non valido => 404/400', async () => {
    expect((await send('patch', `/admin/users/${MISSING_ID}`, adminCookie).send({ isActive: true })).status).toBe(404);
    expect((await send('patch', '/admin/users/abc', adminCookie).send({ isActive: true })).status).toBe(400);
  });
});

describe('NoSQL injection, validazione e CSRF', () => {
  it('operatori MongoDB nel login => 400 (niente bypass con {"$gt": ""})', async () => {
    for (const body of [
      { email: { $gt: '' }, password: ACCOUNTS.admin.password },
      { email: ACCOUNTS.admin.email, password: { $ne: null } },
      { email: ACCOUNTS.admin.email, password: 'x', $where: 'sleep(1000)' },
    ]) {
      const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('operatori o chiavi con punto in query e body => 400', async () => {
    expect((await request(app).get(v1('/public/stores/macelleria-esempio?slug[$ne]=x'))).status).toBe(400);
    const res = await request(app).patch(v1(`/admin/stores/${testStoreId}/theme`)).set('Cookie', ownerTestCookie)
      .set('Origin', ORIGIN).send({ sections: { 'products.$': true } });
    expect(res.status).toBe(400);
  });

  it('ID non validi => 404/400, mai 500', async () => {
    const a = await request(app).get(v1('/admin/stores/not-an-id/products')).set('Cookie', adminCookie);
    expect(a.status).toBe(404);
    const b = await request(app).patch(v1(`/admin/stores/${testStoreId}/products/123`)).set('Cookie', ownerTestCookie)
      .set('Origin', ORIGIN).send({ name: 'x' });
    expect(b.status).toBe(400);
  });

  it('richieste che modificano dati senza Origin valido => 403', async () => {
    const url = v1(`/admin/stores/${testStoreId}/products`);
    expect((await request(app).post(url).set('Cookie', ownerTestCookie).send({ name: 'csrf' })).status).toBe(403);
    expect((await request(app).post(url).set('Cookie', ownerTestCookie).set('Origin', 'https://evil.example').send({ name: 'csrf' })).status).toBe(403);
    expect((await request(app).post(v1('/auth/login')).set('Origin', 'https://evil.example').send(ACCOUNTS.admin)).status).toBe(403);
    expect((await request(app).post(v1('/auth/refresh')).set('Origin', 'https://evil.example')).status).toBe(403);
  });
});

describe('upload immagini (Cloudinary)', () => {
  const cover = (id: string) => v1(`/admin/stores/${id}/cover`);

  it('il proprietario carica la copertina del proprio negozio: nel DB solo URL e public_id della sua cartella', async () => {
    const res = await request(app).post(cover(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
      .attach('file', JPG, { filename: 'foto.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    expect(res.body.store.heroImageUrl).toMatch(/^https:\/\/res\.cloudinary\.com\/.*f_auto,q_auto/);
    expect(res.body.store.heroImagePublicId).toMatch(new RegExp(`^vetrine/${testStoreId}/cover/`));
    const saved = await Store.findById(testStoreId).lean();
    expect(saved?.heroImagePublicId).toBe(res.body.store.heroImagePublicId);
  });

  it('copertina o foto prodotto di un altro negozio => 404 e nessun upload eseguito', async () => {
    const r1 = await request(app).post(cover(esempioId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
      .attach('file', JPG, { filename: 'x.jpg', contentType: 'image/jpeg' });
    const r2 = await request(app).post(v1(`/admin/stores/${testStoreId}/products/${esempioProductId}/image`))
      .set('Cookie', ownerTestCookie).set('Origin', ORIGIN).attach('file', PNG, { filename: 'x.png', contentType: 'image/png' });
    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
    expect(media.uploadImage).not.toHaveBeenCalled();
  });

  it('tipo verificato sui byte: HTML/SVG travestiti da jpg => 415', async () => {
    for (const [buf, name, type] of [
      [Buffer.from('<html><script>alert(1)</script></html>'), 'x.jpg', 'image/jpeg'],
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'x.svg', 'image/svg+xml'],
      [Buffer.from('GIF89a......'), 'x.gif', 'image/gif'],
    ] as const) {
      const res = await request(app).post(cover(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
        .attach('file', buf, { filename: name, contentType: type });
      expect(res.status, name).toBe(415);
    }
    expect(media.uploadImage).not.toHaveBeenCalled();
  });

  it('file oltre 4 MB => 413; nessun file => 400', async () => {
    const big = Buffer.concat([JPG, Buffer.alloc(4 * 1024 * 1024)]);
    const r1 = await request(app).post(cover(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
      .attach('file', big, { filename: 'big.jpg', contentType: 'image/jpeg' });
    expect(r1.status).toBe(413);
    const r2 = await request(app).post(cover(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN);
    expect(r2.status).toBe(400);
  });

  it('bomba di pixel (PNG piccolo da 50.000 x 50.000) o intestazione illeggibile => 422, nessun upload', async () => {
    const unreadableJpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]);
    for (const [buf, name, type] of [
      [pngOf(50_000, 50_000), 'bomba.png', 'image/png'],
      [pngOf(13_000, 10), 'lato.png', 'image/png'],
      [unreadableJpg, 'rotto.jpg', 'image/jpeg'],
    ] as const) {
      const res = await request(app).post(cover(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
        .attach('file', buf, { filename: name, contentType: type });
      expect(res.status, name).toBe(422);
    }
    expect(media.uploadImage).not.toHaveBeenCalled();
  });

  it('dimensioni lette da JPEG, PNG e WebP (VP8, VP8L, VP8X)', () => {
    expect(media.imageDimensions(JPG, 'jpg')).toEqual({ width: 200, height: 100 });
    expect(media.imageDimensions(PNG, 'png')).toEqual({ width: 300, height: 200 });
    const riff = (chunk: string, data: number[]) => Buffer.concat([
      Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.from(chunk), Buffer.alloc(4), Buffer.from(data), Buffer.alloc(20),
    ]);
    const vp8x = riff('VP8X', [0, 0, 0, 0, 0x1f, 0x03, 0x00, 0xc7, 0x00, 0x00]); // 800 x 200
    expect(media.imageDimensions(vp8x, 'webp')).toEqual({ width: 800, height: 200 });
    const lossless = (639) | (479 << 14); // 640 x 480
    const vp8l = riff('VP8L', [0x2f, lossless & 0xff, (lossless >> 8) & 0xff, (lossless >> 16) & 0xff, (lossless >>> 24) & 0xff]);
    expect(media.imageDimensions(vp8l, 'webp')).toEqual({ width: 640, height: 480 });
    const vp8 = riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x01, 0xf0, 0x00]); // 320 x 240
    expect(media.imageDimensions(vp8, 'webp')).toEqual({ width: 320, height: 240 });
  });

  it('upload senza login => 401; senza Origin => 403', async () => {
    expect((await request(app).post(cover(testStoreId)).set('Origin', ORIGIN).attach('file', JPG, 'x.jpg')).status).toBe(401);
    expect((await request(app).post(cover(testStoreId)).set('Cookie', ownerTestCookie).attach('file', JPG, 'x.jpg')).status).toBe(403);
  });

  it('foto del proprio prodotto => 201 con URL Cloudinary', async () => {
    const pub = await request(app).get(v1('/public/stores/negozio-test'));
    const id = pub.body.products[0].id;
    const res = await request(app).post(v1(`/admin/stores/${testStoreId}/products/${id}/image`))
      .set('Cookie', ownerTestCookie).set('Origin', ORIGIN).attach('file', PNG, { filename: 'p.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.product.imagePublicId).toMatch(new RegExp(`^vetrine/${testStoreId}/products/`));
  });
});

describe('tema del negozio', () => {
  const theme = (id: string) => v1(`/admin/stores/${id}/theme`);

  it('proprietario di un altro negozio non può cambiare il tema => 404', async () => {
    const res = await request(app).patch(theme(esempioId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
      .send({ accentColor: '#2b2b2e' });
    expect(res.status).toBe(404);
    const pub = await request(app).get(v1('/public/stores/macelleria-esempio'));
    expect(pub.body.store.theme.accentColor).toBe('#7a1f1f');
  });

  it('proprietario e admin possono cambiare il tema del negozio (merge)', async () => {
    const owner = await login(ACCOUNTS.owner);
    const r1 = await request(app).patch(theme(esempioId)).set('Cookie', owner.cookie).set('Origin', ORIGIN)
      .send({ fontPair: 'elegante', sections: { map: false } });
    expect(r1.status).toBe(200);
    expect(r1.body.store.theme).toMatchObject({ fontPair: 'elegante', accentColor: '#7a1f1f', sections: { map: false, hours: true } });
    const r2 = await request(app).patch(theme(esempioId)).set('Cookie', adminCookie).set('Origin', ORIGIN)
      .send({ fontPair: 'classico', sections: { map: true } });
    expect(r2.status).toBe(200);
  });

  it('font, colore o chiavi fuori lista => 400', async () => {
    const bad = [
      { fontPair: 'comic-sans' },
      { accentColor: 'red' },
      { accentColor: '#ffcc00' },
      { accentColor: '#7a1f1f;}body{display:none' },
      { css: 'body{display:none}' },
      { sections: { products: true, script: true } },
      { fontPair: 'classico', fontUrl: 'https://evil.example/font.woff2' },
    ];
    for (const body of bad) {
      const res = await request(app).patch(theme(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('testo con HTML viene salvato e restituito come testo JSON (mai HTML)', async () => {
    const payload = '<script>alert(1)</script><img src=x onerror=alert(1)>';
    const res = await request(app).patch(theme(testStoreId)).set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send({ about: payload });
    expect(res.status).toBe(200);
    const pub = await request(app).get(v1('/public/stores/negozio-test'));
    expect(pub.headers['content-type']).toMatch(/^application\/json/);
    expect(pub.headers['x-content-type-options']).toBe('nosniff');
    expect(pub.body.store.theme.about).toBe(payload);
  });
});

describe('pagine prodotto pubbliche', () => {
  const page = (store: string, product: string) => v1(`/public/stores/${store}/products/${product}`);

  it('pagina pubblicata => 200 con composizione e cottura', async () => {
    const res = await request(app).get(page('macelleria-esempio', 'fiorentina-di-bovino'));
    expect(res.status).toBe(200);
    expect(res.body.product.ingredients).toBeTruthy();
    expect(res.body.product.cookingTips).toBeTruthy();
    expect(res.body.category.slug).toBe('bovino');
  });

  it('non pubblicata, inesistente o di un altro negozio => 404 identico', async () => {
    for (const [s, p] of [
      ['macelleria-esempio', 'hamburger-di-bovino'],
      ['macelleria-esempio', 'prodotto-test'],
      ['macelleria-esempio', 'non-esiste'],
      ['non-esiste', 'fiorentina-di-bovino'],
      ['macelleria-esempio', '..%2f..%2fadmin'],
    ]) {
      const res = await request(app).get(page(s, p));
      expect(res.status, `${s}/${p}`).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
  });

  it('allergeni solo dalla lista UE, deduplicati; HTML nel testo resta testo', async () => {
    const url = v1(`/admin/stores/${testStoreId}/products`);
    const bad = await request(app).post(url).set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send({ name: 'X', allergens: ['latte', 'noci'] });
    expect(bad.status).toBe(400);
    const html = '<b>Carne</b><script>alert(1)</script>';
    const ok = await request(app).post(url).set('Cookie', ownerTestCookie).set('Origin', ORIGIN)
      .send({ name: 'Polpette', allergens: ['latte', 'uova', 'latte'], ingredients: html, pagePublished: true });
    expect(ok.status).toBe(201);
    expect(ok.body.product.allergens).toEqual(['latte', 'uova']);
    expect(ok.body.product.slug).toBe('polpette');
    expect(ok.body.product.storeId).toBe(testStoreId);
    const detail = await request(app).get(page('negozio-test', 'polpette'));
    expect(detail.body.product.ingredients).toBe(html);
  });

  it('slug prodotto unico nel negozio', async () => {
    const url = v1(`/admin/stores/${testStoreId}/products`);
    const again = await request(app).post(url).set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send({ name: 'Polpette' });
    expect(again.body.product.slug).toBe('polpette-2');
    const dup = await request(app).post(url).set('Cookie', ownerTestCookie).set('Origin', ORIGIN).send({ name: 'Y', slug: 'polpette' });
    expect(dup.status).toBe(409);
    const other = await request(app).post(v1(`/admin/stores/${esempioId}/products`)).set('Cookie', adminCookie).set('Origin', ORIGIN)
      .send({ name: 'Prodotto Test', slug: 'prodotto-test' });
    expect(other.status).toBe(201);
  });
});

describe('rate limit login per IP', () => {
  it('blocca dopo troppi tentativi falliti (429)', async () => {
    let last = 0;
    for (let i = 0; i < 40 && last !== 429; i++) {
      last = (await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
        .send({ email: `utente-${i}@test.local`, password: 'tentativo-errato' })).status;
    }
    expect(last).toBe(429);
  });
});

describe('seed dai file JSON', () => {
  it('idempotente: rilanciato non crea duplicati e non tocca nessun utente', async () => {
    const snapshot = async () => User.find().select('+passwordHash').sort({ email: 1 }).lean()
      .then((us) => us.map((u) => ({ email: u.email, role: u.role, storeId: String(u.storeId), isActive: u.isActive, hash: u.passwordHash })));
    const usersBefore = await snapshot();
    const before = { stores: await Store.countDocuments(), categories: await Category.countDocuments(), products: await Product.countDocuments() };
    const s = await seedStores(await loadSeedFiles(FIXTURES));
    expect(s.stores).toEqual({ inserted: 0, updated: 2 });
    expect(s.categories.inserted).toBe(0);
    expect(s.products.inserted).toBe(0);
    expect(s).not.toHaveProperty('users');
    expect(await Store.countDocuments()).toBe(before.stores);
    expect(await Category.countDocuments()).toBe(before.categories);
    // I prodotti creati dai proprietari restano (il seed senza --reset non cancella nulla).
    expect(await Product.countDocuments()).toBe(before.products);
    expect(await snapshot()).toEqual(usersBefore);
  });

  it('un file con "owner" viene rifiutato: il seed non crea più account', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seed-'));
    await fs.writeFile(path.join(dir, 'x.json'), JSON.stringify({
      store: { slug: 'x-negozio', name: 'X' }, owner: { emailEnv: 'SEED_OWNER_EMAIL', passwordEnv: 'SEED_OWNER_PASSWORD' },
      categories: [], products: [],
    }));
    await expect(loadSeedFiles(dir)).rejects.toThrow(/owner: il seed non crea più account/);
    await fs.rm(dir, { recursive: true });
  });

  it('build Render: seed --only-missing --force in produzione senza nessuna variabile di credenziali', async () => {
    const { spawnSync } = await import('node:child_process');
    // Ambiente minimo come su Render dopo la pulizia: niente SEED_*, JWT_SECRET, Cloudinary o altro.
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', MONGODB_URI: process.env.MONGODB_URI, MONGODB_DB_NAME: 'vetrine_test' };
    const users = await User.countDocuments();
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/seed.ts', '--only-missing', '--force'], { env, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/Seed completato sul database "vetrine_test"/);
    expect(r.stdout + r.stderr).not.toMatch(/SEED_|password/i);
    expect(await User.countDocuments()).toBe(users);

    // Le vetrine ritirate spariscono dal pubblico (i dati restano) e c'è solo il negozio dimostrativo.
    for (const slug of ['macelleria-esempio', 'negozio-test']) {
      expect((await request(app).get(v1(`/public/stores/${slug}`))).status).toBe(404);
      expect(await Store.exists({ slug })).toBeTruthy();
    }
    const demo = await request(app).get(v1('/public/stores/macelleria-demo'));
    expect(demo.body.store).toMatchObject({ demo: true, kind: 'macelleria', phone: null });
    expect(demo.body.products.length).toBeGreaterThan(25);
    expect(demo.body.products.every((p: { imageUrl: string }) => p.imageUrl.startsWith('/demo/'))).toBe(true);
    const dir = await request(app).get(v1('/public/directory'));
    expect(dir.body.stores.find((s: { slug: string }) => s.slug === 'macelleria-demo').demo).toBe(true);
    // I test dopo usano di nuovo i due negozi.
    await Store.updateMany({ isActive: false }, { $set: { isActive: true } });
  });

  it('non sovrascrive la foto caricata dal pannello se nel file la copertina è null', async () => {
    const url = 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/vetrine/x/cover/y';
    await Store.updateOne({ slug: 'macelleria-esempio' }, { $set: { heroImageUrl: url } });
    await seedStores(await loadSeedFiles(FIXTURES));
    expect((await Store.findOne({ slug: 'macelleria-esempio' }).lean())?.heroImageUrl).toBe(url);
  });

  it('i dati del file finiscono in vetrina (prezzo in euro => centesimi, null => "in negozio")', async () => {
    const res = await request(app).get(v1('/public/stores/negozio-test'));
    expect(res.body.products.find((p: { slug: string }) => p.slug === 'prodotto-test').priceCents).toBe(100);
    const esempio = await request(app).get(v1('/public/stores/macelleria-esempio'));
    expect(esempio.body.store.openingHours.find((d: { day: number }) => d.day === 1).slots).toEqual([]);
    expect(esempio.body.store.openingHours.find((d: { day: number }) => d.day === 6).slots).toEqual([{ open: '08:00', close: '13:00' }, { open: '15:30', close: '19:00' }]);
  });

  it('file con dati non validi => errore chiaro, prima di toccare il DB', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seed-'));
    await fs.writeFile(path.join(dir, 'x.json'), JSON.stringify({
      store: { slug: 'x-negozio', name: 'X', theme: { fontPair: 'comic', accentColor: '#ffcc00', tagline: null, about: null, sections: { products: true, hours: true, map: true, contacts: true } } },
      categories: [], products: [{ slug: 'p', name: 'P', category: 'manca', allergens: ['noci'], imageUrl: 'javascript:alert(1)' }],
    }));
    await expect(loadSeedFiles(dir)).rejects.toThrow(/fontPair[\s\S]*accentColor[\s\S]*allergens[\s\S]*imageUrl/);
    // Riferimento a una categoria che non esiste nel file (controllato quando il resto è valido).
    await fs.writeFile(path.join(dir, 'x.json'), JSON.stringify({
      store: { slug: 'x-negozio', name: 'X' }, categories: [], products: [{ slug: 'p', name: 'P', category: 'manca' }],
    }));
    await expect(loadSeedFiles(dir)).rejects.toThrow(/categoria inesistente: manca/);
    await fs.rm(dir, { recursive: true });
  });

  it('modalità deploy (--only-missing): ricrea ciò che manca, non sovrascrive le modifiche dal pannello', async () => {
    await Store.updateOne({ slug: 'macelleria-esempio' }, { $set: { description: 'Modificata dal proprietario', 'theme.accentColor': '#1f5c3a' } });
    await Product.updateOne({ slug: 'salsiccia' }, { $set: { priceCents: 1290 } });
    const esempio = await Store.findOne({ slug: 'macelleria-esempio' }).lean();
    await Product.deleteOne({ storeId: esempio!._id, slug: 'petto-di-pollo' });

    const s = await seedStores(await loadSeedFiles(FIXTURES), { onlyMissing: true });
    expect(s.stores).toEqual({ inserted: 0, updated: 2 });
    expect(s.products.inserted).toBe(1);
    const after = await Store.findOne({ slug: 'macelleria-esempio' }).lean();
    expect(after?.description).toBe('Modificata dal proprietario');
    expect(after?.theme?.accentColor).toBe('#1f5c3a');
    expect((await Product.findOne({ slug: 'salsiccia' }).lean())?.priceCents).toBe(1290);
    expect(await Product.exists({ storeId: esempio!._id, slug: 'petto-di-pollo' })).toBeTruthy();
  });

  it('--reset non è mai combinabile con --only-missing', async () => {
    await expect(seedStores(await loadSeedFiles(FIXTURES), { onlyMissing: true, reset: true })).rejects.toThrow(/--reset/);
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/seed.ts', '--only-missing', '--reset'], {
      env: { ...process.env, MONGODB_URI: 'mongodb://127.0.0.1:1' }, encoding: 'utf8',
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/--reset non è ammesso/);
  });

  it('con NODE_ENV=production si rifiuta di partire senza --force', async () => {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/seed.ts'], {
      env: { ...process.env, NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1:1' }, encoding: 'utf8',
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/--force/);
  });
});

describe('difese contro attacchi', () => {
  it('body compresso (zip bomb) => 415 prima di leggerlo', async () => {
    const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
      .set('Content-Type', 'application/json').set('Content-Encoding', 'gzip').send(Buffer.from([0x1f, 0x8b, 0x08, 0x00]));
    expect(res.status).toBe(415);
  });

  it('chiavi da prototype pollution => 400', async () => {
    const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN)
      .set('Content-Type', 'application/json').send('{"email":"a@b.it","password":"x","__proto__":{"isAdmin":true}}');
    expect(res.status).toBe(400);
  });

  it("prigione: oltre la soglia l'IP è bloccato (403 su tutto), gli altri IP no", async () => {
    const { createJail } = await import('../src/middleware/jail.js');
    const { default: express } = await import('express');
    const j = createJail({ maxStrikes: 3, banMs: 60_000 });
    const mini = express();
    mini.set('trust proxy', 1);
    mini.use(j.middleware);
    mini.post('/bad', (req, res) => { j.strike(req); res.status(401).end(); });
    mini.get('/ok', (_req, res) => { res.json({ ok: true }); });
    const from = (ip: string) => ({ get: (u: string) => request(mini).get(u).set('X-Forwarded-For', ip), post: (u: string) => request(mini).post(u).set('X-Forwarded-For', ip) });
    for (let i = 0; i < 3; i++) expect((await from('203.0.113.9').post('/bad')).status).toBe(401);
    const banned = await from('203.0.113.9').get('/ok');
    expect(banned.status).toBe(403);
    expect(Number(banned.headers['retry-after'])).toBeGreaterThan(0);
    expect((await from('198.51.100.1').get('/ok')).status).toBe(200);
  });

  it("i tentativi da attacco contano punti nella prigione dell'API", async () => {
    const { jail } = await import('../src/middleware/jail.js');
    const spy = vi.spyOn(jail, 'strike');
    // 401 = password sbagliata (1 punto); 429 se i test precedenti hanno già esaurito il limite di login (2 punti).
    const wrong = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send({ email: 'nessuno@x.it', password: 'sbagliata' });
    await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send({ email: { $ne: null }, password: 'x' });
    await request(app).post(v1('/auth/login')).set('Origin', 'https://evil.example').send(ACCOUNTS.admin);
    expect(spy.mock.calls.map((c) => c[1] ?? 1)).toEqual([wrong.status === 429 ? 2 : 1, 5, 2]);
    spy.mockRestore();
  });
});
