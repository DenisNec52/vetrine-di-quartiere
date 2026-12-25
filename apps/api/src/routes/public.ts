import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Category, Guide, PageView, Product, StockPlan, Store, type DayHours } from '../db/models.js';
import { CLICK_ACTIONS, activeOffer, isClosedOn, upcomingClosures, type Closure } from '../lib/storeExtras.js';
import { romeToday } from '../lib/orders.js';
import { allergenSummary } from '../lib/guides.js';
import { notFound } from '../lib/http.js';
import { customerPhone, email, objectId, personName, productSlug, slug as slugSchema } from '../lib/validators.js';
import { orderLimiter } from '../middleware/security.js';
import { ShortageError, createOrder } from '../lib/orders.js';
import { availabilityOf, defaultPrivacyNotice, onlineOrdersOpen, orderDays, orderingOf, slotsFor } from '../lib/ordering.js';
import { isUnit, planDate, sameBaseUnit } from '../lib/stock.js';

const router = Router();

// Proiezioni esplicite: un campo aggiunto in futuro allo schema non finisce in pubblico per errore.
const PUBLIC_STORE_FIELDS = 'slug name description address phone latitude longitude openingHours heroImageUrl theme reviewUrl kind demo';
const PRODUCT_CARD_FIELDS = 'slug categoryId name description allergens pagePublished imageUrl imageAlt priceCents unit isAvailable sortOrder';

const toPublic = <T extends { _id: unknown }>(doc: T) => {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
};

// Lo storeId si ricava SOLO dallo slug, lato server. Negozio inattivo = inesistente.
async function findActiveStore(rawSlug: unknown) {
  const parsed = slugSchema.safeParse(rawSlug);
  if (!parsed.success) return null;
  const store = await Store.findOne({ slug: parsed.data, isActive: true }).select(`${PUBLIC_STORE_FIELDS} modules ordering closures offer`).lean();
  if (!store) return null;
  // modules e ordering non escono mai: in pubblico si dice solo se gli ordini online sono aperti.
  // Chiusure passate e offerte scadute non escono.
  const { modules, ordering, closures, offer, ...rest } = store;
  const today = romeToday();
  return {
    store: {
      ...rest, onlineOrders: onlineOrdersOpen({ modules, ordering }),
      closures: upcomingClosures(closures as Closure[], today), offer: activeOffer(offer, today),
    },
    guidesOn: !!modules?.guides,
  };
}

// Guide pubblicate (solo con il modulo attivo): la vetrina mette il link sotto la categoria.
const publishedGuides = (storeId: mongoose.Types.ObjectId) =>
  Guide.find({ storeId, published: true }).select('categoryId meatType').lean();

// Negozio con ordini online aperti, con le impostazioni (uso interno, non vanno in risposta).
async function findOrderingStore(rawSlug: unknown) {
  const parsed = slugSchema.safeParse(rawSlug);
  if (!parsed.success) return null;
  const store = await Store.findOne({ slug: parsed.data, isActive: true }).select('name address openingHours modules ordering closures').lean();
  return store && onlineOrdersOpen(store) ? store : null;
}
const orderableProducts = (storeId: mongoose.Types.ObjectId) =>
  Product.find({ storeId, isAvailable: true, unit: mongoose.trusted({ $in: ['kg', 'etto', 'pz', 'conf'] }) })
    .select('name unit priceCents imageUrl imageAlt categoryId sortOrder').sort({ sortOrder: 1, name: 1 }).lean();

// GET /api/v1/public/directory — negozi attivi per la home e la sitemap, con le pagine pubblicate
// (prodotti e guide) e la data dell'ultima modifica. Solo dati già visibili nelle vetrine.
const DIRECTORY_LIMIT = 500;
router.get('/directory', async (_req, res) => {
  const stores = await Store.find({ isActive: true }).select('slug name address kind heroImageUrl demo modules updatedAt')
    .sort({ name: 1 }).limit(DIRECTORY_LIMIT).lean();
  const ids = stores.map((s) => s._id);
  const withGuides = stores.filter((s) => s.modules?.guides).map((s) => s._id);
  const [products, guides] = await Promise.all([
    Product.find({ storeId: mongoose.trusted({ $in: ids }), pagePublished: true }).select('storeId slug updatedAt').lean(),
    Guide.find({ storeId: mongoose.trusted({ $in: withGuides }), published: true }).select('storeId categoryId updatedAt').lean(),
  ]);
  const categories = await Category.find({ _id: mongoose.trusted({ $in: guides.map((g) => g.categoryId) }) }).select('slug').lean();
  const categorySlug = new Map(categories.map((c) => [String(c._id), c.slug]));
  const iso = (d: Date | undefined) => (d ? d.toISOString() : null);

  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    stores: stores.map((s) => ({
      slug: s.slug, name: s.name, address: s.address ?? null, kind: s.kind ?? null, demo: !!s.demo,
      heroImageUrl: s.heroImageUrl ?? null, updatedAt: iso(s.updatedAt),
      products: products.filter((p) => String(p.storeId) === String(s._id)).map((p) => ({ slug: p.slug, updatedAt: iso(p.updatedAt) })),
      guides: guides.filter((g) => String(g.storeId) === String(s._id) && categorySlug.has(String(g.categoryId)))
        .map((g) => ({ slug: categorySlug.get(String(g.categoryId))!, updatedAt: iso(g.updatedAt) })),
    })),
  });
});

