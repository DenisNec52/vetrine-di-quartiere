import type { Store, Unit } from './types.js'

const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })

/** null se il prezzo non è impostato: la UI mostra "Prezzo in negozio" (mai prezzi inventati). */
export function formatPrice(priceCents: number | null, unit: Unit | null): string | null {
  if (priceCents === null) return null
  const price = eur.format(priceCents / 100)
  return unit ? `${price} / ${unit}` : price
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^+\d]/g, '')}`
}

export function mapsHref(store: Pick<Store, 'latitude' | 'longitude' | 'address' | 'name'>): string {
  const query = Number.isFinite(store.latitude) && Number.isFinite(store.longitude)
    ? `${store.latitude},${store.longitude}`
    : `${store.name} ${store.address ?? ''}`.trim()
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

/** "2026-12-24" => "giovedì 24 dicembre". */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/** "dal 10 al 20 agosto" / "il 24 dicembre". */
export function closureLabel(from: string, to: string): string {
  return from === to ? `${longDate(from)}` : `da ${longDate(from)} a ${longDate(to)}`
}
