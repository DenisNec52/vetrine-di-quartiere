import mongoose, { Schema, Types, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ALLERGEN_IDS, DEFAULT_THEME, FONT_PAIR_IDS } from '../lib/catalog.js';
import { MEAT_TYPES } from '../lib/guides.js';
import { STORE_KINDS } from '../lib/storeExtras.js';

export type TimeSlot = { open: string; close: string }; // "HH:MM"
export type DayHours = { day: number; slots: TimeSlot[] }; // 0=domenica..6=sabato, slots vuoti = chiuso

// JSON uniforme verso il client: `id` stringa, niente _id/__v, mai l'hash della password.
const toJSON = {
  virtuals: true,
  versionKey: false,
  transform: (_doc: unknown, ret: Record<string, unknown>) => {
    delete ret._id;
    delete ret.passwordHash;
    return ret;
  },
};
const baseOptions = { timestamps: true, toJSON, id: true } as const;

// ---------- Negozi ----------
const slotSchema = new Schema<TimeSlot>({ open: String, close: String }, { _id: false });
const dayHoursSchema = new Schema<DayHours>({ day: Number, slots: { type: [slotSchema], default: [] } }, { _id: false });
const themeSchema = new Schema({
  fontPair: { type: String, enum: FONT_PAIR_IDS, required: true },
  accentColor: { type: String, required: true },
  tagline: { type: String, default: null },
  about: { type: String, default: null },
  sections: {
    products: { type: Boolean, default: true },
    hours: { type: Boolean, default: true },
    map: { type: Boolean, default: true },
    contacts: { type: Boolean, default: true },
  },
}, { _id: false });

const closureSchema = new Schema({ from: String, to: String, note: { type: String, default: null } }, { _id: false });
const offerSchema = new Schema({
  title: { type: String, required: true },
  text: { type: String, default: null },
  priceText: { type: String, default: null },
  validUntil: { type: String, default: null }, // YYYY-MM-DD compreso; null = finché l'owner non la toglie
}, { _id: false });
const storeSchema = new Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String, default: null },
  address: { type: String, default: null },
  phone: { type: String, default: null },
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  openingHours: { type: [dayHoursSchema], default: [] },
  heroImageUrl: { type: String, default: null },
  heroImagePublicId: { type: String, default: null },
  theme: { type: themeSchema, default: () => structuredClone(DEFAULT_THEME) },
  isActive: { type: Boolean, default: true },
  // Negozio inventato, per mostrare il servizio: avviso in vetrina e niente motori di ricerca.
  demo: { type: Boolean, default: false },
  // Chiusure straordinarie e ferie (gli ordini online in quei giorni non si possono fare).
  closures: { type: [closureSchema], default: [] },
  // Offerta / piatto della settimana in cima alla vetrina.
  offer: { type: offerSchema, default: null },
  // Link alla scheda Google per le recensioni (solo domini Google, controllato in lib/storeExtras.ts).
  reviewUrl: { type: String, default: null },
  // Tipo di negozio (macelleria, panetteria...): dice a Google che attività è. null nei negozi creati prima.
  kind: { type: String, enum: [...Object.keys(STORE_KINDS), null], default: null },
  // Moduli attivabili solo dall'admin. Assente nei negozi creati prima = disattivato.
  modules: {
    orders: { type: Boolean, default: false }, // disponibilità per canale e ordini
    guides: { type: Boolean, default: false }, // guide alle carni per categoria
  },
  // Ordini online dalla vetrina: li gestisce l'owner (serve anche modules.orders, che decide l'admin).
  ordering: {
    onlineEnabled: { type: Boolean, default: false },
    autoConfirm: { type: Boolean, default: false }, // false = l'owner conferma a mano ogni ordine online
    slotMinutes: { type: Number, enum: [15, 30, 60], default: 30 },
    cutoffMinutes: { type: Number, min: 0, max: 1440, default: 120 }, // ordini chiusi N minuti prima del ritiro
    daysAhead: { type: Number, min: 0, max: 14, default: 2 }, // da oggi fino a N giorni dopo
    privacyNotice: { type: String, default: null }, // informativa del negozio; null = testo base
  },
}, baseOptions);

// ---------- Utenti ----------
const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  // Facoltativo: chi ce l'ha può accedere anche con lo username al posto dell'email.
  username: { type: String, lowercase: true, trim: true, default: undefined },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'shop_owner'], required: true },
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', default: null, index: true },
  isActive: { type: Boolean, default: true },
}, baseOptions);
// Invariante RBAC: admin senza negozio, shop_owner sempre legato a un negozio.
userSchema.pre('validate', function (this: mongoose.Document & { role: string; storeId: unknown }) {
  const ok = (this.role === 'admin' && !this.storeId) || (this.role === 'shop_owner' && !!this.storeId);
  if (!ok) this.invalidate('storeId', 'Ruolo e negozio incoerenti');
});
// Unico solo quando presente: gli utenti senza username non si scontrano tra loro.
userSchema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } });

