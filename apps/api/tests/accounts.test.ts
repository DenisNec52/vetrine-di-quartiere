import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

// Accessi gestiti solo su MongoDB: CLI create-admin, regola unica sulle password, admin multi-negozio,
// isolamento dei proprietari e gestione utenti dal pannello. Password fittizie, valide solo in questi test.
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
const { PASSWORD_MIN_LENGTH } = await import('../src/lib/validators.js');
const { Category, Product, Session, Store, User } = await import('../src/db/models.js');
const media = await import('../src/lib/media.js');
const { runCreateAdmin } = await import('../scripts/create-admin.js');
const { runResetAdminPassword } = await import('../scripts/reset-admin-password.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const NOT_FOUND = { error: 'Not found' };
const v1 = (p: string) => `/api/v1${p}`;
// JPEG minimo valido nell'intestazione: APP0 (JFIF) e SOF0 con 200 x 100 pixel.
const JPG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF'), Buffer.alloc(1), Buffer.alloc(9),
  Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0xc8, 0x03]), Buffer.alloc(100),
]);
const HASH_PATTERN = /passwordHash|\$argon2|\$2[aby]\$/;

const ADMIN = { email: 'primo.admin@test.local', password: 'primo-admin-password-di-test' };
const OWNER_A = { email: 'owner.a@test.local', password: 'owner-a-password-di-test' };
const OWNER_B = { email: 'owner.b@test.local', password: 'owner-b-password-di-test' };

const cookieOf = (res: request.Response) =>
  ((res.headers['set-cookie'] as unknown as string[] | undefined) ?? []).find((c) => c.startsWith('sid='))!.split(';')[0];
async function login(acc: { email: string; password: string }) {
  const res = await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(acc);
  expect(res.status, `login ${acc.email}`).toBe(200);
  return cookieOf(res);
}
const as = (cookie: string) => ({
  get: (p: string) => request(app).get(v1(p)).set('Cookie', cookie),
  post: (p: string) => request(app).post(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  patch: (p: string) => request(app).patch(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
  del: (p: string) => request(app).delete(v1(p)).set('Cookie', cookie).set('Origin', ORIGIN),
});

/** Terminale finto per la CLI: risposte in coda, registra cosa viene stampato. */
function fakeIo(answers: string[]) {
  const queue = [...answers];
  const output: string[] = [];
  const asked: string[] = [];
  const next = async (q: string) => { asked.push(q); return queue.shift() ?? ''; };
  return { io: { ask: next, askHidden: next, log: (m: string) => output.push(m) }, output, asked };
}
const fakeDb = () => {
  const calls: string[] = [];
  return { calls, db: { connect: async (_u: string, name: string) => { calls.push(`connect:${name}`); }, disconnect: async () => { calls.push('disconnect'); } } };
};
const CLI_ENV = { MONGODB_URI: 'mongodb://example.invalid:27017', MONGODB_DB_NAME: 'vetrine_test_accounts' };

let adminCookie: string;
let ownerACookie: string;
let storeA: string; // macelleria-esempio
let storeB: string; // negozio-test

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_accounts');
  await seedStores(await loadSeedFiles(FIXTURES));
  expect((await createAdminIfMissing(ADMIN.email, ADMIN.password)).status).toBe('created');
  adminCookie = await login(ADMIN);
  const { body } = await as(adminCookie).get('/admin/stores');
  storeA = body.stores.find((s: { slug: string }) => s.slug === 'macelleria-esempio').id;
  storeB = body.stores.find((s: { slug: string }) => s.slug === 'negozio-test').id;
  for (const [acc, storeId] of [[OWNER_A, storeA], [OWNER_B, storeB]] as const) {
    expect((await as(adminCookie).post('/admin/users').send({ ...acc, role: 'shop_owner', storeId })).status).toBe(201);
  }
  ownerACookie = await login(OWNER_A);
});

afterAll(async () => {
  await disconnectDb();
});

beforeEach(() => { vi.mocked(media.uploadImage).mockClear(); });

