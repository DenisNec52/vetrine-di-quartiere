import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import mongoose from 'mongoose';
import { Category, Product, Store, type DayHours } from './db/models.js';
import { DEFAULT_THEME, FONT_PAIR_IDS } from './lib/catalog.js';
import { STORE_KINDS } from './lib/storeExtras.js';
import { accentColor, allergens, productSlug, slug } from './lib/validators.js';

/** Cartella dei dati: <repo>/seed (stessa profondità da src/ e da dist/). Sovrascrivibile con SEED_DIR. */
export const DEFAULT_SEED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../seed');

// ---------- Formato dei file JSON (stesse regole delle API: un errore di battitura non entra nel DB) ----------
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const slot = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, 'Fascia oraria nel formato HH:MM-HH:MM')
  .refine((s) => s.slice(0, 5) < s.slice(6), 'L\'apertura deve precedere la chiusura');
const text = (max: number) => z.string().trim().max(max).nullable().default(null);
// Le immagini vere si caricano dal pannello: qui sono ammessi solo URL già presenti su Cloudinary
// oppure le foto del negozio dimostrativo, che stanno nel sito (apps/web/public/demo).
const seedImage = z.string().regex(/^(https:\/\/res\.cloudinary\.com\/|\/demo\/[a-z0-9-]+\.webp$)/, 'Solo URL https://res.cloudinary.com/... o /demo/nome.webp').nullable().default(null);

const storeFileSchema = z.object({
  _readme: z.string().optional(),
  store: z.object({
    slug,
    name: z.string().trim().min(1).max(120),
    description: text(1000),
    address: text(200),
    phone: z.string().trim().max(30).regex(/^[+0-9 ()./-]*$/, 'Telefono non valido').nullable().default(null),
    latitude: z.number().min(-90).max(90).nullable().default(null),
    longitude: z.number().min(-180).max(180).nullable().default(null),
    openingHours: z.partialRecord(z.enum(DAYS), z.array(slot).max(3)).default({}),
    heroImageUrl: seedImage,
    theme: z.object({
      fontPair: z.enum(FONT_PAIR_IDS),
      accentColor,
      tagline: text(140),
      about: text(2000),
      sections: z.object({ products: z.boolean(), hours: z.boolean(), map: z.boolean(), contacts: z.boolean() }).strict(),
    }).strict().optional(),
    isActive: z.boolean().default(true),
    demo: z.boolean().default(false),
    kind: z.enum(Object.keys(STORE_KINDS) as [string, ...string[]]).nullable().default(null),
  }).strict(),
  // Il seed gestisce solo i dati del negozio: gli account si creano con `npm run create-admin` e dal pannello.
  owner: z.never({ error: 'il seed non crea più account: togli "owner" (gli account si creano dal pannello admin)' }).optional(),
  categories: z.array(z.object({ slug: productSlug, name: z.string().trim().min(1).max(80), sortOrder: z.number().int().min(0).default(0) }).strict()),
  products: z.array(z.object({
    slug: productSlug,
    name: z.string().trim().min(1).max(120),
    category: productSlug.nullable().default(null),
    description: text(1000),
    ingredients: text(2000),
    cookingTips: text(2000),
    allergens: allergens.default([]),
    priceEuro: z.number().min(0).max(100_000).nullable().default(null),
    unit: z.enum(['kg', 'etto', 'pz', 'conf']).nullable().default(null),
    pagePublished: z.boolean().default(false),
    isAvailable: z.boolean().default(true),
    sortOrder: z.number().int().min(0).default(0),
    imageUrl: seedImage,
    imageAlt: text(200),
  }).strict()),
}).strict().superRefine((f, ctx) => {
  const cats = new Set(f.categories.map((c) => c.slug));
  const dup = (list: { slug: string }[]) => list.map((x) => x.slug).filter((s, i, a) => a.indexOf(s) !== i);
  for (const s of dup(f.categories)) ctx.addIssue({ code: 'custom', path: ['categories'], message: `slug categoria duplicato: ${s}` });
  for (const s of dup(f.products)) ctx.addIssue({ code: 'custom', path: ['products'], message: `slug prodotto duplicato: ${s}` });
  f.products.forEach((p, i) => {
    if (p.category && !cats.has(p.category)) ctx.addIssue({ code: 'custom', path: ['products', i, 'category'], message: `categoria inesistente: ${p.category}` });
  });
});
export type StoreSeedFile = z.infer<typeof storeFileSchema>;

export async function loadSeedFiles(dir = DEFAULT_SEED_DIR): Promise<StoreSeedFile[]> {
  const names = (await fs.readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  if (!names.length) throw new Error(`Nessun file .json in ${dir}`);
  return Promise.all(names.map(async (name) => {
    const raw: unknown = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
    const parsed = storeFileSchema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
      throw new Error(`${name} non valido:\n${issues}`);
    }
    return parsed.data;
  }));
}

