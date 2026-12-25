import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

// Guide alle carni: modulo dell'admin, guide modificate dall'owner, bozze non pubblicabili,
// allergeni calcolati dai prodotti con il flag "verificati". Password fittizie, valide solo in questi test.
const { createApp } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db/mongo.js');
const { loadSeedFiles, seedStores } = await import('../src/seed-data.js');
const FIXTURES = decodeURIComponent(new URL('./fixtures/seed', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
const { createAdminIfMissing } = await import('../src/lib/accounts.js');
const { DEFAULT_GUIDES, allergenSummary, compositionChanged, draftFields } = await import('../src/lib/guides.js');
const { Category, Guide, Product } = await import('../src/db/models.js');

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const v1 = (p: string) => `/api/v1${p}`;
const SLUG = 'macelleria-esempio';

const ADMIN = { email: 'admin.guide@test.local', password: 'admin-guide-password' };
const OWNER_A = { email: 'owner.guide.a@test.local', password: 'owner-guide-a-password' };
const OWNER_B = { email: 'owner.guide.b@test.local', password: 'owner-guide-b-password' };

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
const pub = (p: string) => request(app).get(v1(`/public${p}`));

let admin: ReturnType<typeof as>;
let ownerA: ReturnType<typeof as>;
let ownerB: ReturnType<typeof as>;
let storeA: string;
let storeB: string;
let bovino: string;
let pollame: string;
let fiorentina: string;
let hamburger: string;
let pettoPollo: string;
let prodottoB: string;

const guidesUrl = () => `/admin/stores/${storeA}/guides`;
const custom = {
  meatType: 'bovino' as const,
  intro: 'Carne di fassona piemontese, da piccoli allevamenti della provincia.',
  storage: 'In frigorifero, nella confezione del banco, entro tre giorni.',
  cookingName: 'Alla brace',
  cookingText: 'Brace viva, pochi minuti per lato, sale grosso alla fine.',
};

beforeAll(async () => {
  await connectDb(process.env.MONGODB_URI!, 'vetrine_test_guides');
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
  const cats = await Category.find({ storeId: storeA }).lean();
  bovino = String(cats.find((c) => c.slug === 'bovino')!._id);
  pollame = String(cats.find((c) => c.slug === 'pollame')!._id);
  const prods = await Product.find({ storeId: storeA }).lean();
  const id = (slug: string) => String(prods.find((p) => p.slug === slug)!._id);
  fiorentina = id('fiorentina-di-bovino');
  hamburger = id('hamburger-di-bovino');
  pettoPollo = id('petto-di-pollo');
  prodottoB = String((await Product.findOne({ storeId: storeB }).lean())!._id);
});

afterAll(async () => {
  await disconnectDb();
});

describe('regole (funzioni pure)', () => {
  it('bozza: testi vuoti o identici a quelli di esempio (spazi ignorati)', () => {
    const def = DEFAULT_GUIDES.bovino;
    expect(draftFields('bovino', def)).toEqual(['intro', 'storage', 'cookingText']);
    expect(draftFields('bovino', { ...def, intro: `  ${def.intro.replace(/ /g, '   ')} ` })).toContain('intro');
    expect(draftFields('bovino', { ...custom, cookingName: '' })).toEqual(['cookingName']);
    expect(draftFields('bovino', custom)).toEqual([]);
    // Testo di esempio di un'altra carne: resta una bozza.
    expect(draftFields('suino', { ...custom, intro: def.intro })).toEqual(['intro']);
  });

  it('allergeni: "nessuno" solo se tutti verificati; un prodotto non verificato => incompleti', () => {
    expect(allergenSummary([])).toEqual({ status: 'incomplete', allergens: [] });
    expect(allergenSummary([{ allergens: [], allergensVerified: true }])).toEqual({ status: 'none', allergens: [] });
    expect(allergenSummary([{ allergens: ['glutine'], allergensVerified: true }, { allergens: [], allergensVerified: true }]))
      .toEqual({ status: 'some', allergens: ['glutine'] });
    expect(allergenSummary([{ allergens: [], allergensVerified: true }, { allergens: ['latte'], allergensVerified: false }]))
      .toEqual({ status: 'incomplete', allergens: ['latte'] });
  });

  it('composizione cambiata: allergeni (ordine ignorato) o ingredienti', () => {
    const before = { allergens: ['latte', 'glutine'], ingredients: 'Suino, sale' };
    expect(compositionChanged(before, { allergens: ['glutine', 'latte'] })).toBe(false);
    expect(compositionChanged(before, { ingredients: ' Suino,  sale ' })).toBe(false);
    expect(compositionChanged(before, {})).toBe(false);
    expect(compositionChanged(before, { allergens: ['latte'] })).toBe(true);
    expect(compositionChanged(before, { ingredients: 'Suino, sale, pepe' })).toBe(true);
  });
});

describe('modulo e permessi', () => {
  it('modulo spento: 403 per owner e admin; nessuna guida in vetrina', async () => {
    expect((await ownerA.get(guidesUrl())).status).toBe(403);
    expect((await admin.get(guidesUrl())).status).toBe(403);
    expect((await pub(`/stores/${SLUG}`)).body.guides).toEqual([]);
  });

  it('solo l’admin attiva il modulo; attivarlo non spegne gli ordini', async () => {
    expect((await ownerA.patch(`/admin/stores/${storeA}`).send({ modules: { guides: true } })).status).toBe(400);
    expect((await admin.patch(`/admin/stores/${storeA}`).send({ modules: { orders: true } })).status).toBe(200);
    const res = await admin.patch(`/admin/stores/${storeA}`).send({ modules: { guides: true } });
    expect(res.status).toBe(200);
    expect(res.body.store.modules).toEqual({ orders: true, guides: true });
  });

  it('l’owner di un altro negozio non vede né modifica le guide; categoria altrui => 404', async () => {
    expect((await ownerB.get(guidesUrl())).status).toBe(404);
    expect((await ownerB.put(`${guidesUrl()}/${bovino}`).send({ ...custom, recommendedProductIds: [], published: false })).status).toBe(404);
    const catB = String((await Category.findOne({ storeId: storeB }).lean())!._id);
    expect((await ownerA.put(`${guidesUrl()}/${catB}`).send({ ...custom, recommendedProductIds: [], published: false })).status).toBe(404);
  });
});

describe('bozze e pubblicazione', () => {
  it('testi di esempio: si salvano come bozza ma non si pubblicano; in vetrina 404', async () => {
    const draft = { meatType: 'bovino', ...DEFAULT_GUIDES.bovino, recommendedProductIds: [fiorentina] };
    const refused = await ownerA.put(`${guidesUrl()}/${bovino}`).send({ ...draft, published: true });
    expect(refused.status).toBe(400);
    expect(refused.body.draftFields).toEqual(['intro', 'storage', 'cookingText']);
    expect((await ownerA.put(`${guidesUrl()}/${bovino}`).send({ ...draft, published: false })).status).toBe(200);
    expect((await pub(`/stores/${SLUG}/guides/bovino`)).status).toBe(404);
    expect((await pub(`/stores/${SLUG}`)).body.guides).toEqual([]);
  });

  it('tagli consigliati solo della stessa categoria e dello stesso negozio', async () => {
    for (const ids of [[pettoPollo], [prodottoB], [fiorentina, '000000000000000000000000']]) {
      const res = await ownerA.put(`${guidesUrl()}/${bovino}`).send({ ...custom, recommendedProductIds: ids, published: false });
      expect(res.status, ids.join()).toBe(400);
    }
  });

  it('testi riscritti: pubblicata, in vetrina con link e pagina; storeId nel body => 400', async () => {
    expect((await ownerA.put(`${guidesUrl()}/${bovino}`).send({ ...custom, recommendedProductIds: [], published: true, storeId: storeB })).status).toBe(400);
    const res = await ownerA.put(`${guidesUrl()}/${bovino}`).send({ ...custom, recommendedProductIds: [fiorentina], published: true });
    expect(res.status, res.body.error).toBe(200);
    expect((await pub(`/stores/${SLUG}`)).body.guides).toEqual([{ categoryId: bovino, meatType: 'bovino' }]);
    const page = await pub(`/stores/${SLUG}/guides/bovino`);
    expect(page.status).toBe(200);
    expect(page.body.guide.intro).toBe(custom.intro);
    expect(page.body.recommendedProductIds).toEqual([fiorentina]);
    expect(page.body.products.map((p: { slug: string }) => p.slug).sort()).toEqual(['fiorentina-di-bovino', 'hamburger-di-bovino']);
    expect(page.body.products[0]).not.toHaveProperty('allergensVerified');
    expect(JSON.stringify(page.body)).not.toContain('storeId');
  });
});

describe('allergeni verificati', () => {
  const productUrl = (id: string) => `/admin/stores/${storeA}/products/${id}`;
  const summary = async () => (await pub(`/stores/${SLUG}/guides/bovino`)).body.allergens;

  it('prodotti non verificati => dati incompleti; tutti verificati e senza allergeni => nessuno', async () => {
    expect(await summary()).toEqual({ status: 'incomplete', allergens: [] });
    for (const id of [fiorentina, hamburger]) {
      expect((await ownerA.patch(productUrl(id)).send({ allergensVerified: true })).status).toBe(200);
    }
    expect(await summary()).toEqual({ status: 'none', allergens: [] });
  });

  it('cambiano allergeni o ingredienti => "verificati" torna falso da solo', async () => {
    const r1 = await ownerA.patch(productUrl(hamburger)).send({ allergens: ['glutine'] });
    expect(r1.body.product.allergensVerified).toBe(false);
    expect(await summary()).toEqual({ status: 'incomplete', allergens: ['glutine'] });
    // Salvataggio senza cambi di composizione: il flag resta com'è.
    expect((await ownerA.patch(productUrl(fiorentina)).send({ name: 'Fiorentina di bovino', allergens: [] })).body.product.allergensVerified).toBe(true);
    const r2 = await ownerA.patch(productUrl(fiorentina)).send({ ingredients: 'Bovino adulto, frollatura 30 giorni' });
    expect(r2.body.product.allergensVerified).toBe(false);
  });

  it('riconfermato nello stesso salvataggio => resta verificato', async () => {
    const r = await ownerA.patch(productUrl(hamburger)).send({ allergens: ['glutine', 'senape'], allergensVerified: true });
    expect(r.body.product.allergensVerified).toBe(true);
    await ownerA.patch(productUrl(fiorentina)).send({ allergensVerified: true });
    expect(await summary()).toEqual({ status: 'some', allergens: ['glutine', 'senape'] });
  });
});

describe('pulizia', () => {
  it('modulo spento => la guida pubblicata sparisce dalla vetrina', async () => {
    await admin.patch(`/admin/stores/${storeA}`).send({ modules: { guides: false } });
    expect((await pub(`/stores/${SLUG}/guides/bovino`)).status).toBe(404);
    expect((await pub(`/stores/${SLUG}`)).body.guides).toEqual([]);
    await admin.patch(`/admin/stores/${storeA}`).send({ modules: { guides: true } });
  });

  it('prodotto eliminato => tolto dai consigliati; categoria eliminata => guida eliminata', async () => {
    await ownerA.put(`${guidesUrl()}/${pollame}`).send({ ...custom, meatType: 'pollame', recommendedProductIds: [pettoPollo], published: false });
    expect((await ownerA.del(`/admin/stores/${storeA}/products/${pettoPollo}`)).status).toBe(204);
    expect((await Guide.findOne({ storeId: storeA, categoryId: pollame }).lean())!.recommendedProductIds).toEqual([]);
    expect((await ownerA.del(`/admin/stores/${storeA}/categories/${pollame}`)).status).toBe(204);
    expect(await Guide.exists({ storeId: storeA, categoryId: pollame })).toBeNull();
  });
});