describe('CLI create-admin', () => {
  const pw = 'cli-admin-password-di-test';

  it('crea l\'admin chiedendo email e password, senza mai stampare la password', async () => {
    const { io, output, asked } = fakeIo(['Nuovo.Admin@Test.Local', pw, pw, 's']);
    const { db, calls } = fakeDb();
    const code = await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io, db });
    expect(code).toBe(0);
    expect(asked).toHaveLength(4);
    expect(calls).toEqual(['connect:vetrine_test_accounts', 'disconnect']);
    const user = await User.findOne({ email: 'nuovo.admin@test.local' }).select('+passwordHash').lean();
    expect(user).toMatchObject({ role: 'admin', storeId: null, isActive: true });
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(output.join('\n')).not.toContain(pw);
    await login({ email: 'nuovo.admin@test.local', password: pw });
  });

  it('email già usata (anche con maiuscole diverse) => esce senza modificare nulla', async () => {
    const before = await User.findOne({ email: 'nuovo.admin@test.local' }).select('+passwordHash').lean();
    const count = await User.countDocuments();
    const { io, output } = fakeIo(['NUOVO.ADMIN@test.local', 'altra-password-lunga-abbastanza', 'altra-password-lunga-abbastanza', 's']);
    expect(await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io, db: fakeDb().db })).toBe(1);
    expect(output.join('\n')).toMatch(/Esiste già un account/);
    expect(await User.countDocuments()).toBe(count);
    const after = await User.findOne({ email: 'nuovo.admin@test.local' }).select('+passwordHash').lean();
    expect(after).toEqual(before);
    // Neanche un proprietario con quell'email viene trasformato in admin.
    const { io: io2 } = fakeIo([OWNER_A.email, pw, pw, 's']);
    expect(await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io: io2, db: fakeDb().db })).toBe(1);
    expect((await User.findOne({ email: OWNER_A.email }).lean())?.role).toBe('shop_owner');
  });

  it(`password sotto i ${PASSWORD_MIN_LENGTH} caratteri, diverse o conferma negata => nessun admin creato, nessun collegamento al DB`, async () => {
    const count = await User.countDocuments();
    for (const answers of [
      ['corta@test.local', 'a'.repeat(PASSWORD_MIN_LENGTH - 1)],
      ['diverse@test.local', 'password-lunga-numero-uno', 'password-lunga-numero-due'],
      ['negata@test.local', pw, pw, 'n'],
      ['email-non-valida', pw, pw, 's'],
    ]) {
      const { io } = fakeIo(answers);
      const { db, calls } = fakeDb();
      expect(await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io, db }), answers[0]).toBe(1);
      expect(calls, answers[0]).toEqual([]);
    }
    expect(await User.countDocuments()).toBe(count);
  });

  it('non accetta credenziali da variabili d\'ambiente o argomenti, né fuori da un terminale o su Render', async () => {
    const cases = [
      { argv: ['--email=x@test.local', '--password=abcdefghijklmnopq'], env: CLI_ENV, isTTY: true, msg: /Unica opzione ammessa/ },
      { argv: [], env: CLI_ENV, isTTY: false, msg: /terminale interattivo/ },
      { argv: [], env: { ...CLI_ENV, RENDER: 'true' }, isTTY: true, msg: /solo da locale/ },
      { argv: [], env: { MONGODB_DB_NAME: 'x' }, isTTY: true, msg: /MONGODB_URI mancante/ },
    ];
    for (const c of cases) {
      const { io, output, asked } = fakeIo([]);
      const { db, calls } = fakeDb();
      expect(await runCreateAdmin({ ...c, io, db })).toBe(1);
      expect(output.join('\n')).toMatch(c.msg);
      expect(asked).toEqual([]);
      expect(calls).toEqual([]);
    }
    // Variabili di credenziali presenti nell'ambiente: ignorate, email e password vengono comunque chieste.
    const { io, asked } = fakeIo(['ignorate@test.local', 'x', '']);
    await runCreateAdmin({ argv: [], env: { ...CLI_ENV, SEED_ADMIN_EMAIL: 'env@test.local', SEED_ADMIN_PASSWORD: 'env-password-123456' }, isTTY: true, io, db: fakeDb().db });
    expect(asked[0]).toMatch(/Email/);
    expect(await User.exists({ email: 'env@test.local' })).toBeNull();
  });

  it('--db=<nome> sceglie il database', async () => {
    const { io } = fakeIo(['altro.db@test.local', pw, pw, 'n']);
    const { db } = fakeDb();
    const { io: io2 } = fakeIo(['altro.db@test.local', pw, pw, 's']);
    const { db: db2, calls } = fakeDb();
    await runCreateAdmin({ argv: ['--db=vetrine_test_accounts'], env: { ...CLI_ENV, MONGODB_DB_NAME: 'nome_ignorato' }, isTTY: true, io, db });
    expect(await runCreateAdmin({ argv: ['--db=vetrine_test_accounts'], env: { ...CLI_ENV, MONGODB_DB_NAME: 'nome_ignorato' }, isTTY: true, io: io2, db: db2 })).toBe(0);
    expect(calls[0]).toBe('connect:vetrine_test_accounts');
  });
});

