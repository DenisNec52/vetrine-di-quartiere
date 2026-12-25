import { randomInt } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { Order, Product, StockPlan, isDuplicateKey } from '../db/models.js';
import { HttpError } from './http.js';
import { isUnit, sameBaseUnit, type Unit } from './stock.js';

// Logica del modulo ordini, condivisa da ordini telefonici (fase 2) e online (fase 3).
// Le prenotazioni toccano più documenti (una disponibilità per riga + l'ordine): tutto avviene in una
// transazione MongoDB, così o si prenotano tutte le righe o nessuna.

export type OrderChannel = 'phone' | 'online';
export type OrderStatus = 'received' | 'confirmed' | 'ready' | 'picked_up' | 'cancelled';

/** Cambi di stato consentiti. "Ritirato" e "annullato" sono finali. */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  received: ['confirmed', 'cancelled'],
  confirmed: ['ready', 'picked_up', 'cancelled'],
  ready: ['confirmed', 'picked_up', 'cancelled'],
  picked_up: [],
  cancelled: [],
};

/** Dopo quanti giorni dal ritiro si cancellano nome, telefono e nota del cliente. */
export const PURGE_AFTER_DAYS = 90;
/** Con quanto anticipo massimo l'owner può registrare un ordine telefonico. */
export const PHONE_DAYS_AHEAD = 60;

const UNIT_FACTOR: Record<Unit, number> = { kg: 1000, etto: 100, pz: 1, conf: 1 };

/** Data di oggi in Italia (YYYY-MM-DD), indipendente dal fuso del server (Render gira in UTC). */
export function romeToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const purgeDate = (pickupDate: string) => new Date(`${addDays(pickupDate, PURGE_AFTER_DAYS)}T00:00:00Z`);

