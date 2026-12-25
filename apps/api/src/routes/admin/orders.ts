import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ORDER_CHANNELS, ORDER_STATUSES, Order } from '../../db/models.js';
import { notFound } from '../../lib/http.js';
import { PHONE_DAYS_AHEAD, ShortageError, addDays, changeOrderStatus, createOrder, romeToday, updateOrder } from '../../lib/orders.js';
import { planDate } from '../../lib/stock.js';
import { customerPhone, idParam, objectId, personName } from '../../lib/validators.js';
import { requireOrdersModule } from '../../middleware/modules.js';

// Ordini del negozio: /admin/stores/:storeId/orders. Il negozio è già autorizzato da storeAccess
// (owner: solo il proprio; admin: tutti) e ogni query filtra per req.storeId.
// Gli ordini online arrivano dalla vetrina (routes/public.ts); qui l'owner li gestisce e inserisce quelli telefonici.
const router = Router({ mergeParams: true });
router.use(requireOrdersModule);

const listQuery = z.object({
  date: planDate,
  status: z.enum(ORDER_STATUSES).optional(),
  channel: z.enum(ORDER_CHANNELS).optional(),
}).strict();

const text = (max: number) => z.string().trim().max(max).transform((s) => s || null).nullable().optional();
const phoneOrderInput = z.object({
  customer: z.object({
    firstName: personName('Nome'),
    lastName: personName('Cognome'),
    phone: customerPhone,
    note: text(500),
  }).strict(),
  pickupDate: planDate,
  pickupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Orario nel formato HH:MM').nullable().optional(),
  lines: z.array(z.object({
    productId: objectId,
    quantity: z.number().int('Quantità intera (grammi o pezzi)').min(1, 'Quantità maggiore di zero').max(1_000_000),
  }).strict()).min(1, 'Aggiungi almeno un prodotto').max(30)
    .refine((ls) => new Set(ls.map((l) => l.productId)).size === ls.length, 'Lo stesso prodotto compare due volte'),
  // L'owner può superare la quota telefono, ma solo se lo chiede esplicitamente.
  allowOverQuota: z.boolean().optional(),
}).strict();

const statusInput = z.object({ status: z.enum(ORDER_STATUSES) }).strict();

// GET /orders?date=&status=&channel= — ordini con ritiro in quel giorno, per orario di ritiro.
router.get('/', async (req, res) => {
  const { date, status, channel } = listQuery.parse(req.query);
  const orders = await Order.find({
    storeId: req.storeId, pickupDate: date, ...(status ? { status } : {}), ...(channel ? { channel } : {}),
  }).sort({ pickupTime: 1, createdAt: 1 });
  res.json({ date, orders });
});

/** Stesse regole sul giorno di ritiro per ordini nuovi e modificati: messaggio d'errore, oppure null. */
function pickupDateError(pickupDate: string) {
  const today = romeToday();
  if (pickupDate < today) return 'Il giorno di ritiro è già passato';
  if (pickupDate > addDays(today, PHONE_DAYS_AHEAD)) return `Si possono registrare ordini fino a ${PHONE_DAYS_AHEAD} giorni in anticipo`;
  return null;
}

// Il client mostra quali prodotti mancano e propone di forzare.
const shortageResponse = (err: ShortageError) => ({ error: err.message, shortages: err.shortages, canOverride: true });

// POST /orders — ordine telefonico inserito dall'owner (o dall'admin). Nasce già confermato.
router.post('/', async (req, res) => {
  const data = phoneOrderInput.parse(req.body);
  const dateError = pickupDateError(data.pickupDate);
  if (dateError) return res.status(400).json({ error: dateError });
  try {
    const order = await createOrder({
      storeId: req.storeId!,
      channel: 'phone',
      status: 'confirmed',
      customer: { ...data.customer, note: data.customer.note ?? null, email: null },
      pickupDate: data.pickupDate,
      pickupTime: data.pickupTime ?? null,
      lines: data.lines,
      allowOverQuota: data.allowOverQuota === true,
      userId: req.user!.id,
    });
    res.status(201).json({ order });
  } catch (err) {
    if (err instanceof ShortageError) return res.status(409).json(shortageResponse(err));
    throw err;
  }
});

// PUT /orders/:id — modifica di un ordine aperto (telefonico o online): cliente, giorno, ora e prodotti.
// Le quantità si riprenotano sulla quota del canale dell'ordine; l'owner può superarla con allowOverQuota.
router.put('/:id', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const data = phoneOrderInput.parse(req.body);
  const dateError = pickupDateError(data.pickupDate);
  if (dateError) return res.status(400).json({ error: dateError });
  try {
    const order = await updateOrder(req.storeId!, id, {
      customer: { ...data.customer, note: data.customer.note ?? null },
      pickupDate: data.pickupDate,
      pickupTime: data.pickupTime ?? null,
      lines: data.lines,
      allowOverQuota: data.allowOverQuota === true,
    }, req.user!.id);
    if (!order) return notFound(res);
    res.json({ order });
  } catch (err) {
    if (err instanceof ShortageError) return res.status(409).json(shortageResponse(err));
    throw err;
  }
});

// GET /orders/pending — ordini online da confermare (ritiro da oggi in poi): il pannello lo controlla ogni minuto.
router.get('/pending', async (req, res) => {
  const filter = { storeId: req.storeId!, status: 'received' as const, pickupDate: mongoose.trusted({ $gte: romeToday() }) };
  const [count, next] = await Promise.all([
    Order.countDocuments(filter),
    Order.findOne(filter).sort({ pickupDate: 1, pickupTime: 1 }).select('pickupDate').lean(),
  ]);
  res.json({ count, nextDate: next?.pickupDate ?? null });
});

// GET /orders/to-confirm — gli ordini online da confermare (ritiro da oggi in poi), su tutti i giorni:
// la pagina Ordini li mostra in cima per accettarli subito. Al massimo 100, i più vicini prima.
router.get('/to-confirm', async (req, res) => {
  const orders = await Order.find({ storeId: req.storeId!, status: 'received', pickupDate: mongoose.trusted({ $gte: romeToday() }) })
    .sort({ pickupDate: 1, pickupTime: 1, createdAt: 1 }).limit(100);
  res.json({ orders });
});

router.get('/:id', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const order = await Order.findOne({ _id: id, storeId: req.storeId });
  if (!order) return notFound(res);
  res.json({ order });
});

// PATCH /orders/:id/status { status } — confermato, pronto, ritirato, annullato (restituisce la quota).
router.patch('/:id/status', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const { status } = statusInput.parse(req.body);
  const order = await changeOrderStatus(req.storeId!, id, status, req.user!.id);
  if (!order) return notFound(res);
  res.json({ order });
});

export default router;