describe('CLI reset-admin-password', () => {
  const acc = { email: 'smemorato.admin@test.local', password: 'vecchia-password-di-test' };
  const newPw = 'nuova-password-di-test';
  const loginStatus = (email: string, password: string) =>
    request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send({ email, password }).then((r) => r.status);
  const openSessions = async (email: string) =>
    Session.countDocuments({ userId: (await User.findOne({ email }).lean())!._id, revokedAt: null });

  beforeAll(async () => {
    expect((await createAdminIfMissing(acc.email, acc.password)).status).toBe('created');
  });

  it('cambia la password chiedendo email e password, chiude le sessioni e non stampa mai la password', async () => {
    await login(acc);
    expect(await openSessions(acc.email)).toBeGreaterThan(0);
    const { io, output, asked } = fakeIo(['Smemorato.Admin@Test.Local', newPw, newPw, 's']);
    const { db, calls } = fakeDb();
    expect(await runResetAdminPassword({ argv: [], env: CLI_ENV, isTTY: true, io, db })).toBe(0);
    expect(asked).toHaveLength(4);
    expect(calls).toEqual(['connect:vetrine_test_accounts', 'disconnect']);
    expect(output.join('\n')).toMatch(/Password di smemorato\.admin@test\.local cambiata/);
    expect(output.join('\n')).not.toContain(newPw);
    expect(await openSessions(acc.email)).toBe(0);
    expect(await loginStatus(acc.email, acc.password)).toBe(401);
    await login({ email: acc.email, password: newPw });
    const user = await User.findOne({ email: acc.email }).select('+passwordHash').lean();
    expect(user).toMatchObject({ role: 'admin', storeId: null, isActive: true });
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('admin disattivato => riattivato con la nuova password', async () => {
    await User.updateOne({ email: acc.email }, { $set: { isActive: false } });
    const pw = 'password-dopo-disattivazione';
    const { io, output } = fakeIo([acc.email, pw, pw, 's']);
    expect(await runResetAdminPassword({ argv: [], env: CLI_ENV, isTTY: true, io, db: fakeDb().db })).toBe(0);
    expect(output.join('\n')).toMatch(/era disattivato ed è stato riattivato/);
    await login({ email: acc.email, password: pw });
  });

  it('email di un proprietario o inesistente => nessuna modifica', async () => {
    const before = await User.findOne({ email: OWNER_A.email }).select('+passwordHash').lean();
    const count = await User.countDocuments();
    for (const email of [OWNER_A.email, 'nessuno@test.local']) {
      const { io, output } = fakeIo([email, newPw, newPw, 's']);
      expect(await runResetAdminPassword({ argv: [], env: CLI_ENV, isTTY: true, io, db: fakeDb().db }), email).toBe(1);
      expect(output.join('\n')).toMatch(/Nessun amministratore/);
    }
    expect(await User.findOne({ email: OWNER_A.email }).select('+passwordHash').lean()).toEqual(before);
    expect(await User.countDocuments()).toBe(count);
  });

  it('password corta, diverse, conferma negata o email non valida => nessun collegamento al DB', async () => {
    const before = await User.findOne({ email: acc.email }).select('+passwordHash').lean();
    for (const answers of [
      [acc.email, 'a'.repeat(PASSWORD_MIN_LENGTH - 1)],
      [acc.email, 'password-lunga-numero-uno', 'password-lunga-numero-due'],
      [acc.email, newPw, newPw, 'n'],
      ['email-non-valida', newPw, newPw, 's'],
    ]) {
      const { io } = fakeIo(answers);
      const { db, calls } = fakeDb();
      expect(await runResetAdminPassword({ argv: [], env: CLI_ENV, isTTY: true, io, db }), answers.join(' ')).toBe(1);
      expect(calls).toEqual([]);
    }
    expect(await User.findOne({ email: acc.email }).select('+passwordHash').lean()).toEqual(before);
  });

  it('stessi limiti di create-admin: niente argomenti, solo terminale, mai su Render', async () => {
    for (const c of [
      { argv: ['--email=x@test.local'], env: CLI_ENV, isTTY: true, msg: /Unica opzione ammessa/ },
      { argv: [], env: CLI_ENV, isTTY: false, msg: /terminale interattivo/ },
      { argv: [], env: { ...CLI_ENV, RENDER: 'true' }, isTTY: true, msg: /solo da locale/ },
      { argv: [], env: { MONGODB_DB_NAME: 'x' }, isTTY: true, msg: /MONGODB_URI mancante/ },
    ]) {
      const { io, output, asked } = fakeIo([]);
      const { db, calls } = fakeDb();
      expect(await runResetAdminPassword({ ...c, io, db })).toBe(1);
      expect(output.join('\n')).toMatch(c.msg);
      expect(asked).toEqual([]);
      expect(calls).toEqual([]);
    }
  });
});

describe(`password: almeno ${PASSWORD_MIN_LENGTH} caratteri ovunque`, () => {
  const short = 'x'.repeat(PASSWORD_MIN_LENGTH - 1);
  const ok = 'y'.repeat(PASSWORD_MIN_LENGTH);

  it('API: creazione admin, creazione proprietario (due route) e reset rifiutano password corte', async () => {
    const api = as(adminCookie);
    expect((await api.post('/admin/users').send({ email: 'corto1@test.local', password: short })).status).toBe(400);
    expect((await api.post('/admin/users').send({ email: 'corto2@test.local', password: short, role: 'shop_owner', storeId: storeB })).status).toBe(400);
    expect((await api.post(`/admin/stores/${storeB}/owners`).send({ email: 'corto3@test.local', password: short })).status).toBe(400);
    const owner = await User.findOne({ email: OWNER_B.email }).lean();
    expect((await api.patch(`/admin/users/${owner!._id}`).send({ password: short })).status).toBe(400);
    expect((await api.patch(`/admin/stores/${storeB}/owners/${owner!._id}`).send({ password: short })).status).toBe(400);
    expect(await User.exists({ email: /^corto/ })).toBeNull();
    expect((await api.post('/admin/users').send({ email: 'lunga.giusta@test.local', password: ok })).status).toBe(201);
  });

  it('CLI e funzione condivisa: stessa soglia', async () => {
    expect(await createAdminIfMissing('corta2@test.local', short)).toMatchObject({ status: 'invalid' });
    expect((await createAdminIfMissing('giusta2@test.local', ok)).status).toBe('created');
  });

  it('frontend: stesso valore minimo nei form', async () => {
    const fs = await import('node:fs/promises');
    const src = await fs.readFile(new URL('../../web/src/lib/password.ts', import.meta.url), 'utf8');
    expect(src).toMatch(new RegExp(`PASSWORD_MIN_LENGTH = ${PASSWORD_MIN_LENGTH};`));
  });

  it('il login resta possibile per un account esistente con password più corta (nessuno resta chiuso fuori)', async () => {
    const { hashPassword } = await import('../src/lib/password.js');
    await User.create({ email: 'vecchio.admin@test.local', passwordHash: await hashPassword('corta'), role: 'admin', storeId: null });
    await login({ email: 'vecchio.admin@test.local', password: 'corta' });
  });

  // Valori letterali, non ricavati dalla costante: fissano la regola "minimo 8" in modo esplicito.
  it('la soglia è 8: 7 caratteri rifiutati, 8 accettati (API, reset e CLI)', async () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    const seven = 'abcdefg';
    const eight = 'abcdefgh';
    const api = as(adminCookie);
    expect((await api.post('/admin/users').send({ email: 'sette@test.local', password: seven })).status).toBe(400);
    expect((await api.post('/admin/users').send({ email: 'sette2@test.local', password: seven, role: 'shop_owner', storeId: storeB })).status).toBe(400);
    expect((await api.post(`/admin/stores/${storeB}/owners`).send({ email: 'sette3@test.local', password: seven })).status).toBe(400);
    expect(await createAdminIfMissing('sette4@test.local', seven)).toMatchObject({ status: 'invalid', message: 'La password deve avere almeno 8 caratteri' });
    const { io, output } = fakeIo(['sette5@test.local', seven]);
    expect(await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io, db: fakeDb().db })).toBe(1);
    expect(output.join('\n')).toMatch(/almeno 8 caratteri/);
    expect(await User.exists({ email: /^sette/ })).toBeNull();

    expect((await api.post('/admin/users').send({ email: 'otto@test.local', password: eight })).status).toBe(201);
    await login({ email: 'otto@test.local', password: eight });
    const owner = await api.post('/admin/users').send({ email: 'otto.owner@test.local', password: eight, role: 'shop_owner', storeId: storeB });
    expect(owner.status).toBe(201);
    expect((await api.patch(`/admin/users/${owner.body.user.id}`).send({ password: 'hgfedcba' })).status).toBe(200);
    await login({ email: 'otto.owner@test.local', password: 'hgfedcba' });
    const cli = fakeIo(['otto.cli@test.local', eight, eight, 's']);
    expect(await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io: cli.io, db: fakeDb().db })).toBe(0);
    await login({ email: 'otto.cli@test.local', password: eight });
  });

  it('password con spazi accettata se rispetta la lunghezza, salvata senza tagli', async () => {
    const api = as(adminCookie);
    for (const [email, password] of [
      ['spazi1@test.local', 'ab cd ef'], // 8 caratteri, spazi in mezzo
      ['spazi2@test.local', ' abcdef '], // spazi iniziale e finale contano
      ['spazi3@test.local', 'una frase lunga con spazi'],
    ] as const) {
      expect((await api.post('/admin/users').send({ email, password })).status, JSON.stringify(password)).toBe(201);
      await login({ email, password });
      // Nessun trim: la stessa password senza spazi ai bordi non entra.
      if (password.trim() !== password) {
        expect((await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send({ email, password: password.trim() })).status).toBe(401);
      }
    }
    // 7 caratteri contando gli spazi => rifiutata.
    expect((await api.post('/admin/users').send({ email: 'spazi4@test.local', password: 'ab cd e' })).status).toBe(400);
    const cli = fakeIo(['spazi.cli@test.local', 'ab cd ef', 'ab cd ef', 's']);
    expect(await runCreateAdmin({ argv: [], env: CLI_ENV, isTTY: true, io: cli.io, db: fakeDb().db })).toBe(0);
    await login({ email: 'spazi.cli@test.local', password: 'ab cd ef' });
  });
});

