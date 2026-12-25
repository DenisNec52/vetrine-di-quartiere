import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Order, Product, StockPlan, isDuplicateKey } from '../../db/models.js';
import { requireOrdersModule } from '../../middleware/modules.js';
import { notFound } from '../../lib/http.js';
import { CHANNELS, allocationOf, baseUnitOf, isUnit, planDate, stockInput, usedPercent, type Unit } from '../../lib/stock.js';
import { objectId } from '../../lib/validators.js';

// Disponibilità giornaliera per canale: /admin/stores/:storeId/stock. Il negozio è già autorizzato da
// storeAccess (owner: solo il proprio; admin: tutti). Ogni query filtra per req.storeId.
const router = Router({ mergeParams: true });

router.use(requireOrdersModule);

const dateQuery = z.object({ date: planDate }).strict();
const planParams = z.object({ productId: objectId, date: planDate });
const copyInput = z.object({ from: planDate, to: planDate }).strict()
  .refine((d) => d.from !== d.to, { message: 'Scegli due giorni diversi', path: ['to'] });

type PlanLean = {
  _id: unknown; productId: unknown; date: string; unit: Unit; total: number; mode: 'qty' | 'percent';
  percent: { shop: number; phone: number; online: number } | null;
  alloc: { shop: number; phone: number; online: number }; reserved?: { phone: number; online: number };
};
const planView = (p: PlanLean) => ({
  id: String(p._id), productId: String(p.productId), date: p.date, unit: p.unit, baseUnit: baseUnitOf(p.unit),
  total: p.total, mode: p.mode, percent: p.percent ?? null, alloc: p.alloc,
  reserved: { phone: p.reserved?.phone ?? 0, online: p.reserved?.online ?? 0 },
});

const listProducts = (storeId: string) =>
  Product.find({ storeId }).select('name unit isAvailable sortOrder').sort({ sortOrder: 1, name: 1 }).lean();

// GET /stock?date=YYYY-MM-DD — tutti i prodotti del negozio, con la disponibilità del giorno (o null).
router.get('/', async (req, res) => {
  const { date } = dateQuery.parse(req.query);
  const [products, plans] = await Promise.all([
    listProducts(req.storeId!),
    StockPlan.find({ storeId: req.storeId, date }).lean<PlanLean[]>(),
  ]);
  const byProduct = new Map(plans.map((p) => [String(p.productId), p]));
  res.json({
    date,
    items: products.map((p) => {
      const plan = byProduct.get(String(p._id));
      return {
        product: { id: String(p._id), name: p.name, unit: p.unit ?? null, isAvailable: p.isAvailable },
        plan: plan ? planView(plan) : null,
      };
    }),
  });
});

