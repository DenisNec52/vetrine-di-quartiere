import { z } from 'zod';

// Disponibilità giornaliera per canale. Tutte le quantità sono interi in unità base:
// grammi per i prodotti a peso (kg, etto), pezzi per pz e conf.

export const CHANNELS = ['shop', 'phone', 'online'] as const;
export type Channel = (typeof CHANNELS)[number];
export type Alloc = Record<Channel, number>;
export type Unit = 'kg' | 'etto' | 'pz' | 'conf';

export const UNITS = ['kg', 'etto', 'pz', 'conf'] as const;
export type BaseUnit = 'g' | 'pz';
export const baseUnitOf = (unit: Unit): BaseUnit => (unit === 'kg' || unit === 'etto' ? 'g' : 'pz');
/** La quota scritta in grammi non vale per un prodotto passato a pezzi (e viceversa): va riscritta. */
export const sameBaseUnit = (a: Unit, b: Unit) => baseUnitOf(a) === baseUnitOf(b);
export const isUnit = (u: unknown): u is Unit => typeof u === 'string' && (UNITS as readonly string[]).includes(u);

/** Data di calendario reale nel formato YYYY-MM-DD (niente 2026-02-30), anni 2020-2100. */
export const planDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data nel formato AAAA-MM-GG').refine((s) => {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 2020 && y <= 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}, 'Data non valida');

const qty = z.number().int('Quantità intera (grammi o pezzi)').min(0).max(10_000_000);
const pct = z.number().int('Percentuale intera').min(0).max(100);

export const stockInput = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('qty'),
    total: qty,
    alloc: z.object({ shop: qty, phone: qty, online: qty }).strict(),
  }).strict().refine((d) => d.alloc.shop + d.alloc.phone + d.alloc.online === d.total, {
    message: 'Negozio + telefono + online deve essere uguale al totale', path: ['alloc'],
  }),
  z.object({
    mode: z.literal('percent'),
    total: qty,
    percent: z.object({ shop: pct, phone: pct, online: pct }).strict(),
  }).strict().refine((d) => d.percent.shop + d.percent.phone + d.percent.online === 100, {
    message: 'Le percentuali devono sommare 100', path: ['percent'],
  }),
]);
export type StockInput = z.infer<typeof stockInput>;

/**
 * Quantità per canale. In percentuale telefono e online si arrotondano per difetto e il resto va al
 * negozio: le quote prenotabili non superano mai la percentuale scelta e la somma resta uguale al totale.
 */
export function allocationOf(input: StockInput): Alloc {
  if (input.mode === 'qty') return { ...input.alloc };
  const phone = Math.floor((input.total * input.percent.phone) / 100);
  const online = Math.floor((input.total * input.percent.online) / 100);
  return { shop: input.total - phone - online, phone, online };
}

/** Percentuale usata di una quota, con una cifra decimale; null se la quota è zero. */
export const usedPercent = (reserved: number, alloc: number) =>
  (alloc > 0 ? Math.round((reserved / alloc) * 1000) / 10 : null);