// ---------- Sessioni (refresh token con rotazione) ----------
// Una sessione = una "famiglia" di refresh token. Nel DB solo hash SHA-256, mai il token in chiaro.
const sessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  currentHash: { type: String, required: true, unique: true },
  usedHashes: { type: [String], default: [], index: true }, // token già ruotati: se ricompaiono => furto
  rotatedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true }, // scadenza scorrevole (7 giorni dall'ultima rotazione)
  absoluteExpiresAt: { type: Date, required: true }, // tetto massimo, oltre serve un nuovo login
  revokedAt: { type: Date, default: null },
}, { timestamps: true });
sessionSchema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 0 }); // pulizia automatica (TTL)

// ---------- Tentativi di login (blocco temporaneo) ----------
// Chiave = hash dell'email, anche se l'account non esiste: il blocco non rivela quali email sono registrate.
const loginAttemptSchema = new Schema({
  key: { type: String, required: true, unique: true },
  failures: { type: Number, default: 0 },
  lockUntil: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
});
loginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// ---------- Categorie ----------
const categorySchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true },
  name: { type: String, required: true },
  slug: { type: String, required: true },
  sortOrder: { type: Number, default: 0 },
}, baseOptions);
categorySchema.index({ storeId: 1, slug: 1 }, { unique: true });

// ---------- Prodotti ----------
const productSchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true },
  categoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
  name: { type: String, required: true },
  slug: { type: String, required: true },
  description: { type: String, default: null },
  ingredients: { type: String, default: null },
  cookingTips: { type: String, default: null },
  allergens: { type: [{ type: String, enum: ALLERGEN_IDS }], default: [] },
  // L'owner conferma che allergeni e ingredienti sono completi. Torna false da solo se cambiano (routes/admin/products.ts).
  allergensVerified: { type: Boolean, default: false },
  pagePublished: { type: Boolean, default: false },
  imageUrl: { type: String, default: null },
  imagePublicId: { type: String, default: null },
  imageAlt: { type: String, default: null },
  priceCents: { type: Number, default: null }, // null = "prezzo in negozio"
  unit: { type: String, default: null },
  isAvailable: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
}, baseOptions);
productSchema.index({ storeId: 1, slug: 1 }, { unique: true });
productSchema.index({ storeId: 1, categoryId: 1 });

// ---------- Guide alle carni (modulo guides) ----------
// Una guida per categoria. I prodotti consigliati devono stare nella stessa categoria (controllo nelle route).
const guideSchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true },
  categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
  meatType: { type: String, enum: MEAT_TYPES, required: true },
  intro: { type: String, default: '' },
  storage: { type: String, default: '' },
  cookingName: { type: String, default: '' },
  cookingText: { type: String, default: '' },
  recommendedProductIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Product' }], default: [] },
  imageUrl: { type: String, default: null },
  imagePublicId: { type: String, default: null },
  published: { type: Boolean, default: false },
}, baseOptions);
guideSchema.index({ storeId: 1, categoryId: 1 }, { unique: true });

// ---------- Statistiche di visita (giornaliere, senza dati personali) ----------
const pageViewSchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true },
  date: { type: String, required: true }, // YYYY-MM-DD, ora italiana
  visits: { type: Number, default: 0 }, // visitatori diversi nel giorno (stima: un IP conta una volta)
  views: { type: Number, default: 0 }, // pagine aperte
  guideViews: { type: Number, default: 0 },
  productViews: { type: Map, of: Number, default: {} }, // productId => aperture della pagina prodotto
  qrVisits: { type: Number, default: 0 }, // visite arrivate dal codice QR della locandina
  // Persone che hanno toccato un pulsante (una volta al giorno per azione): chiama, indicazioni, ordina...
  clicks: { type: Map, of: Number, default: {} },
}, baseOptions);
pageViewSchema.index({ storeId: 1, date: 1 }, { unique: true });

