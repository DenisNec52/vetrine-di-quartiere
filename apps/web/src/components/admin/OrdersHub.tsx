import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Store, Unit } from '../../lib/types';
import type { Order } from '../../lib/orders';
import { orderPath } from '../../lib/routes';
import { UNIT_LABEL, fromBase, isoDate, onlineQuotaBody, shiftDate, toBase, type StockItem, type StockPlan } from '../../lib/stock';
import OrdersManager, { OrderCard } from './OrdersManager';

// Pagina unica per gli ordini: in alto lo stato (aperti/chiusi), poi gli ordini da confermare,
// la quota online dei prossimi giorni e gli ordini del giorno. Le regole vere le controlla l'API.

function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Errore, riprova.';
  const issues = (err.details as { issues?: { message: string }[] } | null)?.issues ?? [];
  if (err.status === 400 && issues.length) return issues.map((i) => i.message).join(' · ');
  return err.message || 'Errore, riprova.';
}

const shortDay = (iso: string, i: number) =>
  i === 0 ? 'Oggi' : i === 1 ? 'Domani' : new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' });

type Props = {
  store: Store;
  onStoreSaved: (s: Store) => void;
  /** Cambia quando arrivano nuovi ordini online: le liste si ricaricano. */
  refreshKey: number;
  /** Un ordine è cambiato di stato: la Dashboard aggiorna il contatore. */
  onOrdersChanged: () => void;
  onOpenSettings: () => void;
};

const OrdersHub: React.FC<Props> = ({ store, onStoreSaved, refreshKey, onOrdersChanged, onOpenSettings }) => {
  const [orderableDays, setOrderableDays] = useState<number | null>(null);
  const open = !!store.ordering?.onlineEnabled;

  return (
    <div className="space-y-8">
      <StatusCard store={store} onStoreSaved={onStoreSaved} orderableDays={orderableDays} onOpenSettings={onOpenSettings} />
      <ToConfirm storeId={store.id} refreshKey={refreshKey} onChanged={onOrdersChanged} />
      <OnlineAvailability store={store} onOrderable={setOrderableDays} highlight={open && orderableDays === 0} />
      <section aria-labelledby="day-orders-title" className="space-y-4">
        <h3 id="day-orders-title" className="text-xl font-bold">Ordini per giorno</h3>
        <OrdersManager store={store} refreshKey={refreshKey} onChanged={onOrdersChanged} />
      </section>
    </div>
  );
};

// --- Stato: aperti/chiusi, conferma automatica, avvisi ---------------------------------------------

