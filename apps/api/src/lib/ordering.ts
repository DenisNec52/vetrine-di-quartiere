import { z } from 'zod';
import type { DayHours } from '../db/models.js';
import { addDays, romeToday } from './orders.js';

// Ordini online dalla vetrina: impostazioni del negozio, fasce di ritiro e disponibilità mostrata ai clienti.

export const ORDERING_DEFAULTS = {
  onlineEnabled: false, autoConfirm: false, slotMinutes: 30, cutoffMinutes: 120, daysAhead: 2, privacyNotice: null,
} as const;
export type Ordering = {
  onlineEnabled: boolean; autoConfirm: boolean; slotMinutes: number; cutoffMinutes: number; daysAhead: number;
  privacyNotice: string | null;
};

/** I negozi creati prima della fase 3 non hanno il campo: valgono i default (online spento). */
export function orderingOf(store: { ordering?: Partial<Ordering> | null }): Ordering {
  const o = store.ordering ?? {};
  return {
    onlineEnabled: o.onlineEnabled ?? ORDERING_DEFAULTS.onlineEnabled,
    autoConfirm: o.autoConfirm ?? ORDERING_DEFAULTS.autoConfirm,
    slotMinutes: o.slotMinutes ?? ORDERING_DEFAULTS.slotMinutes,
    cutoffMinutes: o.cutoffMinutes ?? ORDERING_DEFAULTS.cutoffMinutes,
    daysAhead: o.daysAhead ?? ORDERING_DEFAULTS.daysAhead,
    privacyNotice: o.privacyNotice ?? null,
  };
}

/** Ordini online aperti: modulo attivato dall'admin E vendita online accesa dall'owner. */
export const onlineOrdersOpen = (store: { modules?: { orders?: boolean | null } | null; ordering?: Partial<Ordering> | null }) =>
  !!store.modules?.orders && orderingOf(store).onlineEnabled;

export const orderingInput = z.object({
  onlineEnabled: z.boolean().optional(),
  autoConfirm: z.boolean().optional(),
  slotMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]).optional(),
  cutoffMinutes: z.number().int().min(0).max(1440).optional(),
  daysAhead: z.number().int().min(0).max(14).optional(),
  privacyNotice: z.string().trim().max(3000).transform((s) => s || null).nullable().optional(),
}).strict();

/** Minuti trascorsi dalla mezzanotte, ora italiana. */
export function romeMinutes(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const weekday = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domenica, come openingHours
};

/**
 * Fasce di ritiro di un giorno: inizi ogni `slotMinutes` dentro gli orari di apertura, purché la fascia
 * finisca entro la chiusura. Oggi si escludono quelle che iniziano prima di adesso + cutoff.
 */
export function slotsFor(hours: DayHours[], date: string, o: Ordering, now = new Date()): string[] {
  const today = romeToday(now);
  if (date < today) return [];
  const earliest = date === today ? romeMinutes(now) + o.cutoffMinutes : 0;
  const day = hours.find((h) => h.day === weekday(date));
  const out: string[] = [];
  for (const s of day?.slots ?? []) {
    if (!s.open || !s.close) continue;
    for (let t = toMin(s.open); t + o.slotMinutes <= toMin(s.close); t += o.slotMinutes) {
      if (t >= earliest) out.push(toHHMM(t));
    }
  }
  return [...new Set(out)].sort();
}

/** Giorni ordinabili: da oggi a oggi + daysAhead (ora italiana). */
export function orderDays(o: Ordering, now = new Date()): string[] {
  const today = romeToday(now);
  return Array.from({ length: o.daysAhead + 1 }, (_, i) => addDays(today, i));
}

export type Availability = 'available' | 'low' | 'soldout' | 'unavailable';
/**
 * Cosa vede il cliente, mai le quantità: senza quota online => non ordinabile; residuo finito => esaurito;
 * residuo entro il 20% della quota => ultimi pezzi.
 */
export function availabilityOf(plan: { alloc: { online: number }; reserved?: { online?: number } | null } | null | undefined): Availability {
  if (!plan || plan.alloc.online <= 0) return 'unavailable';
  const remaining = plan.alloc.online - (plan.reserved?.online ?? 0);
  if (remaining <= 0) return 'soldout';
  return remaining * 5 <= plan.alloc.online ? 'low' : 'available';
}

/** Informativa base, finché il negozio non inserisce la propria. */
export const defaultPrivacyNotice = (store: { name: string; address?: string | null }) =>
  `I dati che inserisci (nome, cognome, telefono, eventuale nota ed email se chiedi un account) sono usati da ${store.name}${store.address ? `, ${store.address},` : ''} `
  + 'solo per preparare il tuo ordine, contattarti per il ritiro e, se lo chiedi, crearti un account. Non vengono ceduti a terzi e vengono cancellati '
  + '90 giorni dopo la data di ritiro. Per chiedere la cancellazione anticipata contatta il negozio.';