// GET /api/v1/public/stores/:slug
router.get('/stores/:slug', async (req, res) => {
  const found = await findActiveStore(req.params.slug);
  if (!found) return notFound(res);
  const { store } = found;

  const [cats, prods, guides] = await Promise.all([
    Category.find({ storeId: store._id }).select('name slug sortOrder').sort({ sortOrder: 1, name: 1 }).lean(),
    Product.find({ storeId: store._id }).select(PRODUCT_CARD_FIELDS).sort({ sortOrder: 1, name: 1 }).lean(),
    found.guidesOn ? publishedGuides(store._id) : [],
  ]);

  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    store: toPublic(store), categories: cats.map(toPublic), products: prods.map(toPublic),
    guides: guides.map((g) => ({ categoryId: String(g.categoryId), meatType: g.meatType })),
  });
});

// GET /api/v1/public/stores/:slug/guides/:categorySlug — guida pubblicata della categoria, con i prodotti
// e gli allergeni calcolati. Modulo spento, categoria altrui o guida in bozza => stesso 404.
router.get('/stores/:slug/guides/:categorySlug', async (req, res) => {
  const found = await findActiveStore(req.params.slug);
  const cSlug = productSlug.safeParse(req.params.categorySlug);
  if (!found?.guidesOn || !cSlug.success) return notFound(res);
  const { store } = found;

  const category = await Category.findOne({ storeId: store._id, slug: cSlug.data }).select('name slug').lean();
  if (!category) return notFound(res);
  const guide = await Guide.findOne({ storeId: store._id, categoryId: category._id, published: true })
    .select('meatType intro storage cookingName cookingText recommendedProductIds imageUrl').lean();
  if (!guide) return notFound(res);

  const products = await Product.find({ storeId: store._id, categoryId: category._id, isAvailable: true })
    .select(`${PRODUCT_CARD_FIELDS} allergensVerified`).sort({ sortOrder: 1, name: 1 }).lean();
  const inCategory = new Set(products.map((p) => String(p._id)));
  const { recommendedProductIds, ...g } = guide;

  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    store: toPublic(store),
    category: toPublic(category),
    guide: {
      meatType: g.meatType, intro: g.intro, storage: g.storage, cookingName: g.cookingName,
      cookingText: g.cookingText, imageUrl: g.imageUrl ?? null,
    },
    // allergensVerified resta interno: serve solo a calcolare il riepilogo.
    products: products.map(({ allergensVerified: _v, ...p }) => toPublic(p)),
    recommendedProductIds: recommendedProductIds.map(String).filter((id) => inCategory.has(id)),
    allergens: allergenSummary(products),
  });
});

// GET /api/v1/public/stores/:slug/products/:productSlug — solo pagine pubblicate dal proprietario.
// Negozio/prodotto inesistente, altrui o non pubblicato => stesso 404.
router.get('/stores/:slug/products/:productSlug', async (req, res) => {
  const store = (await findActiveStore(req.params.slug))?.store;
  const pSlug = productSlug.safeParse(req.params.productSlug);
  if (!store || !pSlug.success) return notFound(res);

  const product = await Product.findOne({ storeId: store._id, slug: pSlug.data, pagePublished: true })
    .select(`${PRODUCT_CARD_FIELDS} ingredients cookingTips`).lean();
  if (!product) return notFound(res);

  const category = product.categoryId
    ? await Category.findOne({ _id: product.categoryId, storeId: store._id }).select('name slug').lean()
    : null;

  res.set('Cache-Control', 'public, max-age=60');
  res.json({ store: toPublic(store), product: toPublic(product), category: category ? toPublic(category) : null });
});