// ---------- Disponibilità giornaliera per canale (modulo ordini) ----------
// Quantità intere in unità base: grammi per kg/etto, pezzi per pz/conf (niente errori di virgola mobile).
// "reserved" = quantità già impegnata da ordini telefonici/online (fasi 2 e 3); il negozio non si conta.
const channelQty = (withShop: boolean) => new Schema({
  ...(withShop ? { shop: { type: Number, required: true, min: 0 } } : {}),
  phone: { type: Number, required: true, min: 0, default: 0 },
  online: { type: Number, required: true, min: 0, default: 0 },
}, { _id: false });
const stockPlanSchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  date: { type: String, required: true }, // "YYYY-MM-DD", giorno di ritiro (ora italiana)
  unit: { type: String, enum: ['kg', 'etto', 'pz', 'conf'], required: true }, // copia dell'unità del prodotto
  total: { type: Number, required: true, min: 0 },
  mode: { type: String, enum: ['qty', 'percent'], required: true },
  percent: { type: new Schema({ shop: Number, phone: Number, online: Number }, { _id: false }), default: null },
  alloc: { type: channelQty(true), required: true },
  reserved: { type: channelQty(false), default: () => ({ phone: 0, online: 0 }) },
}, baseOptions);
stockPlanSchema.index({ storeId: 1, productId: 1, date: 1 }, { unique: true });
stockPlanSchema.index({ storeId: 1, date: 1 });

// ---------- Ordini (modulo ordini) ----------
// Ritiro in negozio, pagamento al banco, prezzo indicativo. Le righe copiano nome, unità e prezzo del
// prodotto al momento dell'ordine. "reserved" di ogni riga = quanto è stato davvero tolto dalla quota del
// canale (può essere 0 se il prodotto non aveva disponibilità e l'owner ha forzato): all'annullamento
// si restituisce esattamente quello.
export const ORDER_STATUSES = ['received', 'confirmed', 'ready', 'picked_up', 'cancelled'] as const;
export const ORDER_CHANNELS = ['phone', 'online'] as const;
const orderLineSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  unit: { type: String, enum: ['kg', 'etto', 'pz', 'conf'], required: true },
  priceCents: { type: Number, default: null }, // prezzo per unità (al kg, all'etto, al pezzo)
  quantity: { type: Number, required: true, min: 1 }, // unità base: grammi o pezzi
  reserved: { type: Number, required: true, min: 0 },
  estimateCents: { type: Number, default: null },
}, { _id: false });
const orderSchema = new Schema({
  storeId: { type: Schema.Types.ObjectId, ref: 'Store', required: true },
  code: { type: String, required: true }, // codice breve da dire al banco
  channel: { type: String, enum: ORDER_CHANNELS, required: true },
  status: { type: String, enum: ORDER_STATUSES, required: true },
  history: {
    type: [new Schema({
      status: { type: String, enum: ORDER_STATUSES, required: true },
      at: { type: Date, required: true },
      by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    }, { _id: false })],
    default: [],
  },
  customer: {
    name: { type: String, required: true }, // nome e cognome insieme, per elenchi e ricerca
    firstName: { type: String, default: null },
    lastName: { type: String, default: null },
    phone: { type: String, default: null },
    note: { type: String, default: null },
    // Il cliente chiede un account (facoltativo): il negozio lo ricontatta a questa email.
    wantsAccount: { type: Boolean, default: false },
    email: { type: String, default: null },
  },
  pickupDate: { type: String, required: true }, // "YYYY-MM-DD"
  pickupTime: { type: String, default: null }, // "HH:MM", facoltativa per gli ordini telefonici
  lines: { type: [orderLineSchema], required: true },
  estimatedTotalCents: { type: Number, default: null },
  hasUnpricedLines: { type: Boolean, default: false },
  overQuota: { type: Boolean, default: false }, // l'owner ha superato la quota del canale
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  // Ultima modifica di cliente, giorno, ora o righe dal pannello (null se mai modificato).
  editedAt: { type: Date, default: null },
  editedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  // Privacy: dopo questa data nome, telefono e nota vengono cancellati (l'ordine resta, anonimo).
  purgeAt: { type: Date, required: true },
  anonymizedAt: { type: Date, default: null },
}, baseOptions);
orderSchema.index({ storeId: 1, code: 1 }, { unique: true });
orderSchema.index({ storeId: 1, pickupDate: 1, status: 1 });
orderSchema.index({ purgeAt: 1 });

export const Store = mongoose.model('Store', storeSchema);
export const User = mongoose.model('User', userSchema);
export const Session = mongoose.model('Session', sessionSchema);
export const LoginAttempt = mongoose.model('LoginAttempt', loginAttemptSchema);
export const Category = mongoose.model('Category', categorySchema);
export const Product = mongoose.model('Product', productSchema);
export const StockPlan = mongoose.model('StockPlan', stockPlanSchema);
export const Order = mongoose.model('Order', orderSchema);
export const Guide = mongoose.model('Guide', guideSchema);
export const PageView = mongoose.model('PageView', pageViewSchema);

export type StoreDoc = HydratedDocument<InferSchemaType<typeof storeSchema>>;
export type UserRow = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };

export const isDuplicateKey = (err: unknown) => (err as { code?: number })?.code === 11000;
export const isObjectId = (v: string) => /^[a-f0-9]{24}$/.test(v);