describe('admin multi-negozio', () => {
  it('l\'admin vede tutti i negozi e modifica anagrafica, categorie, prodotti, disponibilità e foto di quello scelto', async () => {
    const api = as(adminCookie);
    const list = await api.get('/admin/stores');
    expect(list.body.stores.map((s: { id: string }) => s.id).sort()).toEqual([storeA, storeB].sort());

    // Negozio B scelto dal selettore: tutte le modifiche vanno su B, A resta invariato.
    const before = (await request(app).get(v1('/public/stores/macelleria-esempio'))).body;
    expect((await api.patch(`/admin/stores/${storeB}`).send({ name: 'Negozio Test Rinominato', address: 'Via Prova 1' })).status).toBe(200);
    const cat = await api.post(`/admin/stores/${storeB}/categories`).send({ name: 'Nuova', slug: 'nuova' });
    expect(cat.status).toBe(201);
    const prod = await api.post(`/admin/stores/${storeB}/products`).send({ name: 'Prodotto admin', categoryId: cat.body.category.id });
    expect(prod.status).toBe(201);
    expect((await api.patch(`/admin/stores/${storeB}/products/${prod.body.product.id}`).send({ isAvailable: false })).status).toBe(200);
    expect((await api.post(`/admin/stores/${storeB}/products/${prod.body.product.id}/image`)
      .attach('file', JPG, { filename: 'p.jpg', contentType: 'image/jpeg' })).status).toBe(201);
    expect((await api.post(`/admin/stores/${storeB}/cover`).attach('file', JPG, { filename: 'c.jpg', contentType: 'image/jpeg' })).status).toBe(201);
    expect(vi.mocked(media.uploadImage).mock.calls.map((c) => c[1])).toEqual([storeB, storeB]);

    const pubB = (await request(app).get(v1('/public/stores/negozio-test'))).body;
    expect(pubB.store).toMatchObject({ name: 'Negozio Test Rinominato', address: 'Via Prova 1' });
    expect(pubB.store.heroImageUrl).toMatch(new RegExp(`vetrine/${storeB}/cover/`));
    const p = pubB.products.find((x: { name: string }) => x.name === 'Prodotto admin');
    expect(p).toMatchObject({ isAvailable: false, categoryId: cat.body.category.id });
    expect(p.imageUrl).toMatch(new RegExp(`vetrine/${storeB}/products/`));
    expect((await request(app).get(v1('/public/stores/macelleria-esempio'))).body).toEqual(before);

    // Poi sceglie A: anche lì può modificare.
    expect((await api.patch(`/admin/stores/${storeA}`).send({ phone: '011 123456' })).status).toBe(200);
  });
});