// GET /api/v1/public/stores/:slug/ordering — giorni e fasce di ritiro, prodotti ordinabili e loro
// disponibilità (solo "disponibile / ultimi pezzi / esaurito", mai le quantità). Ordini chiusi => 404.
router.get('/stores/:slug/ordering', async (req, res) => {
  const store = await findOrderingStore(req.params.slug);
  if (!store) return notFound(res);
  const o = orderingOf(store);
  const now = new Date();
  const dates = orderDays(o, now);
  const [products, plans] = await Promise.all([
    orderableProducts(store._id),
    StockPlan.find({ storeId: store._id, date: mongoose.trusted({ $in: dates }) }).select('productId date alloc reserved unit').lean(),
  ]);
  const plan = new Map(plans.map((p) => [`${p.productId}|${p.date}`, p]));
  res.set('Cache-Control', 'no-store');
  res.json({
    slotMinutes: o.slotMinutes,
    privacyNotice: o.privacyNotice ?? defaultPrivacyNotice(store),
    products: products.map((p) => ({
      id: String(p._id), name: p.name, unit: p.unit, priceCents: p.priceCents ?? null,
      imageUrl: p.imageUrl ?? null, imageAlt: p.imageAlt ?? null, categoryId: p.categoryId ? String(p.categoryId) : null,
    })),
    days: dates.map((date) => ({
      date,
      // Giorno di chiusura straordinaria: nessuna fascia, il cliente non può sceglierlo.
      closed: isClosedOn(store.closures as Closure[], date),
      slots: isClosedOn(store.closures as Closure[], date) ? [] : slotsFor(store.openingHours as DayHours[], date, o, now),
      availability: Object.fromEntries(products.map((p) => {
        const q = plan.get(`${p._id}|${date}`);
        const valid = q && isUnit(p.unit) && isUnit(q.unit) && sameBaseUnit(q.unit, p.unit);
        return [String(p._id), availabilityOf(valid ? q : null)];
      })),
    })),
  });
});

const onlineOrderInput = z.object({
  customer: z.object({
    firstName: personName('Nome'),
    lastName: personName('Cognome'),
    phone: customerPhone,
    note: z.string().trim().max(300).transform((s) => s || null).nullable().optional(),
  }).strict(),
  // Facoltativo: il cliente chiede un account; il negozio lo ricontatta a questa email.
  accountRequest: z.object({ email }).strict().optional(),
  pickupDate: planDate,
  pickupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Orario non valido'),
  lines: z.array(z.object({
    productId: objectId,
    quantity: z.number().int().min(1, 'Quantità maggiore di zero').max(50_000),
  }).strict()).min(1, 'Il carrello è vuoto').max(20)
    .refine((ls) => new Set(ls.map((l) => l.productId)).size === ls.length, 'Lo stesso prodotto compare due volte'),
  privacyAccepted: z.literal(true, { error: 'Serve il consenso al trattamento dei dati' }),
  // Campo esca: invisibile alle persone, i bot lo riempiono.
  website: z.string().max(0).optional(),
}).strict();

// POST /api/v1/public/stores/:slug/orders — ordine del cliente, ritiro in negozio, pagamento al banco.
// Prenota solo sulla quota online, senza eccezioni. L'Origin è già controllato da originCheck.
router.post('/stores/:slug/orders', orderLimiter, async (req, res) => {
  const store = await findOrderingStore(req.params.slug);
  if (!store) return notFound(res);
  const data = onlineOrderInput.parse(req.body);
  const o = orderingOf(store);
  const now = new Date();
  if (!orderDays(o, now).includes(data.pickupDate)) return res.status(400).json({ error: 'Giorno di ritiro non disponibile' });
  if (isClosedOn(store.closures as Closure[], data.pickupDate)) return res.status(400).json({ error: 'Il negozio è chiuso quel giorno' });
  if (!slotsFor(store.openingHours as DayHours[], data.pickupDate, o, now).includes(data.pickupTime)) {
    return res.status(400).json({ error: "Fascia di ritiro non più disponibile: scegline un'altra" });
  }
  // Solo prodotti visibili e ordinabili della vetrina di questo negozio.
  const orderable = new Set((await orderableProducts(store._id)).map((p) => String(p._id)));
  if (data.lines.some((l) => !orderable.has(l.productId))) {
    return res.status(400).json({ error: 'Un prodotto non è più ordinabile: ricarica la pagina' });
  }

  try {
    const order = await createOrder({
      storeId: String(store._id),
      channel: 'online',
      status: orderingOf(store).autoConfirm ? 'confirmed' : 'received',
      customer: { ...data.customer, note: data.customer.note ?? null, email: data.accountRequest?.email ?? null },
      pickupDate: data.pickupDate,
      pickupTime: data.pickupTime,
      lines: data.lines,
      allowOverQuota: false,
      userId: null,
    });
    // Al cliente solo il riepilogo: niente id interni, quote o cronologia.
    res.status(201).json({
      order: {
        code: order.code, status: order.status, pickupDate: order.pickupDate, pickupTime: order.pickupTime,
        lines: order.lines.map((l) => ({ name: l.name, unit: l.unit, quantity: l.quantity, estimateCents: l.estimateCents ?? null })),
        estimatedTotalCents: order.estimatedTotalCents ?? null, hasUnpricedLines: order.hasUnpricedLines,
      },
    });
  } catch (err) {
    // Quali prodotti non bastano, ma non quanto ne resta.
    if (err instanceof ShortageError) {
      return res.status(409).json({
        error: 'Alcuni prodotti non sono disponibili in questa quantità per il giorno scelto',
        unavailable: err.shortages.map((x) => ({ productId: x.productId, name: x.name })),
      });
    }
    throw err;
  }
});

