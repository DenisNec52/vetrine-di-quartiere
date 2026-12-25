import { z } from 'zod';
import { ALLERGEN_IDS, FONT_PAIR_IDS, MIN_CONTRAST, THEME_BACKGROUNDS, contrastRatio } from './catalog.js';

// Solo http/https: blocca javascript:, data: ecc. negli href/src del frontend.
export const httpUrl = z.string().trim().max(2048).refine((v) => {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}, 'URL non valido (solo http/https)');

// ID MongoDB (ObjectId esadecimale): qualunque altro formato => 404/400 prima di arrivare al DB.
export const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'ID non valido');
export const idParam = z.object({ id: objectId });
export const storeIdParam = z.object({ storeId: objectId });

// Username: niente "@", così al login si distingue sempre da un'email.
export const username = z.string().trim().toLowerCase().min(3).max(32)
  .regex(/^[a-z0-9._-]+$/, 'Username: solo lettere minuscole, numeri, punto, trattino e underscore');
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

// Dati del cliente negli ordini: nome e cognome separati, telefono sempre obbligatorio.
export const personName = (what: string) => z.string().trim().min(1, `${what} obbligatorio`).max(40)
  .regex(/^[\p{L}][\p{L}\p{M} '’.-]*$/u, `${what}: solo lettere, spazi, apostrofo e trattino`);
export const customerPhone = z.string().trim().max(30).regex(/^\+?[0-9 ()./-]+$/, 'Telefono non valido')
  .refine((s) => s.replace(/\D/g, '').length >= 6, 'Telefono non valido');
// Unica regola per le nuove password: API (admin e proprietari), CLI create-admin e frontend (stesso valore
// in apps/web/src/lib/password.ts). Il login accetta qualunque lunghezza, così gli account già esistenti entrano.
export const PASSWORD_MIN_LENGTH = 8;
export const newPassword = z.string()
  .min(PASSWORD_MIN_LENGTH, `La password deve avere almeno ${PASSWORD_MIN_LENGTH} caratteri`)
  .max(256, 'La password può avere al massimo 256 caratteri');

export const RESERVED_SLUGS = new Set(['admin', 'api', 'login', 'logout', 'assets', 'static', 'favicon.ico', 'robots.txt', 'negozio', 'dashboard', 'area-proprietario']);
export const slug = z.string().trim().toLowerCase().min(2).max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Solo lettere minuscole, numeri e trattini')
  .refine((s) => !RESERVED_SLUGS.has(s), 'Slug riservato');

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const openingHours = z.array(z.object({
  day: z.number().int().min(0).max(6),
  slots: z.array(z.object({ open: time, close: time }).refine((s) => s.open < s.close, 'Orario non valido')).max(3),
})).max(7);

// --- Tema negozio: solo valori da liste chiuse o validati (niente CSS/HTML/font liberi) ---
export const accentColor = z.string().trim().toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, 'Colore nel formato #rrggbb')
  .refine((c) => THEME_BACKGROUNDS.every((bg) => contrastRatio(c, bg) >= MIN_CONTRAST),
    `Contrasto insufficiente (minimo ${MIN_CONTRAST}:1 sullo sfondo)`);

export const themeInput = z.object({
  fontPair: z.enum(FONT_PAIR_IDS).optional(),
  accentColor: accentColor.optional(),
  tagline: z.string().trim().max(140).transform((s) => s || null).nullable().optional(),
  about: z.string().trim().max(2000).transform((s) => s || null).nullable().optional(),
  sections: z.object({
    products: z.boolean(), hours: z.boolean(), map: z.boolean(), contacts: z.boolean(),
  }).partial().strict().optional(),
}).strict(); // chiavi sconosciute nel tema => 400 (il jsonb non deve accumulare campi arbitrari)

export const productSlug = z.string().trim().toLowerCase().min(1).max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Solo lettere minuscole, numeri e trattini');

export const allergens = z.array(z.enum(ALLERGEN_IDS)).max(ALLERGEN_IDS.length)
  .transform((a) => [...new Set(a)]);
