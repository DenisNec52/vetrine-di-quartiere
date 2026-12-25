import { z } from 'zod';
import { planDate } from './stock.js';

// Piccole funzioni del negozio gestite dall'owner: chiusure straordinarie, offerta in vetrina,
// link alle recensioni Google. Più i tipi di negozio con le categorie già pronte alla creazione.

export interface Closure { from: string; to: string; note: string | null }

/** Vero se la data (YYYY-MM-DD) cade in una chiusura (estremi compresi). */
export const isClosedOn = (closures: Closure[] | null | undefined, date: string) =>
  (closures ?? []).some((c) => c.from <= date && date <= c.to);

/** Chiusure ancora da venire o in corso (le passate non servono alla vetrina). */
export const upcomingClosures = (closures: Closure[] | null | undefined, today: string) =>
  (closures ?? []).filter((c) => c.to >= today).sort((a, b) => a.from.localeCompare(b.from));

const note = z.string().trim().max(120).transform((s) => s || null).nullable().optional();
export const closuresInput = z.array(z.object({ from: planDate, to: planDate, note }).strict()
  .refine((c) => c.from <= c.to, 'La data di fine deve essere uguale o successiva all\'inizio')
  .transform((c) => ({ ...c, note: c.note ?? null })))
  .max(30, 'Al massimo 30 chiusure');

export const offerInput = z.object({
  title: z.string().trim().min(1, 'Scrivi un titolo').max(80),
  text: z.string().trim().max(300).transform((s) => s || null).nullable().optional(),
  priceText: z.string().trim().max(40).transform((s) => s || null).nullable().optional(),
  validUntil: planDate.nullable().optional(),
}).strict().transform((o) => ({ ...o, text: o.text ?? null, priceText: o.priceText ?? null, validUntil: o.validUntil ?? null }))
  .nullable();

/** L'offerta si vede solo fino al giorno indicato (compreso). */
export const activeOffer = <T extends { validUntil?: string | null }>(offer: T | null | undefined, today: string) =>
  offer && (!offer.validUntil || offer.validUntil >= today) ? offer : null;

// Solo link di Google (scheda o recensioni): niente indirizzi arbitrari in vetrina.
// Elenco chiuso di host: niente "google.[qualsiasi cosa]" (google.com.evil.example passerebbe).
const REVIEW_HOSTS = /^(www\.|maps\.|search\.)?(google\.com|google\.it|g\.page|maps\.app\.goo\.gl|goo\.gl)$/;
export const reviewUrlInput = z.string().trim().max(500)
  .refine((u) => {
    try { const url = new URL(u); return url.protocol === 'https:' && REVIEW_HOSTS.test(url.hostname); } catch { return false; }
  }, 'Incolla il link della scheda o delle recensioni Google (https://...)')
  .nullable();

export const STORE_KINDS = {
  macelleria: ['Bovino', 'Suino', 'Pollame', 'Agnello', 'Vitello', 'Preparati', 'Salumi e formaggi'],
  panetteria: ['Pane', 'Focacce e pizze', 'Dolci', 'Biscotti', 'Grissini e cracker'],
  frutta: ['Frutta', 'Verdura', 'Frutta secca', 'Erbe aromatiche'],
  gastronomia: ['Primi piatti', 'Secondi piatti', 'Contorni', 'Salumi', 'Formaggi', 'Dolci'],
  altro: [],
} as const;
export type StoreKind = keyof typeof STORE_KINDS;

/** Pulsanti della vetrina di cui si contano i clic (statistiche anonime). */
export const CLICK_ACTIONS = ['call', 'directions', 'order', 'share', 'review'] as const;
export type ClickAction = (typeof CLICK_ACTIONS)[number];
