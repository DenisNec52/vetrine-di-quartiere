import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Store, Unit } from '../../lib/types';
import { UNIT_LABEL, fromBase, isoDate, shiftDate, toBase, type StockItem } from '../../lib/stock';
import {
  CHANNEL_LABEL, EDITABLE, NEXT_ACTIONS, STATUS_LABEL, euro, type Order, type OrderStatus, type Shortage,
} from '../../lib/orders';

function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Errore, riprova.';
  const issues = (err.details as { issues?: { message: string }[] } | null)?.issues ?? [];
  if (err.status === 400 && issues.length) return issues.map((i) => i.message).join(' · ');
  return err.message || 'Errore, riprova.';
}

const dateLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const qtyLabel = (n: number, unit: Unit) => `${fromBase(n, unit)} ${UNIT_LABEL[unit]}`;

type Filter = 'active' | 'all' | OrderStatus;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'active', label: 'Da preparare' },
  { id: 'ready', label: 'Pronti' },
  { id: 'picked_up', label: 'Ritirati' },
  { id: 'cancelled', label: 'Annullati' },
  { id: 'all', label: 'Tutti' },
];
const matches = (o: Order, f: Filter) =>
  f === 'all' || (f === 'active' ? o.status === 'received' || o.status === 'confirmed' : o.status === f);

// Ordini del giorno (online dalla vetrina e telefonici) e inserimento rapido degli ordini telefonici. Quote, permessi e cambi di stato li controlla l'API.
// refreshKey cambia quando arrivano nuovi ordini online (contatore della Dashboard): l'elenco si ricarica.
const OrdersManager: React.FC<{ store: Store; refreshKey?: number; onChanged?: () => void }> = ({ store, refreshKey = 0, onChanged }) => {
  const storeId = store.id;
  const [date, setDate] = useState(() => isoDate(new Date()));
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<Filter>('active');
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const loading = loadedKey !== `${storeId}|${date}`;

  // Una risposta arrivata tardi per un giorno già cambiato viene ignorata.
  useEffect(() => {
    let ignore = false;
    api.get<{ orders: Order[] }>(`/api/v1/admin/stores/${storeId}/orders?date=${date}`)
      .then((r) => { if (!ignore) { setOrders(r.orders); setError(null); } })
      .catch((err) => { if (!ignore) { setOrders([]); setError(errorMessage(err)); } })
      .finally(() => { if (!ignore) setLoadedKey(`${storeId}|${date}`); });
    return () => { ignore = true; };
  }, [storeId, date, reload, refreshKey]);

  // Un ordine spostato a un altro giorno esce dall'elenco di questo giorno.
  const replace = (o: Order) => {
    setOrders((prev) => prev.flatMap((x) => (x.id !== o.id ? [x] : o.pickupDate === date ? [o] : [])));
    onChanged?.();
  };
  const visible = orders.filter((o) => matches(o, filter));
  const count = (f: Filter) => orders.filter((o) => matches(o, f)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="orders-date" className="block text-anthracite mb-1 font-bold">Giorno di ritiro</label>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Giorno precedente" className="min-h-11 min-w-11 border border-cream-dark rounded-xl" onClick={() => setDate(shiftDate(date, -1))}>‹</button>
            <input id="orders-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="min-h-11 border border-cream-dark px-3 rounded-xl" />
            <button type="button" aria-label="Giorno successivo" className="min-h-11 min-w-11 border border-cream-dark rounded-xl" onClick={() => setDate(shiftDate(date, 1))}>›</button>
          </div>
        </div>
        <button type="button" onClick={() => setReload((n) => n + 1)} className="min-h-11 px-4 rounded-xl border border-cream-dark">Aggiorna</button>
        <button type="button" onClick={() => setFormOpen((v) => !v)} aria-expanded={formOpen}
          className="min-h-11 bg-accent text-white px-4 rounded-xl">
          {formOpen ? 'Chiudi' : '+ Ordine telefonico'}
        </button>
      </div>
      <p className="text-anthracite-soft capitalize">{dateLabel(date)}</p>

      {formOpen && (
        <OrderForm storeId={storeId} defaultDate={date}
          onSaved={(o) => {
            setFormOpen(false);
            if (o.pickupDate === date) setOrders((prev) => [...prev, o]);
            else setDate(o.pickupDate);
          }} />
      )}

      {error && <p role="alert" className="text-esempio-red">{error}</p>}

      <div role="group" aria-label="Filtra per stato" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
            className={`min-h-11 px-3 rounded-xl border ${filter === f.id ? 'border-accent bg-accent text-white' : 'border-cream-dark'}`}>
            {f.label} ({count(f.id)})
          </button>
        ))}
      </div>

      {loading ? <p className="text-anthracite">Caricamento…</p>
        : visible.length === 0 ? <p className="text-anthracite-soft">Nessun ordine.</p>
          : (
            <ul className="space-y-4">
              {visible.map((o) => <OrderCard key={o.id} order={o} storeId={storeId} onChange={replace} />)}
            </ul>
          )}
    </div>
  );
};

