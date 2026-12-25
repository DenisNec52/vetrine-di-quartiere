import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Unit } from '../../lib/types';
import {
  CHANNEL_LABEL, UNIT_LABEL, allocationPreview, fromBase, isoDate, sharePercent, shiftDate, toBase,
  type Split, type StockItem, type StockPlan,
} from '../../lib/stock';

function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Errore, riprova.';
  const issues = (err.details as { issues?: { message: string }[] } | null)?.issues ?? [];
  if (err.status === 400 && issues.length) return issues.map((i) => i.message).join(' · ');
  return err.message || 'Errore, riprova.';
}

const dateLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });

// Disponibilità del giorno per canale. Il negozio prende sempre il resto (totale - telefono - online),
// così la somma torna sempre; la regola vera e i permessi li controlla l'API.
const StockManager: React.FC<{ storeId: string }> = ({ storeId }) => {
  const [date, setDate] = useState(() => isoDate(new Date()));
  const [items, setItems] = useState<StockItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Negozio e giorno dei dati mostrati: finché non coincidono con quelli scelti, si sta caricando.
  const key = `${storeId}|${date}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== key;
  // Cambia a ogni caricamento dal server: le righe ripartono dai dati nuovi (es. dopo "Copia dal giorno prima").
  const [version, setVersion] = useState(0);
  const [reload, setReload] = useState(0);

  // Una risposta arrivata tardi per un giorno già cambiato viene ignorata.
  useEffect(() => {
    let ignore = false;
    api.get<{ items: StockItem[] }>(`/api/v1/admin/stores/${storeId}/stock?date=${date}`)
      .then(({ items }) => { if (!ignore) { setItems(items); setError(null); } })
      .catch((err) => { if (!ignore) { setItems([]); setError(errorMessage(err)); } })
      .finally(() => { if (!ignore) { setVersion((v) => v + 1); setLoadedKey(`${storeId}|${date}`); } });
    return () => { ignore = true; };
  }, [storeId, date, reload]);

  const copyPrevious = async () => {
    setMessage(null);
    setError(null);
    try {
      const r = await api.post<{ copied: number; skipped: number }>(`/api/v1/admin/stores/${storeId}/stock/copy`, { from: shiftDate(date, -1), to: date });
      setMessage(r.copied || r.skipped
        ? `Copiati ${r.copied} prodotti dal giorno prima${r.skipped ? `, ${r.skipped} già impostati lasciati com'erano` : ''}.`
        : 'Il giorno prima non ha disponibilità da copiare.');
      setReload((n) => n + 1);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const replacePlan = (productId: string, plan: StockPlan | null) =>
    setItems((prev) => prev.map((i) => (i.product.id === productId ? { ...i, plan } : i)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="stock-date" className="block text-anthracite mb-1 font-bold">Giorno</label>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Giorno precedente" className="min-h-11 min-w-11 border border-cream-dark rounded-xl" onClick={() => setDate(shiftDate(date, -1))}>‹</button>
            <input id="stock-date" type="date" required value={date} onChange={(e) => e.target.value && setDate(e.target.value)}
              className="min-h-11 border border-cream-dark px-3 rounded-xl" />
            <button type="button" aria-label="Giorno successivo" className="min-h-11 min-w-11 border border-cream-dark rounded-xl" onClick={() => setDate(shiftDate(date, 1))}>›</button>
          </div>
        </div>
        <button type="button" className="min-h-11 border border-accent text-accent px-4 rounded-xl" onClick={copyPrevious}>
          Copia dal giorno prima
        </button>
      </div>
      <p className="text-anthracite-soft capitalize">{dateLabel(date)}</p>

      {error && <p role="alert" className="text-esempio-red">{error}</p>}
      {message && <p aria-live="polite" className="text-accent">{message}</p>}
      {loading && <p className="text-anthracite">Caricamento…</p>}
      {!loading && items.length === 0 && <p className="text-anthracite-soft">Nessun prodotto: aggiungili dalla scheda Prodotti.</p>}

      {/* Nascosto durante il caricamento: una riga del giorno precedente non deve poter salvare sul nuovo giorno. */}
      {!loading && <ul className="space-y-4">
        {items.map((item) => (
          <StockRow key={`${item.product.id}-${version}`} item={item} storeId={storeId} date={date}
            onChange={(plan) => replacePlan(item.product.id, plan)} />
        ))}
      </ul>}
    </div>
  );
};

type Draft = { mode: 'qty' | 'percent'; total: string; phone: string; online: string; phonePct: string; onlinePct: string };

function draftFrom(plan: StockPlan | null, unit: Unit): Draft {
  if (!plan) return { mode: 'qty', total: '', phone: '0', online: '0', phonePct: '0', onlinePct: '0' };
  return {
    mode: plan.mode,
    total: fromBase(plan.total, unit),
    phone: fromBase(plan.alloc.phone, unit),
    online: fromBase(plan.alloc.online, unit),
    phonePct: String(plan.percent?.phone ?? Math.round(sharePercent(plan.alloc.phone, plan.total))),
    onlinePct: String(plan.percent?.online ?? Math.round(sharePercent(plan.alloc.online, plan.total))),
  };
}

const pctValue = (s: string) => (/^\d{1,3}$/.test(s.trim()) ? Number(s) : null);

/** Calcola il corpo della richiesta e l'anteprima; restituisce un errore leggibile se i valori non tornano. */
function evaluate(d: Draft, unit: Unit): { body?: object; alloc?: Split; error?: string } {
  const total = toBase(d.total, unit);
  if (total === null) return { error: unit === 'pz' || unit === 'conf' ? 'Totale: numero intero di pezzi' : 'Totale non valido' };
  if (d.mode === 'qty') {
    const phone = toBase(d.phone, unit), online = toBase(d.online, unit);
    if (phone === null || online === null) return { error: 'Quantità per telefono o online non valida' };
    const shop = total - phone - online;
    if (shop < 0) return { error: 'Telefono + online superano il totale' };
    const alloc = { shop, phone, online };
    return { alloc, body: { mode: 'qty', total, alloc } };
  }
  const phone = pctValue(d.phonePct), online = pctValue(d.onlinePct);
  if (phone === null || online === null) return { error: 'Percentuali: numeri interi da 0 a 100' };
  const shop = 100 - phone - online;
  if (shop < 0) return { error: 'Telefono + online superano il 100%' };
  const percent = { shop, phone, online };
  return { alloc: allocationPreview(total, percent), body: { mode: 'percent', total, percent } };
}

const StockRow: React.FC<{ item: StockItem; storeId: string; date: string; onChange: (p: StockPlan | null) => void }> = ({ item, storeId, date, onChange }) => {
  const unit = item.plan?.unit ?? item.product.unit;
  const [draft, setDraft] = useState<Draft>(() => draftFrom(item.plan, unit ?? 'pz'));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const id = `stock-${item.product.id}`;

  if (!unit) {
    return (
      <li className="border border-cream-dark rounded-2xl p-4">
        <p className="font-bold">{item.product.name}</p>
        <p className="text-anthracite-soft text-sm">Imposta l'unità (kg, etto, pz o conf) nella scheda Prodotti per gestirne la disponibilità.</p>
      </li>
    );
  }
  const u = UNIT_LABEL[unit];
  const result = evaluate(draft, unit);
  const total = toBase(draft.total, unit) ?? 0;
  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setStatus(null); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result.body) return;
    setSaving(true);
    try {
      const { plan } = await api.put<{ plan: StockPlan }>(`/api/v1/admin/stores/${storeId}/stock/${item.product.id}/${date}`, result.body);
      onChange(plan);
      setStatus({ ok: true, text: 'Salvato' });
    } catch (err) {
      setStatus({ ok: false, text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Togliere la disponibilità di ${item.product.name} per questo giorno?`)) return;
    try {
      await api.del(`/api/v1/admin/stores/${storeId}/stock/${item.product.id}/${date}`);
      onChange(null);
    } catch (err) {
      setStatus({ ok: false, text: errorMessage(err) });
    }
  };

  const field = 'min-h-11 border border-cream-dark px-3 rounded-xl w-full';
  return (
    <li className="border border-cream-dark rounded-2xl p-4">
      <form onSubmit={save} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-bold">
            {item.product.name} <span className="font-normal text-anthracite-soft">({u})</span>
            {!item.product.isAvailable && <span className="ml-2 text-sm font-normal text-esempio-red">non disponibile in vetrina</span>}
          </p>
          <fieldset className="flex gap-3 text-sm">
            <legend className="sr-only">Modalità di ripartizione per {item.product.name}</legend>
            {(['qty', 'percent'] as const).map((m) => (
              <label key={m} className="flex items-center gap-1 cursor-pointer">
                <input type="radio" name={`${id}-mode`} checked={draft.mode === m} onChange={() => set({ mode: m })} />
                {m === 'qty' ? `In ${u}` : 'In percentuale'}
              </label>
            ))}
          </fieldset>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-total`} className="block text-sm text-anthracite mb-1">Totale del giorno ({u})</label>
            <input id={`${id}-total`} inputMode="decimal" required value={draft.total} onChange={(e) => set({ total: e.target.value })} className={field} />
          </div>
          {draft.mode === 'qty' ? (
            <>
              <div>
                <label htmlFor={`${id}-phone`} className="block text-sm text-anthracite mb-1">Per telefono ({u})</label>
                <input id={`${id}-phone`} inputMode="decimal" value={draft.phone} onChange={(e) => set({ phone: e.target.value })} className={field} />
              </div>
              <div>
                <label htmlFor={`${id}-online`} className="block text-sm text-anthracite mb-1">Online ({u})</label>
                <input id={`${id}-online`} inputMode="decimal" value={draft.online} onChange={(e) => set({ online: e.target.value })} className={field} />
              </div>
            </>
          ) : (
            <>
              <div>
                <label htmlFor={`${id}-phone-pct`} className="block text-sm text-anthracite mb-1">Per telefono (%)</label>
                <input id={`${id}-phone-pct`} inputMode="numeric" value={draft.phonePct} onChange={(e) => set({ phonePct: e.target.value })} className={field} />
              </div>
              <div>
                <label htmlFor={`${id}-online-pct`} className="block text-sm text-anthracite mb-1">Online (%)</label>
                <input id={`${id}-online-pct`} inputMode="numeric" value={draft.onlinePct} onChange={(e) => set({ onlinePct: e.target.value })} className={field} />
              </div>
            </>
          )}
        </div>

        {result.alloc ? (
          <p className="text-sm text-anthracite-soft flex flex-wrap gap-x-4">
            {(['shop', 'phone', 'online'] as const).map((c) => (
              <span key={c}>{CHANNEL_LABEL[c]}: <strong className="text-anthracite">{fromBase(result.alloc![c], unit)} {u}</strong> ({sharePercent(result.alloc![c], total)}%)</span>
            ))}
          </p>
        ) : draft.total !== '' && <p className="text-sm text-esempio-red">{result.error}</p>}

        {item.plan && (item.plan.reserved.phone > 0 || item.plan.reserved.online > 0) && (
          <p className="text-sm">Già prenotato: telefono {fromBase(item.plan.reserved.phone, unit)} {u}, online {fromBase(item.plan.reserved.online, unit)} {u}.</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!result.body || saving} className="min-h-11 bg-accent text-white px-4 rounded-xl disabled:opacity-60">
            {saving ? 'Salvataggio…' : item.plan ? 'Aggiorna' : 'Imposta'}
          </button>
          {item.plan && (
            <button type="button" onClick={remove} className="min-h-11 px-4 rounded-xl text-anthracite-soft hover:text-anthracite">Togli</button>
          )}
          {status && <span role={status.ok ? 'status' : 'alert'} className={status.ok ? 'text-accent' : 'text-esempio-red'}>{status.text}</span>}
        </div>
      </form>
    </li>
  );
};

export default StockManager;
