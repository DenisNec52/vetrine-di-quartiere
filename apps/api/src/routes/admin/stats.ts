import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Order, PageView, Product, Store } from '../../db/models.js';
import { addDays, romeToday } from '../../lib/orders.js';
import { CLICK_ACTIONS, type ClickAction } from '../../lib/storeExtras.js';

// GET /admin/stores/:storeId/stats?days=30 — visite, prodotti più visti e ordini degli ultimi giorni.
// Il negozio è già autorizzato da storeAccess; ogni query filtra per req.storeId.
const router = Router({ mergeParams: true });
const query = z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }).strict();

router.get('/', async (req, res) => {
  const { days } = query.parse(req.query);
  const today = romeToday();
  const from = addDays(today, -(days - 1));
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const storeId = new mongoose.Types.ObjectId(req.storeId);

  const [store, views, orders] = await Promise.all([
    Store.findById(storeId).select('modules').lean(),
    PageView.find({ storeId, date: mongoose.trusted({ $gte: from, $lte: today }) }).lean(),
    Order.aggregate<{ _id: { date: string; channel: string }; count: number }>([
      { $match: { storeId, pickupDate: { $gte: from, $lte: today }, status: { $ne: 'cancelled' } } },
      { $group: { _id: { date: '$pickupDate', channel: '$channel' }, count: { $sum: 1 } } },
    ]),
  ]);

  const byDate = new Map(views.map((v) => [v.date, v]));
  const productTotals = new Map<string, number>();
  for (const v of views) {
    for (const [id, n] of Object.entries((v.productViews ?? {}) as Record<string, number>)) {
      productTotals.set(id, (productTotals.get(id) ?? 0) + n);
    }
  }
  const top = [...productTotals].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const names = new Map((await Product.find({ storeId, _id: mongoose.trusted({ $in: top.map(([id]) => id) }) })
    .select('name').lean()).map((p) => [String(p._id), p.name]));
  const ordersOn = !!store?.modules?.orders;
  // Clic sui pulsanti della vetrina, sommati sul periodo.
  const clicks = Object.fromEntries(CLICK_ACTIONS.map((a) => [a, 0])) as Record<ClickAction, number>;
  for (const v of views) {
    for (const [a, n] of Object.entries((v.clicks ?? {}) as Record<string, number>)) {
      if (a in clicks) clicks[a as ClickAction] += n;
    }
  }

  res.json({
    from, to: today,
    clicks,
    qrVisits: views.reduce((s, v) => s + (v.qrVisits ?? 0), 0),
    days: dates.map((date) => {
      const v = byDate.get(date);
      const o = orders.filter((x) => x._id.date === date);
      return {
        date, visits: v?.visits ?? 0, views: v?.views ?? 0, guideViews: v?.guideViews ?? 0,
        ...(ordersOn ? {
          onlineOrders: o.find((x) => x._id.channel === 'online')?.count ?? 0,
          phoneOrders: o.find((x) => x._id.channel === 'phone')?.count ?? 0,
        } : {}),
      };
    }),
    // Prodotti eliminati nel frattempo: non compaiono.
    topProducts: top.filter(([id]) => names.has(id)).map(([id, views]) => ({ id, name: names.get(id)!, views })),
    ordersModule: ordersOn,
  });
});

export default router;