export const OrderCard: React.FC<{ order: Order; storeId: string; onChange: (o: Order) => void; showDate?: boolean }> = ({ order: o, storeId, onChange, showDate = false }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const move = async (to: OrderStatus) => {
    if (to === 'cancelled' && !window.confirm(`Annullare l'ordine ${o.code} di ${o.customer.name}? Le quantità tornano disponibili.`)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.patch<{ order: Order }>(`/api/v1/admin/stores/${storeId}/orders/${o.id}/status`, { status: to });
      onChange(r.order);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const closed = o.status === 'picked_up' || o.status === 'cancelled';
  if (editing) {
    return (
      <li>
        <OrderForm storeId={storeId} defaultDate={o.pickupDate} order={o} onCancel={() => setEditing(false)}
          onSaved={(updated) => { setEditing(false); onChange(updated); }} />
      </li>
    );
  }
  return (
    <li className={`border rounded-2xl p-4 space-y-3 ${closed ? 'border-cream-dark opacity-75' : 'border-cream-dark'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-bold text-lg">
          {showDate && <span className="capitalize">{dateLabel(o.pickupDate)}, </span>}{o.pickupTime ?? 'Orario libero'} · {o.customer.name}
          <span className="ml-2 font-mono text-base tracking-wider">{o.code}</span>
        </p>
        <p className="text-sm">
          <span className="px-2 py-1 rounded-lg border border-cream-dark">{STATUS_LABEL[o.status]}</span>
          <span className="ml-2 text-anthracite-soft">{CHANNEL_LABEL[o.channel]}</span>
          {o.overQuota && <span className="ml-2 text-esempio-red">oltre quota</span>}
          {o.editedAt && <span className="ml-2 text-anthracite-soft">modificato</span>}
        </p>
      </div>
      {o.customer.phone && <p className="text-sm"><a className="underline" href={`tel:${o.customer.phone.replace(/[^+0-9]/g, '')}`}>{o.customer.phone}</a></p>}
      {o.customer.note && <p className="text-sm italic">“{o.customer.note}”</p>}
      {o.customer.wantsAccount && o.customer.email && (
        <p className="text-sm"><strong>Chiede un account cliente:</strong> <a className="underline" href={`mailto:${o.customer.email}`}>{o.customer.email}</a></p>
      )}
      <ul className="text-sm space-y-1">
        {o.lines.map((l) => (
          <li key={l.productId} className="flex justify-between gap-4">
            <span>{l.name}: <strong>{qtyLabel(l.quantity, l.unit)}</strong></span>
            <span className="text-anthracite-soft">{l.estimateCents === null ? 'prezzo in negozio' : `~ ${euro(l.estimateCents)}`}</span>
          </li>
        ))}
      </ul>
      {o.estimatedTotalCents !== null && (
        <p className="text-sm">Stima: <strong>{euro(o.estimatedTotalCents)}</strong>{o.hasUnpricedLines ? ' + prodotti a prezzo in negozio' : ''} <span className="text-anthracite-soft">(il prezzo finale dipende dal peso)</span></p>
      )}
      {NEXT_ACTIONS[o.status].length > 0 && (
        <div className="flex flex-wrap gap-2">
          {NEXT_ACTIONS[o.status].map((a) => (
            <button key={a.to} type="button" disabled={busy} onClick={() => move(a.to)}
              className={`min-h-11 px-4 rounded-xl disabled:opacity-60 ${a.to === 'cancelled' ? 'text-esempio-red' : 'border border-accent text-accent'}`}>
              {a.label}
            </button>
          ))}
          {EDITABLE.includes(o.status) && (
            <button type="button" disabled={busy} onClick={() => setEditing(true)} className="min-h-11 px-4 rounded-xl border border-cream-dark disabled:opacity-60">
              Modifica
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-esempio-red text-sm">{error}</p>}
    </li>
  );
};

type LineDraft = { key: number; productId: string; qty: string };

// Inserimento rapido di un ordine telefonico, oppure modifica di un ordine aperto (telefonico o online) se c'è `order`:
// cliente, giorno e ora, righe con la quota ancora libera del canale dell'ordine accanto.
const OrderForm: React.FC<{
  storeId: string; defaultDate: string; order?: Order; onSaved: (o: Order) => void; onCancel?: () => void;
}> = ({ storeId, defaultDate, order, onSaved, onCancel }) => {
  const channel = order?.channel ?? 'phone';
  const channelName = CHANNEL_LABEL[channel].toLowerCase();
  const idp = order ? `eo-${order.id}` : 'po';
  const [firstName, setFirstName] = useState(order?.customer.firstName ?? '');
  const [lastName, setLastName] = useState(order?.customer.lastName ?? '');
  const [phone, setPhone] = useState(order?.customer.phone ?? '');
  const [note, setNote] = useState(order?.customer.note ?? '');
  const [pickupDate, setPickupDate] = useState(order?.pickupDate ?? defaultDate);
  const [pickupTime, setPickupTime] = useState(order?.pickupTime ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => (order
    ? order.lines.map((l, i) => ({ key: i, productId: l.productId, qty: fromBase(l.quantity, l.unit) }))
    : [{ key: 0, productId: '', qty: '' }]));
  const [stock, setStock] = useState<StockItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shortages, setShortages] = useState<Shortage[] | null>(null);

  // Prodotti e quota telefono del giorno di ritiro scelto.
  useEffect(() => {
    let ignore = false;
    api.get<{ items: StockItem[] }>(`/api/v1/admin/stores/${storeId}/stock?date=${pickupDate}`)
      .then((r) => { if (!ignore) setStock(r.items.filter((i) => i.product.unit)); })
      .catch(() => { if (!ignore) setStock([]); });
    return () => { ignore = true; };
  }, [storeId, pickupDate]);

  const byId = new Map(stock.map((i) => [i.product.id, i]));
  // In modifica, sullo stesso giorno, quanto già prenotato da questo ordine torna libero: lo si conta come disponibile.
  const own = (productId: string) =>
    (order && order.pickupDate === pickupDate ? order.lines.find((l) => l.productId === productId)?.reserved ?? 0 : 0);
  const freeQuota = (productId: string) => {
    const plan = byId.get(productId)?.plan;
    return plan ? Math.max(0, plan.alloc[channel] - plan.reserved[channel] + own(productId)) : null;
  };

  const parsed = lines.map((l) => {
    const item = byId.get(l.productId);
    const quantity = item?.product.unit ? toBase(l.qty, item.product.unit) : null;
    return { ...l, unit: item?.product.unit ?? null, quantity };
  });
  const filled = parsed.filter((l) => l.productId);
  const invalid = filled.some((l) => !l.quantity);
  const canSubmit = firstName.trim() !== '' && lastName.trim() !== '' && phone.trim() !== '' && filled.length > 0 && !invalid && !saving;

  const setLine = (key: number, patch: Partial<LineDraft>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setShortages(null);
  };

  const submit = async (allowOverQuota: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        customer: { firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), note: note.trim() || null },
        pickupDate,
        pickupTime: pickupTime || null,
        lines: filled.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        ...(allowOverQuota ? { allowOverQuota: true } : {}),
      };
      const base = `/api/v1/admin/stores/${storeId}/orders`;
      const r = order
        ? await api.put<{ order: Order }>(`${base}/${order.id}`, payload)
        : await api.post<{ order: Order }>(base, payload);
      onSaved(r.order);
    } catch (err) {
      const s = err instanceof ApiError && err.status === 409 ? (err.details as { shortages?: Shortage[] }).shortages : undefined;
      if (s) setShortages(s);
      else setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const field = 'min-h-11 border border-cream-dark px-3 rounded-xl w-full';
  const used = new Set(lines.map((l) => l.productId));
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (canSubmit) void submit(false); }}
      className="border-2 border-accent rounded-2xl p-4 space-y-4" aria-labelledby={`${idp}-title`}>
      <h3 id={`${idp}-title`} className="font-bold text-lg">
        {order ? <>Modifica ordine <span className="font-mono tracking-wider">{order.code}</span> ({channelName})</> : 'Nuovo ordine telefonico'}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idp}-first`} className="block text-sm text-anthracite mb-1">Nome *</label>
          <input id={`${idp}-first`} required maxLength={40} autoComplete="off" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor={`${idp}-last`} className="block text-sm text-anthracite mb-1">Cognome *</label>
          <input id={`${idp}-last`} required maxLength={40} autoComplete="off" value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${idp}-phone`} className="block text-sm text-anthracite mb-1">Telefono *</label>
          <input id={`${idp}-phone`} type="tel" required maxLength={30} autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor={`${idp}-date`} className="block text-sm text-anthracite mb-1">Giorno di ritiro *</label>
          <input id={`${idp}-date`} type="date" required value={pickupDate} onChange={(e) => { if (e.target.value) { setPickupDate(e.target.value); setShortages(null); } }} className={field} />
        </div>
        <div>
          <label htmlFor={`${idp}-time`} className="block text-sm text-anthracite mb-1">Ora di ritiro (facoltativa)</label>
          <input id={`${idp}-time`} type="time" step={900} value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} className={field} />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-bold mb-1">Prodotti</legend>
        {parsed.map((l, i) => {
          const free = l.productId ? freeQuota(l.productId) : null;
          return (
            <div key={l.key} className="grid gap-2 sm:grid-cols-[2fr_1fr_auto] items-end">
              <div>
                <label htmlFor={`${idp}-p-${l.key}`} className="block text-sm text-anthracite mb-1">Prodotto {i + 1}</label>
                <select id={`${idp}-p-${l.key}`} value={l.productId} onChange={(e) => setLine(l.key, { productId: e.target.value })} className={field}>
                  <option value="">Scegli…</option>
                  {stock.map((s) => (
                    <option key={s.product.id} value={s.product.id} disabled={used.has(s.product.id) && s.product.id !== l.productId}>{s.product.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${idp}-q-${l.key}`} className="block text-sm text-anthracite mb-1">Quantità{l.unit ? ` (${UNIT_LABEL[l.unit]})` : ''}</label>
                <input id={`${idp}-q-${l.key}`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })}
                  aria-invalid={l.productId !== '' && l.qty !== '' && !l.quantity} className={field} />
              </div>
              <button type="button" aria-label={`Togli prodotto ${i + 1}`} disabled={lines.length === 1}
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                className="min-h-11 min-w-11 rounded-xl border border-cream-dark disabled:opacity-40">×</button>
              {l.productId && l.unit && (
                <p className="text-xs text-anthracite-soft sm:col-span-3">
                  {free === null ? 'Nessuna disponibilità impostata per questo giorno' : `Ancora prenotabili (${channelName}): ${qtyLabel(free, l.unit)}`}
                  {l.qty !== '' && !l.quantity && <span className="text-esempio-red"> · quantità non valida{l.unit === 'pz' || l.unit === 'conf' ? ' (numero intero)' : ''}</span>}
                </p>
              )}
            </div>
          );
        })}
        <button type="button" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, productId: '', qty: '' }])}
          className="min-h-11 px-4 rounded-xl border border-cream-dark">+ Aggiungi prodotto</button>
      </fieldset>

      <div>
        <label htmlFor={`${idp}-note`} className="block text-sm text-anthracite mb-1">Nota (facoltativa)</label>
        <textarea id={`${idp}-note`} maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-2`} />
      </div>

      {shortages && (
        <div role="alert" className="border border-esempio-red rounded-xl p-3 space-y-2">
          <p className="font-bold text-esempio-red">Quota {channelName} insufficiente:</p>
          <ul className="text-sm list-disc pl-5">
            {shortages.map((s) => {
              const unit = byId.get(s.productId)?.product.unit;
              const show = (n: number) => (unit ? qtyLabel(n, unit) : String(n));
              return <li key={s.productId}>{s.name}: richiesti {show(s.requested)}, {s.available === null ? 'nessuna disponibilità impostata' : `disponibili ${show(s.available)}`}</li>;
            })}
          </ul>
          <p className="text-sm">Puoi correggere le quantità oppure {order ? 'salvare' : "registrare l'ordine"} comunque: verrà segnato "oltre quota".</p>
          <button type="button" disabled={saving} onClick={() => submit(true)} className="min-h-11 px-4 rounded-xl border border-esempio-red text-esempio-red disabled:opacity-60">
            {order ? 'Salva comunque' : 'Registra comunque'}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-esempio-red">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!canSubmit} className="min-h-11 bg-accent text-white px-4 rounded-xl disabled:opacity-60">
          {saving ? 'Salvataggio…' : order ? 'Salva modifiche' : 'Registra ordine'}
        </button>
        {onCancel && (
          <button type="button" disabled={saving} onClick={onCancel} className="min-h-11 px-4 rounded-xl border border-cream-dark disabled:opacity-60">
            Annulla modifiche
          </button>
        )}
      </div>
    </form>
  );
};

export default OrdersManager;