describe('isolamento dei proprietari (controllo lato server)', () => {
  it('l\'owner vede solo il proprio negozio', async () => {
    const res = await as(ownerACookie).get('/admin/stores');
    expect(res.body.stores.map((s: { id: string }) => s.id)).toEqual([storeA]);
  });

  it('cambiando l\'id del negozio nella richiesta ogni route del negozio altrui risponde 404, senza effetti', async () => {
    const api = as(ownerACookie);
    const prodB = await Product.findOne({ storeId: storeB }).lean();
    const catB = await Category.findOne({ storeId: storeB }).lean();
    const snapshot = async () => JSON.stringify({
      store: await Store.findById(storeB).lean(),
      products: await Product.find({ storeId: storeB }).sort({ _id: 1 }).lean(),
      categories: await Category.find({ storeId: storeB }).sort({ _id: 1 }).lean(),
      owners: await User.find({ storeId: storeB }).sort({ _id: 1 }).lean(),
    });
    const before = await snapshot();
    const b = `/admin/stores/${storeB}`;
    const attempts = [
      api.get(b), api.patch(b).send({ description: 'intruso' }),
      api.patch(`${b}/theme`).send({ tagline: 'intruso' }),
      api.post(`${b}/cover`).attach('file', JPG, { filename: 'x.jpg', contentType: 'image/jpeg' }), api.del(`${b}/cover`),
      api.get(`${b}/categories`), api.post(`${b}/categories`).send({ name: 'X', slug: 'x' }),
      api.patch(`${b}/categories/${catB!._id}`).send({ name: 'x' }), api.del(`${b}/categories/${catB!._id}`),
      api.get(`${b}/products`), api.post(`${b}/products`).send({ name: 'Intruso' }),
      api.patch(`${b}/products/${prodB!._id}`).send({ isAvailable: false }), api.del(`${b}/products/${prodB!._id}`),
      api.post(`${b}/products/${prodB!._id}/image`).attach('file', JPG, { filename: 'x.jpg', contentType: 'image/jpeg' }),
      api.del(`${b}/products/${prodB!._id}/image`),
      api.get(`${b}/owners`), api.post(`${b}/owners`).send({ email: 'x@test.local', password: 'abcdefghijklmnopq' }),
    ];
    for (const a of attempts) {
      const res = await a;
      expect(res.status, `${res.req.method} ${res.req.path}`).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    }
    // Risorse di B passando dal proprio negozio A.
    for (const a of [
      api.patch(`/admin/stores/${storeA}/products/${prodB!._id}`).send({ isAvailable: false }),
      api.del(`/admin/stores/${storeA}/categories/${catB!._id}`),
    ]) expect((await a).status).toBe(404);
    // storeId nel body, o campi che solo l'admin può cambiare => 400.
    expect((await api.post(`/admin/stores/${storeA}/products`).send({ name: 'Furbo', storeId: storeB })).status).toBe(400);
    expect((await api.patch(`/admin/stores/${storeA}`).send({ isActive: false })).status).toBe(400);
    expect(media.uploadImage).not.toHaveBeenCalled();
    expect(await snapshot()).toBe(before);
  });

  it('l\'owner non gestisce utenti', async () => {
    const api = as(ownerACookie);
    expect((await api.get('/admin/users')).status).toBe(403);
    expect((await api.post('/admin/users').send({ email: 'x@test.local', password: 'abcdefghijklmnopq', role: 'shop_owner', storeId: storeA })).status).toBe(403);
  });
});

