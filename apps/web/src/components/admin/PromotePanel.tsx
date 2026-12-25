import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import type { Store } from '../../lib/types'
import { orderPath, storePath } from '../../lib/routes'
import { QR_PARAM } from '../../lib/extras'

// "Fatti trovare": locandina con codice QR da stampare per la vetrina e il banco, link e messaggio
// pronti da condividere. Il QR porta alla vetrina con ?da=qr: nelle Statistiche si vede quanti arrivano da lì.

export default function PromotePanel({ store }: { store: Store }) {
  const origin = window.location.origin
  const storeUrl = `${origin}${storePath(store.slug)}`
  const qrUrl = `${storeUrl}?${QR_PARAM}=qr`
  const [qrSvg, setQrSvg] = useState<string | null>(null)
  const [qrPng, setQrPng] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    // Correzione d'errore "Q": il codice si legge anche se la locandina è un po' rovinata o al sole.
    const opts = { errorCorrectionLevel: 'Q' as const, margin: 1, color: { dark: '#2b2b2e', light: '#ffffff' } }
    Promise.all([QRCode.toString(qrUrl, { ...opts, type: 'svg' }), QRCode.toDataURL(qrUrl, { ...opts, width: 1024 })])
      .then(([svg, png]) => { if (active) { setQrSvg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`); setQrPng(png) } })
      .catch(() => { if (active) { setQrSvg(null); setQrPng(null) } })
    return () => { active = false }
  }, [qrUrl])

  const message = store.onlineOrders
    ? `Ciao! Su ${storeUrl} trovi i prodotti di ${store.name}, gli orari e puoi ordinare online e ritirare in negozio.`
    : `Ciao! Su ${storeUrl} trovi i prodotti di ${store.name}, i prezzi, gli orari e come raggiungerci.`
  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(null), 2000)
    } catch { /* appunti non disponibili */ }
  }
  const button = 'min-h-11 px-4 rounded-xl border border-cream-dark bg-white hover:bg-cream'

  return (
    <div className="space-y-10">
      <div>
        <h2 className="text-xl font-bold">Fatti trovare</h2>
        <p className="text-anthracite-soft">Porta in vetrina i clienti che passano davanti al negozio e quelli che ti cercano sul telefono.</p>
      </div>

      <section aria-labelledby="poster-title" className="space-y-4">
        <h3 id="poster-title" className="text-lg font-bold">Locandina con codice QR</h3>
        <p className="text-anthracite-soft">
          Stampala e attaccala in vetrina o sul banco: chi la inquadra con il telefono apre subito la tua vetrina.
          Nelle Statistiche vedi quante persone arrivano da qui.
        </p>

        {/* Anteprima: è anche ciò che si stampa (il resto della pagina si nasconde in stampa). */}
        <div className="print-area mx-auto max-w-md rounded-3xl border-2 border-anthracite/10 bg-white p-8 text-center shadow-sm">
          <p className="text-sm uppercase tracking-widest text-anthracite-soft">Inquadra con il telefono</p>
          <h4 className="mt-2 font-heading text-4xl text-anthracite leading-tight">{store.name}</h4>
          {store.theme.tagline && <p className="mt-2 text-lg text-anthracite-soft">{store.theme.tagline}</p>}
          {qrSvg ? (
            <img src={qrSvg} alt={`Codice QR per aprire la vetrina di ${store.name}`} width={320} height={320} className="mx-auto my-6 w-64 h-64 sm:w-80 sm:h-80" />
          ) : (
            <div className="mx-auto my-6 w-64 h-64 rounded-xl bg-cream-dark" aria-hidden="true" />
          )}
          <p className="text-xl font-semibold text-anthracite">
            {store.onlineOrders ? 'Prodotti, orari e ordini con ritiro in negozio' : 'Prodotti, prezzi, orari e contatti'}
          </p>
          <p className="mt-2 break-all text-sm text-anthracite-soft">{storeUrl.replace(/^https?:\/\//, '')}</p>
        </div>

        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => window.print()} disabled={!qrSvg}
            className="min-h-11 px-5 rounded-xl bg-accent text-white font-semibold disabled:opacity-60">Stampa la locandina</button>
          {qrPng && (
            <a href={qrPng} download={`qr-${store.slug}.png`} className={`${button} inline-flex items-center`}>Scarica solo il QR (immagine)</a>
          )}
        </div>
      </section>

      <section aria-labelledby="links-title" className="space-y-4">
        <h3 id="links-title" className="text-lg font-bold">Link da condividere</h3>
        <div className="space-y-3">
          {[
            { key: 'store', label: 'La tua vetrina', url: storeUrl },
            ...(store.onlineOrders ? [{ key: 'order', label: 'Ordina online (diretto al modulo)', url: `${origin}${orderPath(store.slug)}` }] : []),
          ].map((l) => (
            <div key={l.key} className="rounded-2xl border border-cream-dark bg-white p-4">
              <p className="text-sm text-anthracite-soft">{l.label}</p>
              <p className="font-mono text-sm break-all">{l.url}</p>
              <button type="button" onClick={() => copy(l.url, l.key)} className={`${button} mt-2`}>
                {copied === l.key ? 'Copiato ✓' : 'Copia link'}
              </button>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-cream-dark bg-white p-4 space-y-2">
          <p className="text-sm text-anthracite-soft">Messaggio pronto per clienti e gruppi del quartiere</p>
          <p className="italic">“{message}”</p>
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"
              className={`${button} inline-flex items-center`}>Invia su WhatsApp</a>
            <button type="button" onClick={() => copy(message, 'message')} className={button}>
              {copied === 'message' ? 'Copiato ✓' : 'Copia messaggio'}
            </button>
          </div>
        </div>
      </section>

      <section aria-labelledby="tips-title" className="space-y-3">
        <h3 id="tips-title" className="text-lg font-bold">Consigli per farti trovare</h3>
        <ul className="list-disc pl-6 space-y-2 text-anthracite">
          <li><strong>Scheda Google del negozio</strong> (Google Business Profile): metti il link della vetrina come “sito web”. È la cosa che porta più visite.</li>
          <li><strong>Instagram e Facebook</strong>: incolla il link nella biografia della pagina.</li>
          <li><strong>Recensioni</strong>: in “Offerte e chiusure” inserisci il link alle recensioni Google; in vetrina compare il pulsante per lasciarne una.</li>
          <li><strong>Offerta della settimana</strong>: aggiornala spesso e condividi il link quando cambia. Chi la vede ha un motivo per passare.</li>
          <li><strong>Foto</strong>: una bella copertina e le foto dei prodotti più venduti fanno la differenza, anche nell’anteprima su WhatsApp.</li>
        </ul>
      </section>
    </div>
  )
}