// ---------- Statistiche di visita ----------
// Nessun cookie e nessun dato personale: si contano pagine aperte per giorno. Un visitatore (IP) conta una volta
// al giorno per negozio; l'elenco degli IP sta solo in memoria e si azzera ogni giorno. I bot non contano.
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|headless|lighthouse/i;
const seenToday = { date: '', keys: new Set<string>() };
/** Vero la prima volta che la chiave compare oggi (per IP e negozio: visitatori, QR, clic). */
function firstToday(key: string) {
  const today = romeToday();
  if (seenToday.date !== today) { seenToday.date = today; seenToday.keys.clear(); }
  const first = !seenToday.keys.has(key) && seenToday.keys.size < 200_000;
  if (first) seenToday.keys.add(key);
  return first;
}
// source "qr": la pagina è stata aperta dal codice QR della locandina (link con ?da=qr).
const visitInput = z.object({
  page: z.enum(['store', 'product', 'guide', 'order']), productSlug: productSlug.optional(), source: z.literal('qr').optional(),
}).strict();
const clickInput = z.object({ action: z.enum(CLICK_ACTIONS) }).strict();

router.post('/stores/:slug/visit', async (req, res) => {
  const ua = req.get('user-agent') ?? '';
  const parsed = visitInput.safeParse(req.body);
  if (!parsed.success || !ua || BOT_UA.test(ua)) return res.status(204).end();
  const found = await findActiveStore(req.params.slug);
  if (!found) return res.status(204).end();
  const storeId = found.store._id;
  const today = romeToday();
  const firstVisit = firstToday(`${req.ip}|${String(storeId)}`);

  const inc: Record<string, number> = { views: 1, ...(firstVisit ? { visits: 1 } : {}) };
  if (parsed.data.source === 'qr' && firstToday(`qr|${req.ip}|${String(storeId)}`)) inc.qrVisits = 1;
  if (parsed.data.page === 'guide') inc.guideViews = 1;
  if (parsed.data.page === 'product' && parsed.data.productSlug) {
    const product = await Product.findOne({ storeId, slug: parsed.data.productSlug }).select('_id').lean();
    if (product) inc[`productViews.${String(product._id)}`] = 1;
  }
  await PageView.updateOne({ storeId, date: today }, { $inc: inc }, { upsert: true });
  res.status(204).end();
});

// POST /stores/:slug/click { action } — una persona ha toccato Chiama, Come arrivare, Ordina, Condividi o Recensione.
// Ogni persona (IP) conta una volta al giorno per azione: il numero dice quanti clienti, non quanti tocchi.
router.post('/stores/:slug/click', async (req, res) => {
  const ua = req.get('user-agent') ?? '';
  const parsed = clickInput.safeParse(req.body);
  if (!parsed.success || !ua || BOT_UA.test(ua)) return res.status(204).end();
  const found = await findActiveStore(req.params.slug);
  if (!found) return res.status(204).end();
  const storeId = found.store._id;
  const { action } = parsed.data;
  if (firstToday(`click|${action}|${req.ip}|${String(storeId)}`)) {
    await PageView.updateOne({ storeId, date: romeToday() }, { $inc: { [`clicks.${action}`]: 1 } }, { upsert: true });
  }
  res.status(204).end();
});

export default router;