describe('gestione utenti dal pannello', () => {
  it('l\'admin crea un owner assegnandogli un negozio; nelle risposte mai la password né l\'hash', async () => {
    const api = as(adminCookie);
    const acc = { email: 'owner.c@test.local', password: 'owner-c-password-di-test' };
    const created = await api.post('/admin/users').send({ ...acc, role: 'shop_owner', storeId: storeB });
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ role: 'shop_owner', store: { id: storeB, slug: 'negozio-test' }, isActive: true });
    expect(JSON.stringify(created.body)).not.toMatch(HASH_PATTERN);
    expect(JSON.stringify(created.body)).not.toContain(acc.password);
    const ownerC = await login(acc);
    expect((await as(ownerC).get('/admin/stores')).body.stores.map((s: { id: string }) => s.id)).toEqual([storeB]);

    const viaStore = await api.post(`/admin/stores/${storeA}/owners`).send({ email: 'owner.d@test.local', password: 'owner-d-password-di-test' });
    expect(viaStore.status).toBe(201);
    expect(JSON.stringify(viaStore.body)).not.toMatch(HASH_PATTERN);
    for (const res of [await api.get('/admin/users'), await api.get(`/admin/stores/${storeA}/owners`)]) {
      expect(JSON.stringify(res.body)).not.toMatch(HASH_PATTERN);
    }
    const stored = await User.findOne({ email: acc.email }).select('+passwordHash').lean();
    expect(stored!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('negozio mancante o inesistente per un owner, negozio per un admin => 400', async () => {
    const api = as(adminCookie);
    for (const body of [
      { email: 'e1@test.local', password: 'abcdefghijklmnopq', role: 'shop_owner' },
      { email: 'e2@test.local', password: 'abcdefghijklmnopq', role: 'shop_owner', storeId: '000000000000000000000000' },
      { email: 'e3@test.local', password: 'abcdefghijklmnopq', role: 'admin', storeId: storeA },
      { email: 'e4@test.local', password: 'abcdefghijklmnopq', role: 'superuser' },
    ]) expect((await api.post('/admin/users').send(body)).status, JSON.stringify(body.role)).toBe(400);
    expect(await User.exists({ email: /^e[1-4]@/ })).toBeNull();
  });

  it('disattiva, riattiva e reimposta la password di un utente (risposte senza hash)', async () => {
    const api = as(adminCookie);
    const owner = await User.findOne({ email: OWNER_B.email }).lean();
    const off = await api.patch(`/admin/users/${owner!._id}`).send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.user.isActive).toBe(false);
    expect((await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(OWNER_B)).status).toBe(401);
    expect((await api.patch(`/admin/users/${owner!._id}`).send({ isActive: true })).body.user.isActive).toBe(true);

    const newPw = 'owner-b-nuova-password-di-test';
    const reset = await api.patch(`/admin/users/${owner!._id}`).send({ password: newPw });
    expect(reset.status).toBe(200);
    expect(JSON.stringify(reset.body)).not.toMatch(HASH_PATTERN);
    expect(JSON.stringify(reset.body)).not.toContain(newPw);
    expect((await request(app).post(v1('/auth/login')).set('Origin', ORIGIN).send(OWNER_B)).status).toBe(401);
    await login({ email: OWNER_B.email, password: newPw });
  });

  it('l\'admin non può disattivare sé stesso', async () => {
    const me = (await as(adminCookie).get('/auth/me')).body.user;
    const res = await as(adminCookie).patch(`/admin/users/${me.id}`).send({ isActive: false });
    expect(res.status).toBe(400);
    expect((await User.findById(me.id).lean())?.isActive).toBe(true);
  });

  it('l\'ultimo admin attivo non può essere disattivato', async () => {
    // Restano attivi solo due admin, X e Y.
    const x = { email: 'admin.x@test.local', password: 'admin-x-password-di-test' };
    const y = { email: 'admin.y@test.local', password: 'admin-y-password-di-test' };
    for (const acc of [x, y]) expect((await createAdminIfMissing(acc.email, acc.password)).status).toBe('created');
    const xCookie = await login(x);
    const yCookie = await login(y);
    const mongoose = (await import('mongoose')).default;
    await User.updateMany({ role: 'admin', email: mongoose.trusted({ $nin: [x.email, y.email] }) }, { $set: { isActive: false } });
    const xId = String((await User.findOne({ email: x.email }).lean())!._id);
    const yId = String((await User.findOne({ email: y.email }).lean())!._id);

    // 1) Controllo preventivo: se non resta nessun altro admin attivo => 409, nessuna modifica.
    const count = vi.spyOn(User, 'countDocuments').mockImplementationOnce(() => Promise.resolve(0) as never);
    const pre = await as(xCookie).patch(`/admin/users/${yId}`).send({ isActive: false });
    expect(pre.status).toBe(409);
    expect(pre.body.error).toMatch(/ultimo amministratore attivo/);
    expect((await User.findById(yId).lean())?.isActive).toBe(true);

    // 2) Rete di sicurezza: se dopo la scrittura risultano zero admin attivi, la disattivazione viene annullata.
    count.mockImplementationOnce(() => Promise.resolve(1) as never).mockImplementationOnce(() => Promise.resolve(0) as never);
    const post = await as(xCookie).patch(`/admin/users/${yId}`).send({ isActive: false });
    expect(post.status).toBe(409);
    expect((await User.findById(yId).lean())?.isActive).toBe(true);
    count.mockRestore();

    // 3) Caso reale: X e Y si disattivano a vicenda nello stesso momento => almeno uno resta attivo.
    const results = await Promise.all([
      as(xCookie).patch(`/admin/users/${yId}`).send({ isActive: false }),
      as(yCookie).patch(`/admin/users/${xId}`).send({ isActive: false }),
    ]);
    for (const r of results) expect([200, 401, 409]).toContain(r.status);
    expect(await User.countDocuments({ role: 'admin', isActive: true })).toBeGreaterThanOrEqual(1);
  });
});