// Senza caratteri che al telefono o al banco si confondono (0/O, 1/I/L, 2/Z, 5/S, 8/B).
const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
export const newOrderCode = () => Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** Stima della riga in centesimi: il prezzo è per unità di vendita (al kg, all'etto, al pezzo). */
export const lineEstimate = (priceCents: number | null | undefined, quantity: number, unit: Unit) =>
  (priceCents === null || priceCents === undefined ? null : Math.round((priceCents * quantity) / UNIT_FACTOR[unit]));

export type LineInput = { productId: string; quantity: number };
export type Shortage = { productId: string; name: string; requested: number; available: number | null };

export class ShortageError extends HttpError {
  shortages: Shortage[];
  constructor(shortages: Shortage[]) {
    super(409, 'Quantità non disponibile per il canale');
    this.shortages = shortages;
  }
}

type CreateInput = {
  storeId: string;
  channel: OrderChannel;
  status: OrderStatus;
  customer: { firstName: string; lastName: string; phone: string; note: string | null; email: string | null };
  pickupDate: string;
  pickupTime: string | null;
  lines: LineInput[];
  allowOverQuota: boolean; // solo l'owner, solo per il telefono
  userId: string | null;
};

/** Dove e come prenotare: negozio, canale, giorno di ritiro e se l'owner ha scelto di superare la quota. */
type ReserveTarget = Pick<CreateInput, 'storeId' | 'channel' | 'pickupDate' | 'allowOverQuota'>;
type OrderProduct = { name: string; unit?: string | null; priceCents?: number | null };

/** Prodotti delle righe, solo del negozio e con un'unità impostata; altrimenti 400. */
async function loadProducts(storeId: string, lines: LineInput[]) {
  const products = await Product.find({ _id: mongoose.trusted({ $in: lines.map((l) => l.productId) }), storeId })
    .select('name unit priceCents').lean();
  const byId = new Map<string, OrderProduct>(products.map((p) => [String(p._id), p]));
  for (const l of lines) {
    const p = byId.get(l.productId);
    if (!p) throw new HttpError(400, 'Prodotto non trovato');
    if (!isUnit(p.unit)) throw new HttpError(400, `Imposta l'unità di "${p.name}" (kg, etto, pz o conf) prima di ordinarlo`);
  }
  return byId;
}

/**
 * Prenota tutte le righe dentro la transazione e calcola stime e totali.
 * - Righe senza disponibilità sufficiente => ShortageError (409) e, con l'annullamento della transazione, nessuna prenotazione,
 *   a meno che allowOverQuota: allora si prenota comunque (la quota può andare oltre) e l'ordine è segnato.
 * - Prodotto senza disponibilità per quel giorno + allowOverQuota => riga accettata con reserved = 0.
 */
async function reserveLines(session: ClientSession, target: ReserveTarget, input: LineInput[], byId: Map<string, OrderProduct>) {
  const lines = [];
  const shortages: Shortage[] = [];
  let overQuota = false;
  for (const l of input) {
    const p = byId.get(l.productId)!;
    const unit = p.unit as Unit;
    const { reserved, over } = await reserve(session, target, l, p.name, unit, shortages);
    if (over) overQuota = true;
    lines.push({
      productId: l.productId, name: p.name, unit, priceCents: p.priceCents ?? null,
      quantity: l.quantity, reserved, estimateCents: lineEstimate(p.priceCents, l.quantity, unit),
    });
  }
  if (shortages.length) throw new ShortageError(shortages);
  const known = lines.filter((l) => l.estimateCents !== null);
  return {
    lines,
    estimatedTotalCents: known.length ? known.reduce((s, l) => s + l.estimateCents!, 0) : null,
    hasUnpricedLines: known.length < lines.length,
    overQuota,
  };
}

/** Restituisce alla quota del canale quanto le righe avevano davvero prenotato per quel giorno. */
async function releaseLines(session: ClientSession, storeId: string, channel: OrderChannel, date: string,
  lines: { productId: Types.ObjectId | string; reserved: number }[]) {
  for (const l of lines) {
    if (!l.reserved) continue;
    await StockPlan.updateOne(
      { storeId, productId: l.productId, date, [`reserved.${channel}`]: mongoose.trusted({ $gte: l.reserved }) },
      { $inc: { [`reserved.${channel}`]: -l.reserved } },
      { session },
    );
  }
}

/** Crea un ordine prenotando le quantità sulla quota del canale (regole in reserveLines). */
export async function createOrder(input: CreateInput) {
  const byId = await loadProducts(input.storeId, input.lines);
  const now = new Date();
  // Il codice è unico per negozio: in caso (rarissimo) di doppione si riprova con un codice nuovo.
  for (let attempt = 0; ; attempt++) {
    try {
      return await mongoose.connection.transaction(async (session) => {
        const booked = await reserveLines(session, input, input.lines, byId);
        const [order] = await Order.create([{
          storeId: input.storeId,
          code: newOrderCode(),
          channel: input.channel,
          status: input.status,
          history: [{ status: input.status, at: now, by: input.userId }],
          customer: {
            ...input.customer,
            name: `${input.customer.firstName} ${input.customer.lastName}`,
            wantsAccount: !!input.customer.email,
          },
          pickupDate: input.pickupDate,
          pickupTime: input.pickupTime,
          ...booked,
          createdBy: input.userId,
          purgeAt: purgeDate(input.pickupDate),
        }], { session });
        return order;
      });
    } catch (err) {
      if (isDuplicateKey(err) && attempt < 4) continue;
      throw err;
    }
  }
}

/** Stati in cui l'owner può ancora modificare un ordine: ritirati e annullati sono chiusi. */
export const EDITABLE_STATUSES: OrderStatus[] = ['received', 'confirmed', 'ready'];

type UpdateInput = Pick<CreateInput, 'pickupDate' | 'pickupTime' | 'lines' | 'allowOverQuota'> & {
  customer: Omit<CreateInput['customer'], 'email'>;
};

/**
 * Modifica cliente, giorno, ora e righe di un ordine ancora aperto. Codice, canale, stato ed email restano.
 * In una sola transazione restituisce le vecchie prenotazioni e prenota le nuove sulla quota dello stesso canale:
 * se manca disponibilità (ShortageError, salvo allowOverQuota) tutto torna com'era.
 * Prezzi e stime si ricalcolano con il listino attuale.
 */
export async function updateOrder(storeId: string, orderId: string, input: UpdateInput, userId: string) {
  // Prima l'ordine, poi i prodotti: un ordine di un altro negozio risponde sempre 404, mai un errore sui prodotti.
  if (!(await Order.exists({ _id: orderId, storeId }))) return null;
  const byId = await loadProducts(storeId, input.lines);
  return mongoose.connection.transaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, storeId }).session(session);
    if (!order) return null;
    const status = order.status as OrderStatus;
    if (!EDITABLE_STATUSES.includes(status)) {
      throw new HttpError(409, `Un ordine ${STATUS_LABEL[status]} non si può modificare`);
    }
    const channel = order.channel as OrderChannel;
    await releaseLines(session, storeId, channel, order.pickupDate, order.lines);
    const booked = await reserveLines(session, { storeId, channel, pickupDate: input.pickupDate, allowOverQuota: input.allowOverQuota }, input.lines, byId);
    const updated = await Order.findOneAndUpdate(
      { _id: orderId, storeId, status },
      { $set: {
        'customer.firstName': input.customer.firstName,
        'customer.lastName': input.customer.lastName,
        'customer.name': `${input.customer.firstName} ${input.customer.lastName}`,
        'customer.phone': input.customer.phone,
        'customer.note': input.customer.note,
        pickupDate: input.pickupDate,
        pickupTime: input.pickupTime,
        ...booked,
        purgeAt: purgeDate(input.pickupDate),
        // I dati del cliente sono di nuovo presenti: la cancellazione alla scadenza deve rifarsi.
        anonymizedAt: null,
        editedAt: new Date(),
        editedBy: userId,
      } },
      { returnDocument: 'after', session },
    );
    if (!updated) throw new HttpError(409, 'Ordine modificato nel frattempo: ricarica e riprova');
    return updated;
  });
}

