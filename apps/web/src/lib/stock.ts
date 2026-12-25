import type { Unit } from './types'

// Disponibilità per canale. L'API lavora in unità base intere (grammi per kg/etto, pezzi per pz/conf);
// qui si converte da/verso quello che l'owner scrive (kg, etti, pezzi). Il calcolo vero resta lato server:
// allocationPreview serve solo a mostrare l'anteprima mentre si digita (stessa regola dell'API).

export type Channel = 'shop' | 'phone' | 'online'
export type Split = Record<Channel, number>
export const CHANNELS: Channel[] = ['shop', 'phone', 'online']
export const CHANNEL_LABEL: Record<Channel, string> = { shop: 'In negozio', phone: 'Telefono', online: 'Online' }

export interface StockPlan {
  id: string; productId: string; date: string; unit: Unit; baseUnit: 'g' | 'pz'
  total: number; mode: 'qty' | 'percent'; percent: Split | null; alloc: Split
  reserved: { phone: number; online: number }
}
export interface StockItem { product: { id: string; name: string; unit: Unit | null; isAvailable: boolean }; plan: StockPlan | null }

export interface SummaryChannel { alloc: number; reserved?: number; remaining?: number; usedPercent?: number | null; sharePercent?: number | null }
export interface SummaryRow {
  productId: string; name: string; unit: Unit; baseUnit: 'g' | 'pz'; total: number
  channels: { shop: SummaryChannel; phone: SummaryChannel; online: SummaryChannel }
}
export interface StockSummary {
  date: string; rows: SummaryRow[]; productsWithoutPlan: number
  orders: Record<'phone' | 'online', { active: number; pickedUp: number; cancelled: number }>
  totals: Record<'g' | 'pz', { total: number; alloc: Split; reserved: { phone: number; online: number } }>
}

const FACTOR: Record<Unit, number> = { kg: 1000, etto: 100, pz: 1, conf: 1 }
export const UNIT_LABEL: Record<Unit, string> = { kg: 'kg', etto: 'etti', pz: 'pz', conf: 'conf.' }

/** "1,5" o "1.5" kg => 1500 g. null se non è un numero valido o non è intero in unità base. */
export function toBase(input: string, unit: Unit): number | null {
  const s = input.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const base = Number(s) * FACTOR[unit]
  const rounded = Math.round(base)
  // pz/conf: niente decimali; kg/etto: al massimo al grammo.
  return Math.abs(base - rounded) < 1e-6 ? rounded : null
}

/** 1500 g in kg => "1,5" (virgola italiana, niente zeri inutili). */
export function fromBase(value: number, unit: Unit): string {
  const n = value / FACTOR[unit]
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace('.', ',')
}

/** Stessa regola dell'API: telefono e online per difetto, il resto al negozio. */
export function allocationPreview(total: number, percent: Split): Split {
  const phone = Math.floor((total * percent.phone) / 100)
  const online = Math.floor((total * percent.online) / 100)
  return { shop: total - phone - online, phone, online }
}

export const sharePercent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0)

/** Data locale (ora italiana nel browser dell'owner) nel formato YYYY-MM-DD. */
export function isoDate(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
export function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return isoDate(new Date(y, m - 1, d + days))
}

/**
 * Pagina Ordini: l'owner cambia solo la quota online. Negozio e telefono restano com'erano e il totale
 * diventa la somma (salvato "in quantità", anche se prima era in percentuale). Senza piano: tutto online.
 */
export function onlineQuotaBody(plan: Pick<StockPlan, 'alloc'> | null, online: number) {
  const shop = plan?.alloc.shop ?? 0
  const phone = plan?.alloc.phone ?? 0
  return { mode: 'qty' as const, total: shop + phone + online, alloc: { shop, phone, online } }
}
