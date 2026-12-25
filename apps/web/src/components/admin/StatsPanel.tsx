import { useEffect, useState } from 'react'
import { api, ApiError } from '../../lib/api'
import { longDate } from '../../lib/extras'

// Statistiche semplici degli ultimi 30 giorni: visite alla vetrina, prodotti più visti, ordini.
// Dati anonimi: nessun cookie, nessun dato personale (si contano solo le pagine aperte).

interface StatsDay { date: string; visits: number; views: number; guideViews: number; onlineOrders?: number; phoneOrders?: number }
type ClickAction = 'call' | 'directions' | 'order' | 'share' | 'review'
interface Stats {
  from: string; to: string; days: StatsDay[]; topProducts: { id: string; name: string; views: number }[]; ordersModule: boolean
  clicks?: Record<ClickAction, number>; qrVisits?: number
}

// Cosa fanno i clienti in vetrina: ogni persona conta una volta al giorno per pulsante.
const CLICK_LABEL: Record<ClickAction, string> = {
  call: 'Hanno toccato "Chiama"', directions: 'Hanno cercato la strada', order: 'Hanno aperto "Ordina"',
  share: 'Hanno condiviso la vetrina', review: 'Sono andati alle recensioni',
}

const sum = (days: StatsDay[], k: keyof StatsDay) => days.reduce((n, d) => n + (Number(d[k]) || 0), 0)

export default function StatsPanel({ storeId }: { storeId: string }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    api.get<Stats>(`/api/v1/admin/stores/${storeId}/stats?days=30`)
      .then((s) => { if (!ignore) setStats(s) })
      .catch((e) => { if (!ignore) setError(e instanceof ApiError ? e.message : 'Errore di caricamento') })
    return () => { ignore = true }
  }, [storeId])

  if (error) return <p role="alert" className="text-red-700">{error}</p>
  if (!stats) return <p>Caricamento…</p>

  const last7 = stats.days.slice(-7)
  const rows = [...stats.days].reverse().filter((d) => d.views || d.onlineOrders || d.phoneOrders)

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold">Statistiche</h2>
        <p className="text-anthracite-soft">
          Dal {longDate(stats.from)} a oggi. "Visitatori" conta una persona una sola volta al giorno; non si usano cookie né dati personali.
        </p>
      </div>

      <dl className="grid gap-4 sm:grid-cols-3">
        {[
          ['Visitatori (30 giorni)', sum(stats.days, 'visits')],
          ['Visitatori (ultimi 7 giorni)', sum(last7, 'visits')],
          ['Pagine aperte (30 giorni)', sum(stats.days, 'views')],
          ...(stats.ordersModule ? [
            ['Ordini online (30 giorni)', sum(stats.days, 'onlineOrders')],
            ['Ordini telefonici (30 giorni)', sum(stats.days, 'phoneOrders')],
          ] : []),
          ['Aperture delle guide', sum(stats.days, 'guideViews')],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-cream-dark bg-white p-4">
            <dt className="text-sm text-anthracite-soft">{label}</dt>
            <dd className="text-3xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>

      {stats.clicks && (
        <section>
          <h3 className="text-lg font-bold mb-1">Cosa fanno i clienti in vetrina (30 giorni)</h3>
          <p className="text-sm text-anthracite-soft mb-3">Persone diverse al giorno che hanno toccato ogni pulsante: sono i clienti più vicini a venire in negozio.</p>
          <dl className="grid gap-4 sm:grid-cols-3">
            {(Object.keys(CLICK_LABEL) as ClickAction[])
              .filter((a) => a !== 'order' || stats.ordersModule)
              .map((a) => (
                <div key={a} className="rounded-2xl border border-cream-dark bg-white p-4">
                  <dt className="text-sm text-anthracite-soft">{CLICK_LABEL[a]}</dt>
                  <dd className="text-3xl font-bold">{stats.clicks![a] ?? 0}</dd>
                </div>
              ))}
            <div className="rounded-2xl border border-cream-dark bg-white p-4">
              <dt className="text-sm text-anthracite-soft">Arrivati dal codice QR della locandina</dt>
              <dd className="text-3xl font-bold">{stats.qrVisits ?? 0}</dd>
            </div>
          </dl>
        </section>
      )}

      <section>
        <h3 className="text-lg font-bold mb-2">Prodotti più visti</h3>
        {stats.topProducts.length === 0 ? <p className="text-anthracite-soft">Ancora nessuna pagina prodotto aperta.</p> : (
          <ol className="list-decimal pl-6 space-y-1">
            {stats.topProducts.map((p) => <li key={p.id}>{p.name} – {p.views} {p.views === 1 ? 'visita' : 'visite'}</li>)}
          </ol>
        )}
      </section>

      <section>
        <h3 className="text-lg font-bold mb-2">Giorno per giorno</h3>
        {rows.length === 0 ? <p className="text-anthracite-soft">Nessuna visita registrata finora.</p> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b border-cream-dark">
                  <th className="py-2 pr-4">Giorno</th><th className="py-2 pr-4 text-right">Visitatori</th><th className="py-2 pr-4 text-right">Pagine</th>
                  {stats.ordersModule && <><th className="py-2 pr-4 text-right">Ordini online</th><th className="py-2 text-right">Ordini telefono</th></>}
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.date} className="border-b border-cream-dark/60">
                    <td className="py-2 pr-4">{longDate(d.date)}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{d.visits}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{d.views}</td>
                    {stats.ordersModule && <><td className="py-2 pr-4 text-right tabular-nums">{d.onlineOrders ?? 0}</td><td className="py-2 text-right tabular-nums">{d.phoneOrders ?? 0}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
