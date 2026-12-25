import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { CHANNEL_LABEL, UNIT_LABEL, fromBase, isoDate, shiftDate, type StockSummary } from '../../lib/stock';

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`);
const grams = (g: number) => `${fromBase(g, 'kg')} kg`;

// Riepilogo del giorno: per ogni prodotto quota per canale, già prenotato, residuo e percentuale usata.
// Le prenotazioni arrivano dagli ordini telefonici (e, più avanti, online); gli annullati non contano.
const StockSummaryPanel: React.FC<{ storeId: string }> = ({ storeId }) => {
  const [date, setDate] = useState(() => isoDate(new Date()));
  const [data, setData] = useState<StockSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reload, setReload] = useState(0);

  // Una risposta arrivata tardi per un giorno già cambiato viene ignorata.
  useEffect(() => {
    let ignore = false;
    api.get<StockSummary>(`/api/v1/admin/stores/${storeId}/stock/summary?date=${date}`)
      .then((d) => { if (!ignore) { setData(d); setError(null); } })
      .catch((err) => { if (!ignore) { setData(null); setError(err instanceof ApiError ? err.message : 'Errore, riprova.'); } });
    return () => { ignore = true; };
  }, [storeId, date, reload]);
  const load = () => setReload((n) => n + 1);

  const cell = 'px-3 py-2 text-right whitespace-nowrap';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="summary-date" className="block text-anthracite mb-1 font-bold">Giorno</label>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Giorno precedente" className="min-h-11 min-w-11 border border-cream-dark rounded-xl" onClick={() => setDate(shiftDate(date, -1))}>‹</button>
            <input id="summary-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="min-h-11 border border-cream-dark px-3 rounded-xl" />
            <button type="button" aria-label="Giorno successivo" className="min-h-11 min-w-11 border border-cream-dark rounded-xl" onClick={() => setDate(shiftDate(date, 1))}>›</button>
          </div>
        </div>
        <button type="button" onClick={load} className="min-h-11 px-4 rounded-xl border border-cream-dark">Aggiorna</button>
      </div>

      {error && <p role="alert" className="text-esempio-red">{error}</p>}

      {data && (
        <>
          <p className="text-sm">
            Ordini del giorno: {(['phone', 'online'] as const).map((c) => {
              const o = data.orders[c];
              return <span key={c} className="mr-4">{CHANNEL_LABEL[c]}: <strong>{o.active}</strong> da preparare, {o.pickedUp} ritirati, {o.cancelled} annullati</span>;
            })}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['g', 'pz'] as const).filter((b) => data.totals[b].total > 0).map((b) => {
              const t = data.totals[b];
              const show = (n: number) => (b === 'g' ? grams(n) : `${n} pz`);
              return (
                <div key={b} className="border border-cream-dark rounded-2xl p-4">
                  <p className="font-bold mb-2">{b === 'g' ? 'Prodotti a peso' : 'Prodotti a pezzi'}: {show(t.total)}</p>
                  <ul className="text-sm space-y-1">
                    <li>{CHANNEL_LABEL.shop}: {show(t.alloc.shop)}</li>
                    <li>{CHANNEL_LABEL.phone}: {show(t.reserved.phone)} prenotati su {show(t.alloc.phone)}</li>
                    <li>{CHANNEL_LABEL.online}: {show(t.reserved.online)} prenotati su {show(t.alloc.online)}</li>
                  </ul>
                </div>
              );
            })}
          </div>

          {data.rows.length === 0 ? (
            <p className="text-anthracite-soft">Nessuna disponibilità impostata per questo giorno: usa la scheda Disponibilità.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <caption className="sr-only">Disponibilità e prenotazioni per canale</caption>
                <thead>
                  <tr className="border-b border-cream-dark text-anthracite-soft">
                    <th scope="col" className="px-3 py-2 text-left">Prodotto</th>
                    <th scope="col" className={cell}>Totale</th>
                    <th scope="col" className={cell}>In negozio</th>
                    <th scope="col" className={cell}>Telefono (prenotato / quota)</th>
                    <th scope="col" className={cell}>Online (prenotato / quota)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => {
                    const q = (n: number) => `${fromBase(n, r.unit)} ${UNIT_LABEL[r.unit]}`;
                    const c = r.channels;
                    return (
                      <tr key={r.productId} className="border-b border-cream-dark last:border-0">
                        <th scope="row" className="px-3 py-2 text-left font-bold">{r.name}</th>
                        <td className={cell}>{q(r.total)}</td>
                        <td className={cell}>{q(c.shop.alloc)} <span className="text-anthracite-soft">({pct(c.shop.sharePercent)})</span></td>
                        <td className={cell}>{q(c.phone.reserved ?? 0)} / {q(c.phone.alloc)} <span className="text-anthracite-soft">({pct(c.phone.usedPercent)})</span></td>
                        <td className={cell}>{q(c.online.reserved ?? 0)} / {q(c.online.alloc)} <span className="text-anthracite-soft">({pct(c.online.usedPercent)})</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data.productsWithoutPlan > 0 && (
            <p className="text-sm text-anthracite-soft">{data.productsWithoutPlan} prodotti senza disponibilità per questo giorno.</p>
          )}
        </>
      )}
    </div>
  );
};

export default StockSummaryPanel;
