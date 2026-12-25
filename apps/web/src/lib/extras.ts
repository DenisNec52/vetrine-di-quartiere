import { api } from './api.js'
export { closureLabel, longDate } from './format.js'

// Funzioni piccole della vetrina: date leggibili, visite (statistiche) e avvisi dei nuovi ordini.

/** Parametro dei link stampati sulla locandina: /negozio/<slug>?da=qr. */
export const QR_PARAM = 'da'

/**
 * Vero se la pagina è stata aperta dal codice QR. Il parametro si toglie subito dall'indirizzo:
 * chi poi condivide il link non fa contare come "QR" anche le visite degli altri.
 */
function takeQrSource(): boolean {
  if (typeof window === 'undefined') return false
  const url = new URL(window.location.href)
  if (url.searchParams.get(QR_PARAM) !== 'qr') return false
  url.searchParams.delete(QR_PARAM)
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  return true
}

/** Conta una visita (statistiche anonime). Mai bloccante: se fallisce non succede nulla. */
export function trackVisit(slug: string, page: 'store' | 'product' | 'guide' | 'order', productSlug?: string) {
  const source = takeQrSource() ? { source: 'qr' } : {}
  api.post(`/api/v1/public/stores/${encodeURIComponent(slug)}/visit`, { page, ...(productSlug ? { productSlug } : {}), ...source })
    .catch(() => { /* le statistiche non sono essenziali */ })
}

export type ClickAction = 'call' | 'directions' | 'order' | 'share' | 'review'

/** Conta il tocco di un pulsante (Chiama, Come arrivare...). Non blocca mai il link. */
export function trackClick(slug: string, action: ClickAction) {
  api.post(`/api/v1/public/stores/${encodeURIComponent(slug)}/click`, { action })
    .catch(() => { /* le statistiche non sono essenziali */ })
}

/** Breve "din" con Web Audio (nessun file audio da scaricare). */
export function playChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    for (const [i, freq] of [880, 1320].entries()) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.18)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.35)
      osc.connect(gain).connect(ctx.destination)
      osc.start(ctx.currentTime + i * 0.18)
      osc.stop(ctx.currentTime + i * 0.18 + 0.4)
    }
    window.setTimeout(() => { void ctx.close() }, 1000)
  } catch { /* audio non disponibile */ }
}

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window

/** Notifica del browser (solo se l'owner l'ha permessa). */
export function notifyNewOrders(count: number) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  try {
    new Notification('Nuovo ordine online', {
      body: count === 1 ? 'C\'è 1 ordine da confermare.' : `Ci sono ${count} ordini da confermare.`,
      tag: 'nuovi-ordini',
    })
  } catch { /* alcuni browser mobili accettano notifiche solo dal service worker */ }
}
