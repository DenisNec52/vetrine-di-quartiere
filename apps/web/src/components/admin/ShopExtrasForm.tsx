import { useState } from 'react'
import { api, ApiError } from '../../lib/api'
import type { Closure, Store, StoreOffer } from '../../lib/types'

// Impostazioni rapide della vetrina per l'owner: offerta della settimana, chiusure e ferie, link alle recensioni.

interface Props { store: Store; onSaved(store: Store): void }

const input = 'w-full bg-white border border-cream-dark rounded-xl px-4 py-2.5'

export default function ShopExtrasForm({ store, onSaved }: Props) {
  const [offerOn, setOfferOn] = useState(!!store.offer)
  const [offer, setOffer] = useState<StoreOffer>(store.offer ?? { title: '', text: null, priceText: null, validUntil: null })
  const [closures, setClosures] = useState<Closure[]>(store.closures ?? [])
  const [reviewUrl, setReviewUrl] = useState(store.reviewUrl ?? '')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const setClosure = (i: number, patch: Partial<Closure>) => setClosures(closures.map((c, j) => (j === i ? { ...c, ...patch } : c)))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true); setMessage(null)
    try {
      const res = await api.patch<{ store: Store }>(`/api/v1/admin/stores/${store.id}`, {
        offer: offerOn ? { title: offer.title, text: offer.text || null, priceText: offer.priceText || null, validUntil: offer.validUntil || null } : null,
        closures: closures.map((c) => ({ from: c.from, to: c.to || c.from, note: c.note || null })),
        reviewUrl: reviewUrl.trim() || null,
      })
      onSaved(res.store)
      setMessage({ ok: true, text: 'Salvato: la vetrina è aggiornata.' })
    } catch (err) {
      const issues = err instanceof ApiError ? (err.details as { issues?: { message: string }[] } | undefined)?.issues : undefined
      setMessage({ ok: false, text: issues?.[0]?.message ?? (err instanceof ApiError ? err.message : 'Salvataggio non riuscito') })
    } finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} className="space-y-8">
      <section className="space-y-3" aria-labelledby="offer-title">
        <h3 id="offer-title" className="text-xl font-bold">Offerta o piatto della settimana</h3>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={offerOn} onChange={(e) => setOfferOn(e.target.checked)} className="h-5 w-5" />
          <span>Mostra un'offerta in cima alla vetrina</span>
        </label>
        {offerOn && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2"><span className="block text-sm font-bold mb-1">Titolo</span>
              <input className={input} required maxLength={80} value={offer.title} placeholder="Arrosto di vitello"
                onChange={(e) => setOffer({ ...offer, title: e.target.value })} /></label>
            <label><span className="block text-sm font-bold mb-1">Prezzo (facoltativo)</span>
              <input className={input} maxLength={40} value={offer.priceText ?? ''} placeholder="18 €/kg"
                onChange={(e) => setOffer({ ...offer, priceText: e.target.value })} /></label>
            <label><span className="block text-sm font-bold mb-1">Valida fino a (compreso)</span>
              <input className={input} type="date" value={offer.validUntil ?? ''}
                onChange={(e) => setOffer({ ...offer, validUntil: e.target.value || null })} /></label>
            <label className="sm:col-span-2"><span className="block text-sm font-bold mb-1">Descrizione (facoltativa)</span>
              <textarea className={input} rows={2} maxLength={300} value={offer.text ?? ''}
                onChange={(e) => setOffer({ ...offer, text: e.target.value })} /></label>
            <p className="sm:col-span-2 text-sm text-anthracite-soft">Dopo la data indicata l'offerta sparisce da sola.</p>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="closures-title">
        <h3 id="closures-title" className="text-xl font-bold">Chiusure straordinarie e ferie</h3>
        <p className="text-sm text-anthracite-soft">Compaiono in vetrina e in quei giorni non si possono fare ordini online.</p>
        {closures.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto] items-end rounded-xl border border-cream-dark p-3">
            <label><span className="block text-sm font-bold mb-1">Dal</span>
              <input className={input} type="date" required value={c.from} onChange={(e) => setClosure(i, { from: e.target.value })} /></label>
            <label><span className="block text-sm font-bold mb-1">Al (compreso)</span>
              <input className={input} type="date" required value={c.to} min={c.from} onChange={(e) => setClosure(i, { to: e.target.value })} /></label>
            <label><span className="block text-sm font-bold mb-1">Nota (facoltativa)</span>
              <input className={input} maxLength={120} value={c.note ?? ''} placeholder="Ferie estive"
                onChange={(e) => setClosure(i, { note: e.target.value })} /></label>
            <button type="button" onClick={() => setClosures(closures.filter((_, j) => j !== i))}
              className="min-h-11 px-3 text-red-700 font-bold cursor-pointer">Togli</button>
          </div>
        ))}
        {closures.length < 30 && (
          <button type="button" onClick={() => setClosures([...closures, { from: '', to: '', note: null }])}
            className="min-h-11 px-5 rounded-full border border-anthracite font-bold cursor-pointer">+ Aggiungi chiusura</button>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="review-title">
        <h3 id="review-title" className="text-xl font-bold">Recensioni Google</h3>
        <label className="block"><span className="block text-sm font-bold mb-1">Link alla scheda Google del negozio</span>
          <input className={input} type="url" maxLength={500} value={reviewUrl} placeholder="https://g.page/r/.../review"
            onChange={(e) => setReviewUrl(e.target.value)} /></label>
        <p className="text-sm text-anthracite-soft">
          Lo trovi su Google Maps: apri la scheda del negozio → "Chiedi recensioni" → copia il link. In vetrina comparirà il pulsante "Lascia una recensione".
        </p>
      </section>

      {message && <p role="status" className={message.ok ? 'text-green-800' : 'text-red-700'}>{message.text}</p>}
      <button type="submit" disabled={saving} className="min-h-11 px-8 rounded-full bg-esempio-red text-white font-semibold disabled:opacity-60 cursor-pointer">
        {saving ? 'Salvataggio…' : 'Salva'}
      </button>
    </form>
  )
}