const toOpeningHours = (h: StoreSeedFile['store']['openingHours']): DayHours[] =>
  DAYS.map((day, i) => ({ day: i, slots: (h[day] ?? []).map((s) => ({ open: s.slice(0, 5), close: s.slice(6) })) }));

// ---------- Negozi ritirati ----------
/** Vetrine di prova tolte dal pubblico (22/12/2026). I dati restano nel database: si nascondono soltanto. */
export const RETIRED_STORES = ['macelleria-esempio', 'negozio-test'];

/** Nasconde le vetrine ritirate. Gira a ogni deploy: per riattivarne una va tolta dall'elenco. */
export async function hideRetiredStores(slugs = RETIRED_STORES): Promise<number> {
  const r = await Store.updateMany({ slug: mongoose.trusted({ $in: slugs }), isActive: true }, { $set: { isActive: false } });
  return r.modifiedCount;
}

// ---------- Upsert ----------
export type SeedOptions = { reset?: boolean; onlyMissing?: boolean };
type Count = { inserted: number; updated: number };
export type SeedSummary = {
  stores: Count; categories: Count; products: Count;
  removed: { categories: number; products: number };
};

/**
 * Idempotente: ogni negozio/categoria/prodotto è identificato dallo slug (unico per negozio) e
 * aggiornato con upsert, quindi rilanciarlo non crea duplicati.
 * - Solo dati del negozio: non legge, non crea e non modifica utenti (né variabili di credenziali).
 * - Le immagini caricate dal pannello NON vengono sovrascritte se nel file il campo è null.
 * - Con reset: true vengono prima cancellati categorie e prodotti dei SOLI negozi presenti nei file.
 * - Con onlyMissing: true (seed automatico a ogni deploy) crea solo ciò che manca e NON modifica i
 *   record esistenti: le modifiche fatte dai proprietari nel pannello non vengono mai sovrascritte.
 *   In questa modalità "updated" conta i record già presenti, lasciati invariati.
 */
export async function seedStores(files: StoreSeedFile[], opts: SeedOptions = {}): Promise<SeedSummary> {
  if (opts.reset && opts.onlyMissing) throw new Error('--reset non è ammesso insieme a --only-missing.');
  const write = opts.onlyMissing ? '$setOnInsert' : '$set';
  const sum: SeedSummary = {
    stores: { inserted: 0, updated: 0 }, categories: { inserted: 0, updated: 0 }, products: { inserted: 0, updated: 0 },
    removed: { categories: 0, products: 0 },
  };

  for (const file of files) {
    const s = file.store;
    const fields = {
      name: s.name, description: s.description, address: s.address, phone: s.phone,
      latitude: s.latitude, longitude: s.longitude, openingHours: toOpeningHours(s.openingHours),
      theme: s.theme ?? DEFAULT_THEME, isActive: s.isActive, demo: s.demo,
      ...(s.kind ? { kind: s.kind } : {}),
      ...(s.heroImageUrl ? { heroImageUrl: s.heroImageUrl } : {}),
    };
    const existed = await Store.exists({ slug: s.slug });
    const store = await Store.findOneAndUpdate({ slug: s.slug }, { [write]: fields }, { upsert: true, returnDocument: 'after', runValidators: true });
    sum.stores[existed ? 'updated' : 'inserted']++;

    if (opts.reset) {
      sum.removed.products += (await Product.deleteMany({ storeId: store._id })).deletedCount;
      sum.removed.categories += (await Category.deleteMany({ storeId: store._id })).deletedCount;
    }

    if (file.categories.length) {
      const r = await Category.bulkWrite(file.categories.map((c) => ({
        updateOne: { filter: { storeId: store._id, slug: c.slug }, update: { [write]: { name: c.name, sortOrder: c.sortOrder } }, upsert: true },
      })));
      sum.categories.inserted += r.upsertedCount;
      sum.categories.updated += r.matchedCount;
    }
    const catIds = new Map((await Category.find({ storeId: store._id }).select('slug').lean()).map((c) => [c.slug, c._id]));

    if (file.products.length) {
      const r = await Product.bulkWrite(file.products.map((p) => {
        const set: Record<string, unknown> = {
          name: p.name, categoryId: p.category ? catIds.get(p.category) : null, description: p.description,
          ingredients: p.ingredients, cookingTips: p.cookingTips, allergens: p.allergens,
          priceCents: p.priceEuro === null ? null : Math.round(p.priceEuro * 100), unit: p.unit,
          pagePublished: p.pagePublished, isAvailable: p.isAvailable, sortOrder: p.sortOrder, imageAlt: p.imageAlt,
        };
        if (p.imageUrl) set.imageUrl = p.imageUrl;
        return { updateOne: { filter: { storeId: store._id, slug: p.slug }, update: { [write]: set }, upsert: true } };
      }));
      sum.products.inserted += r.upsertedCount;
      sum.products.updated += r.matchedCount;
    }
  }

  return sum;
}
