import type { Store } from '../../lib/types'
import { closureLabel, longDate } from '../../lib/extras'

// In cima alla vetrina: chiusure straordinarie in arrivo e offerta della settimana (se l'owner le ha messe).
export default function StoreNotices({ store }: { store: Store }) {
  const closures = (store.closures ?? []).slice(0, 3)
  const offer = store.offer
  if (!closures.length && !offer) return null
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-8 space-y-4">
      {closures.length > 0 && (
        <section role="note" aria-label="Chiusure" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
          <h2 className="font-bold text-lg mb-1">Giorni di chiusura</h2>
          <ul className="space-y-1">
            {closures.map((c) => (
              <li key={`${c.from}-${c.to}`}>
                Chiuso {closureLabel(c.from, c.to)}{c.note ? ` – ${c.note}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
      {offer && (
        <section aria-label="Offerta" className="rounded-3xl bg-accent text-white p-6 sm:p-8 shadow-sm">
          <p className="text-sm font-bold uppercase tracking-widest opacity-90">Offerta</p>
          <h2 className="font-heading text-3xl sm:text-4xl mt-1">{offer.title}</h2>
          {offer.priceText && <p className="text-2xl font-bold mt-2">{offer.priceText}</p>}
          {offer.text && <p className="text-lg mt-2 opacity-95">{offer.text}</p>}
          {offer.validUntil && <p className="text-sm mt-3 opacity-90">Valida fino a {longDate(offer.validUntil)}</p>}
        </section>
      )}
    </div>
  )
}