const StatusCard: React.FC<{ store: Store; onStoreSaved: (s: Store) => void; orderableDays: number | null; onOpenSettings: () => void }> = ({ store, onStoreSaved, orderableDays, onOpenSettings }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = !!store.ordering?.onlineEnabled;
  const autoConfirm = !!store.ordering?.autoConfirm;

  const patch = async (body: { onlineEnabled?: boolean; autoConfirm?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.patch<{ store: Store }>(`/api/v1/admin/stores/${store.id}/ordering`, body);
      onStoreSaved(r.store);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="status-title" className={`rounded-2xl border-2 p-5 space-y-4 ${open ? 'border-green-600 bg-green-50' : 'border-cream-dark bg-cream'}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 id="status-title" className="text-sm uppercase tracking-wider text-anthracite-soft font-bold">Ordini online dalla vetrina</h3>
          <p className={`text-2xl font-bold ${open ? 'text-green-700' : 'text-anthracite'}`}>{open ? 'Aperti' : 'Chiusi'}</p>
          <p className="text-sm text-anthracite-soft">
            {open ? 'I clienti possono ordinare dalla vetrina e ritirare in negozio.' : 'In vetrina non compare il pulsante per ordinare.'}
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => patch({ onlineEnabled: !open })}
          className={`min-h-12 px-6 rounded-xl font-bold disabled:opacity-60 cursor-pointer ${open ? 'border-2 border-esempio-red text-esempio-red bg-white' : 'bg-green-700 text-white'}`}>
          {busy ? 'Un momento…' : open ? 'Chiudi gli ordini' : 'Apri gli ordini'}
        </button>
      </div>

      {open && orderableDays === 0 && (
        <p role="alert" className="border border-esempio-red bg-white text-esempio-red rounded-xl p-3 font-bold">
          Nessun prodotto è ordinabile: i clienti vedono tutto "non disponibile". Inserisci le quantità online qui sotto.
        </p>
      )}

      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={autoConfirm} disabled={busy} onChange={(e) => patch({ autoConfirm: e.target.checked })} className="mt-1 w-5 h-5" />
        <span><strong>Conferma automatica</strong><br />
          <span className="text-sm text-anthracite-soft">{autoConfirm ? 'Gli ordini nuovi risultano subito confermati.' : 'Ogni ordine nuovo aspetta la tua conferma qui sotto.'}</span></span>
      </label>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {open && <a href={orderPath(store.slug)} target="_blank" rel="noopener noreferrer" className="underline font-bold">Vedi la pagina degli ordini ↗</a>}
        <button type="button" onClick={onOpenSettings} className="underline cursor-pointer">Orari di ritiro, giorni e privacy: Impostazioni</button>
      </div>
      {error && <p role="alert" className="text-esempio-red">{error}</p>}
    </section>
  );
};

// --- Ordini da confermare (tutti i giorni) -----------------------------------------------------------

const ToConfirm: React.FC<{ storeId: string; refreshKey: number; onChanged: () => void }> = ({ storeId, refreshKey, onChanged }) => {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    api.get<{ orders: Order[] }>(`/api/v1/admin/stores/${storeId}/orders/to-confirm`)
      .then((r) => { if (!ignore) { setOrders(r.orders); setError(null); } })
      .catch((err) => { if (!ignore) setError(errorMessage(err)); });
    return () => { ignore = true; };
  }, [storeId, refreshKey]);

  // Confermato o annullato: esce dall'elenco.
  const change = (o: Order) => {
    setOrders((prev) => (prev ?? []).flatMap((x) => (x.id !== o.id ? [x] : o.status === 'received' ? [o] : [])));
    onChanged();
  };

  return (
    <section aria-labelledby="confirm-title" className="space-y-3">
      <h3 id="confirm-title" className="text-xl font-bold">
        Da confermare {orders && orders.length > 0 && <span className="ml-1 bg-esempio-red text-white rounded-full px-2.5 py-0.5 text-base">{orders.length}</span>}
      </h3>
      {error && <p role="alert" className="text-esempio-red">{error}</p>}
      {orders === null && !error ? <p className="text-anthracite">Caricamento…</p>
        : orders && orders.length === 0 ? <p className="text-anthracite-soft">Nessun ordine da confermare.</p>
          : <ul className="space-y-4">{orders?.map((o) => <OrderCard key={o.id} order={o} storeId={storeId} onChange={change} showDate />)}</ul>}
    </section>
  );
};

// --- Quota online dei giorni ordinabili ---------------------------------------------------------------

type Row = { product: StockItem['product']; plans: (StockPlan | null)[] };

const OnlineAvailability: React.FC<{ store: Store; onOrderable: (n: number) => void; highlight: boolean }> = ({ store, onOrderable, highlight }) => {
  const daysAhead = store.ordering?.daysAhead ?? 2;
  const [today] = useState(() => isoDate(new Date()));
  const dates = Array.from({ length: daysAhead + 1 }, (_, i) => shiftDate(today, i));
  const datesKey = dates.join(',');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let ignore = false;
    const days = datesKey.split(',');
    Promise.all(days.map((d) => api.get<{ items: StockItem[] }>(`/api/v1/admin/stores/${store.id}/stock?date=${d}`)))
      .then((res) => {
        if (ignore) return;
        const next: Row[] = res[0].items.map((item) => ({
          product: item.product,
          plans: res.map((r) => r.items.find((i) => i.product.id === item.product.id)?.plan ?? null),
        }));
        const d: Record<string, string> = {};
        for (const row of next) {
          row.plans.forEach((p, i) => {
            if (row.product.unit) d[`${row.product.id}|${i}`] = p && p.alloc.online > 0 ? fromBase(p.alloc.online, row.product.unit) : '';
          });
        }
        setRows(next);
        setDrafts(d);
      })
      .catch((err) => { if (!ignore) setMsg({ ok: false, text: errorMessage(err) }); });
    return () => { ignore = true; };
  }, [store.id, datesKey, reload]);

  // Giorni con almeno un prodotto ancora ordinabile: lo stato in alto avvisa se sono zero.
  useEffect(() => {
    if (!rows) return;
    const free = (p: StockPlan | null) => !!p && p.alloc.online - p.reserved.online > 0;
    const days = dates.filter((_, i) => rows.some((r) => r.product.isAvailable && r.product.unit && free(r.plans[i])));
    onOrderable(days.length);
  }, [rows, datesKey, onOrderable]); // eslint-disable-line react-hooks/exhaustive-deps

  const usable = (rows ?? []).filter((r) => r.product.unit);
  const parse = (value: string, unit: Unit) => (value.trim() === '' ? 0 : toBase(value, unit));
  const changes = usable.flatMap((r) => r.plans.flatMap((plan, i) => {
    const unit = r.product.unit!;
    const value = parse(drafts[`${r.product.id}|${i}`] ?? '', unit);
    const before = plan?.alloc.online ?? 0;
    return value === before ? [] : [{ row: r, i, plan, value, unit }];
  }));
  const invalid = changes.some((c) => c.value === null);

  const set = (key: string, value: string) => { setDrafts((d) => ({ ...d, [key]: value })); setMsg(null); };
  const copyFirst = () => {
    setDrafts((d) => {
      const next = { ...d };
      for (const r of usable) for (let i = 1; i < dates.length; i++) next[`${r.product.id}|${i}`] = d[`${r.product.id}|0`] ?? '';
      return next;
    });
    setMsg(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid || changes.length === 0) return;
    setSaving(true);
    setMsg(null);
    const errors: string[] = [];
    for (const c of changes) {
      try {
        await api.put(`/api/v1/admin/stores/${store.id}/stock/${c.row.product.id}/${dates[c.i]}`, onlineQuotaBody(c.plan, c.value!));
      } catch (err) {
        const reserved = err instanceof ApiError && err.status === 409 ? c.plan?.reserved.online : undefined;
        errors.push(`${c.row.product.name} (${shortDay(dates[c.i], c.i)}): ${reserved !== undefined
          ? `già prenotati ${fromBase(reserved, c.unit)} ${UNIT_LABEL[c.unit]}, non puoi scendere sotto` : errorMessage(err)}`);
      }
    }
    setSaving(false);
    setReload((n) => n + 1);
    setMsg(errors.length ? { ok: false, text: errors.join(' · ') } : { ok: true, text: 'Quantità online salvate' });
  };

  const cell = 'min-h-11 w-20 border border-cream-dark px-2 rounded-xl text-right';
  return (
    <section aria-labelledby="online-title" className={`space-y-3 rounded-2xl ${highlight ? 'border-2 border-esempio-red p-4' : ''}`}>
      <div>
        <h3 id="online-title" className="text-xl font-bold">Quantità ordinabili online</h3>
        <p className="text-sm text-anthracite-soft">
          Quanto possono prenotare i clienti dalla vetrina, giorno per giorno. Vuoto o 0 = non ordinabile. I clienti non vedono mai i numeri.
        </p>
      </div>
      {rows === null && !msg && <p className="text-anthracite">Caricamento…</p>}
      {rows && rows.length === 0 && <p className="text-anthracite-soft">Nessun prodotto: aggiungili dalla scheda Prodotti.</p>}
      {rows && rows.length > 0 && (
        <form onSubmit={save} className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th scope="col" className="py-2 pr-3">Prodotto</th>
                  {dates.map((d, i) => <th key={d} scope="col" className="py-2 px-1 capitalize text-right">{shortDay(d, i)}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.product.id} className="border-t border-cream-dark align-top">
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <span className="font-bold">{r.product.name}</span>
                      {r.product.unit && <span className="text-anthracite-soft"> ({UNIT_LABEL[r.product.unit]})</span>}
                      {!r.product.isAvailable && <span className="block text-xs text-esempio-red">nascosto in vetrina</span>}
                    </th>
                    {r.product.unit ? r.plans.map((p, i) => {
                      const key = `${r.product.id}|${i}`;
                      const bad = parse(drafts[key] ?? '', r.product.unit!) === null;
                      return (
                        <td key={key} className="py-2 px-1 text-right">
                          <input inputMode="decimal" aria-label={`${r.product.name}, ${shortDay(dates[i], i)}, ${UNIT_LABEL[r.product.unit!]}`}
                            value={drafts[key] ?? ''} onChange={(e) => set(key, e.target.value)} placeholder="0"
                            aria-invalid={bad} className={`${cell} ${bad ? 'border-esempio-red' : ''}`} />
                          {p && p.reserved.online > 0 && (
                            <span className="block text-xs text-anthracite-soft">prenotati {fromBase(p.reserved.online, r.product.unit!)}</span>
                          )}
                        </td>
                      );
                    }) : (
                      <td colSpan={dates.length} className="py-2 px-1 text-xs text-anthracite-soft">Imposta l'unità (kg, etto, pz) nella scheda Prodotti.</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={saving || invalid || changes.length === 0} className="min-h-11 bg-accent text-white px-4 rounded-xl disabled:opacity-60">
              {saving ? 'Salvataggio…' : changes.length ? `Salva (${changes.length} modifiche)` : 'Salva'}
            </button>
            {dates.length > 1 && (
              <button type="button" onClick={copyFirst} className="min-h-11 px-4 rounded-xl border border-cream-dark">Copia oggi sugli altri giorni</button>
            )}
            {invalid && <span className="text-esempio-red text-sm">Controlla le caselle in rosso (i pezzi sono numeri interi).</span>}
          </div>
          <p className="text-xs text-anthracite-soft">Le quantità per negozio e telefono restano quelle della scheda "Disponibilità dettagliata".</p>
        </form>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-accent' : 'text-esempio-red'}>{msg.text}</p>}
    </section>
  );
};

export default OrdersHub;