/**
 * Prenota una riga sulla disponibilità del giorno, dentro la transazione. Restituisce quanto è stato
 * davvero sottratto alla quota e se la riga supera la quota (override dell'owner). Se manca disponibilità e l'override non è permesso, aggiunge la riga
 * a `shortages` (l'ordine verrà rifiutato) e restituisce 0.
 */
async function reserve(session: ClientSession, input: ReserveTarget, line: LineInput, name: string, unit: Unit, shortages: Shortage[]) {
  const ch = input.channel;
  const plan = await StockPlan.findOne({ storeId: input.storeId, productId: line.productId, date: input.pickupDate })
    .select('alloc reserved unit').session(session).lean();
  if (!plan || !sameBaseUnit(plan.unit as Unit, unit)) {
    if (!input.allowOverQuota) shortages.push({ productId: line.productId, name, requested: line.quantity, available: null });
    return { reserved: 0, over: true };
  }
  const alloc = plan.alloc[ch];
  const already = plan.reserved?.[ch] ?? 0;
  const available = Math.max(0, alloc - already);
  if (line.quantity > available && !input.allowOverQuota) {
    shortages.push({ productId: line.productId, name, requested: line.quantity, available });
    return { reserved: 0, over: true };
  }
  // Filtro sui valori letti: se nel frattempo un'altra scrittura ha cambiato quota o prenotato,
  // la transazione va in conflitto e MongoDB la ripete da capo con i dati nuovi.
  const r = await StockPlan.updateOne(
    { _id: plan._id, [`alloc.${ch}`]: alloc, [`reserved.${ch}`]: already },
    { $inc: { [`reserved.${ch}`]: line.quantity } },
    { session },
  );
  if (r.modifiedCount !== 1) throw new HttpError(409, 'Disponibilità modificata nel frattempo: riprova');
  return { reserved: line.quantity, over: line.quantity > available };
}

/**
 * Cambia lo stato di un ordine. L'annullamento restituisce alla quota quanto era stato prenotato.
 * Il filtro sullo stato di partenza evita che due annullamenti contemporanei restituiscano due volte.
 */
export async function changeOrderStatus(storeId: string, orderId: string, to: OrderStatus, userId: string) {
  return mongoose.connection.transaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, storeId }).session(session);
    if (!order) return null;
    const from = order.status as OrderStatus;
    if (!TRANSITIONS[from].includes(to)) {
      throw new HttpError(409, `Non si può passare da "${STATUS_LABEL[from]}" a "${STATUS_LABEL[to]}"`);
    }
    const updated = await Order.findOneAndUpdate(
      { _id: orderId, storeId, status: from },
      { $set: { status: to }, $push: { history: { status: to, at: new Date(), by: userId } } },
      { returnDocument: 'after', session },
    );
    if (!updated) throw new HttpError(409, 'Ordine modificato nel frattempo: ricarica e riprova');
    if (to === 'cancelled') await releaseLines(session, storeId, order.channel as OrderChannel, order.pickupDate, order.lines);
    return updated;
  });
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'ricevuto', confirmed: 'confermato', ready: 'pronto', picked_up: 'ritirato', cancelled: 'annullato',
};

/** Privacy: cancella nome, cognome, telefono, email e nota degli ordini oltre la scadenza. Restituisce quanti ne ha anonimizzati. */
export async function anonymizeExpiredOrders(now = new Date()) {
  const r = await Order.updateMany(
    { purgeAt: mongoose.trusted({ $lte: now }), anonymizedAt: null },
    { $set: {
      'customer.name': 'Cliente', 'customer.firstName': null, 'customer.lastName': null, 'customer.phone': null,
      'customer.note': null, 'customer.email': null, anonymizedAt: now,
    } },
  );
  return r.modifiedCount;
}