// GET /stock/summary?date= — riepilogo per canale: quota, impegnato, residuo e % usata.
router.get('/summary', async (req, res) => {
  const { date } = dateQuery.parse(req.query);
  const [products, plans, orderCounts] = await Promise.all([
    listProducts(req.storeId!),
    StockPlan.find({ storeId: req.storeId, date }).lean<PlanLean[]>(),
    Order.aggregate<{ _id: { channel: string; status: string }; n: number }>([
      { $match: { storeId: new mongoose.Types.ObjectId(req.storeId!), pickupDate: date } },
      { $group: { _id: { channel: '$channel', status: '$status' }, n: { $sum: 1 } } },
    ]),
  ]);
  // Ordini del giorno per canale: attivi (da preparare o ritirare), ritirati e annullati.
  const orders = { phone: { active: 0, pickedUp: 0, cancelled: 0 }, online: { active: 0, pickedUp: 0, cancelled: 0 } };
  for (const { _id, n } of orderCounts) {
    const c = orders[_id.channel as 'phone' | 'online'];
    if (!c) continue;
    if (_id.status === 'cancelled') c.cancelled += n;
    else if (_id.status === 'picked_up') c.pickedUp += n;
    else c.active += n;
  }
  const names = new Map(products.map((p) => [String(p._id), p.name]));
  // Totali separati per unità base: sommare grammi e pezzi non avrebbe senso.
  const totals: Record<'g' | 'pz', { total: number; alloc: Record<string, number>; reserved: Record<string, number> }> = {
    g: { total: 0, alloc: { shop: 0, phone: 0, online: 0 }, reserved: { phone: 0, online: 0 } },
    pz: { total: 0, alloc: { shop: 0, phone: 0, online: 0 }, reserved: { phone: 0, online: 0 } },
  };
  const rows = plans
    .filter((p) => names.has(String(p.productId))) // prodotti eliminati nel frattempo: esclusi
    .map((raw) => {
      const p = planView(raw);
      const t = totals[p.baseUnit];
      t.total += p.total;
      for (const c of CHANNELS) t.alloc[c] += p.alloc[c];
      t.reserved.phone += p.reserved.phone;
      t.reserved.online += p.reserved.online;
      return {
        productId: p.productId, name: names.get(p.productId)!, unit: p.unit, baseUnit: p.baseUnit, total: p.total,
        channels: {
          shop: { alloc: p.alloc.shop, sharePercent: usedPercent(p.alloc.shop, p.total) },
          phone: { alloc: p.alloc.phone, reserved: p.reserved.phone, remaining: p.alloc.phone - p.reserved.phone, usedPercent: usedPercent(p.reserved.phone, p.alloc.phone) },
          online: { alloc: p.alloc.online, reserved: p.reserved.online, remaining: p.alloc.online - p.reserved.online, usedPercent: usedPercent(p.reserved.online, p.alloc.online) },
        },
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'it'));
  res.json({ date, rows, totals, orders, productsWithoutPlan: products.length - rows.length });
});

// PUT /stock/:productId/:date — crea o aggiorna la disponibilità di un prodotto per un giorno.
router.put('/:productId/:date', async (req, res) => {
  const { productId, date } = planParams.parse(req.params);
  const input = stockInput.parse(req.body);
  const product = await Product.findOne({ _id: productId, storeId: req.storeId }).select('unit').lean();
  if (!product) return notFound(res);
  const unit = product.unit;
  if (!isUnit(unit)) return res.status(400).json({ error: 'Imposta prima l\'unità del prodotto (kg, etto, pz o conf)' });

  const alloc = allocationOf(input);
  const fields = { unit, total: input.total, mode: input.mode, percent: input.mode === 'percent' ? input.percent : null, alloc };
  const key = { storeId: req.storeId, productId, date };

  // Aggiornamento atomico: la condizione "quota >= già prenotato" sta nel filtro, così una prenotazione
  // arrivata nel frattempo non può essere scavalcata (operatori nostri => mongoose.trusted).
  const updated = await StockPlan.findOneAndUpdate(
    { ...key, 'reserved.phone': mongoose.trusted({ $lte: alloc.phone }), 'reserved.online': mongoose.trusted({ $lte: alloc.online }) },
    { $set: fields },
    { returnDocument: 'after', runValidators: true },
  ).lean<PlanLean>();
  if (updated) return res.json({ plan: planView(updated) });

  const existing = await StockPlan.findOne(key).select('reserved').lean();
  if (existing) {
    return res.status(409).json({
      error: 'La quota non può essere inferiore a quanto già prenotato',
      reserved: { phone: existing.reserved?.phone ?? 0, online: existing.reserved?.online ?? 0 },
    });
  }
  try {
    const created = await StockPlan.create({ ...key, ...fields, reserved: { phone: 0, online: 0 } });
    res.status(201).json({ plan: planView(created.toObject() as PlanLean) });
  } catch (err) {
    // Creato in parallelo da un'altra richiesta: si chiede di riprovare invece di sovrascrivere.
    if (isDuplicateKey(err)) return res.status(409).json({ error: 'Disponibilità modificata nel frattempo: ricarica e riprova' });
    throw err;
  }
});

// DELETE /stock/:productId/:date — solo se nulla è già prenotato (gli ordini andrebbero annullati prima).
router.delete('/:productId/:date', async (req, res) => {
  const { productId, date } = planParams.parse(req.params);
  const key = { storeId: req.storeId, productId, date };
  // Atomico: si elimina solo se in quel momento non c'è nessuna prenotazione.
  const r = await StockPlan.deleteOne({ ...key, 'reserved.phone': 0, 'reserved.online': 0 });
  if (r.deletedCount) return res.status(204).end();
  if (!(await StockPlan.exists(key))) return notFound(res);
  res.status(409).json({ error: 'Ci sono già prenotazioni su questo giorno: non si può eliminare' });
});

// POST /stock/copy { from, to } — copia le disponibilità di un giorno su un altro. Non sovrascrive i
// prodotti già pianificati nel giorno di arrivo; le prenotazioni non si copiano.
router.post('/copy', async (req, res) => {
  const { from, to } = copyInput.parse(req.body);
  const [source, products] = await Promise.all([
    StockPlan.find({ storeId: req.storeId, date: from }).lean<PlanLean[]>(),
    listProducts(req.storeId!),
  ]);
  const live = new Set(products.map((p) => String(p._id)));
  const plans = source.filter((p) => live.has(String(p.productId)));
  let copied = 0;
  if (plans.length) {
    const r = await StockPlan.bulkWrite(plans.map((p) => ({
      updateOne: {
        filter: { storeId: req.storeId, productId: String(p.productId), date: to },
        update: { $setOnInsert: { unit: p.unit, total: p.total, mode: p.mode, percent: p.percent ?? null, alloc: p.alloc, reserved: { phone: 0, online: 0 } } },
        upsert: true,
      },
    })));
    copied = r.upsertedCount;
  }
  res.json({ copied, skipped: plans.length - copied });
});

export default router;
