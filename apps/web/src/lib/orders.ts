import type { Unit } from './types'

// Ordini (ritiro in negozio, pagamento al banco, prezzo indicativo). Quantità in unità base come in stock.ts.

export type OrderStatus = 'received' | 'confirmed' | 'ready' | 'picked_up' | 'cancelled'
export type OrderChannel = 'phone' | 'online'

export interface OrderLine {
  productId: string; name: string; unit: Unit; priceCents: number | null
  quantity: number; reserved: number; estimateCents: number | null
}
export interface Order {
  id: string; code: string; channel: OrderChannel; status: OrderStatus
  history: { status: OrderStatus; at: string; by: string | null }[]
  customer: {
    name: string; firstName: string | null; lastName: string | null; phone: string | null; note: string | null
    wantsAccount?: boolean; email: string | null
  }
  pickupDate: string; pickupTime: string | null
  lines: OrderLine[]; estimatedTotalCents: number | null; hasUnpricedLines: boolean; overQuota: boolean
  createdAt: string; anonymizedAt: string | null; editedAt?: string | null
}
export interface Shortage { productId: string; name: string; requested: number; available: number | null }

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Ricevuto', confirmed: 'Confermato', ready: 'Pronto', picked_up: 'Ritirato', cancelled: 'Annullato',
}
export const CHANNEL_LABEL: Record<OrderChannel, string> = { phone: 'Telefono', online: 'Online' }

/** Stessa tabella dell'API: azioni proposte per ogni stato (l'API resta l'unica a decidere). */
export const NEXT_ACTIONS: Record<OrderStatus, { to: OrderStatus; label: string }[]> = {
  received: [{ to: 'confirmed', label: 'Conferma' }, { to: 'cancelled', label: 'Annulla' }],
  confirmed: [{ to: 'ready', label: 'Pronto' }, { to: 'picked_up', label: 'Ritirato' }, { to: 'cancelled', label: 'Annulla' }],
  ready: [{ to: 'picked_up', label: 'Ritirato' }, { to: 'confirmed', label: 'Non ancora pronto' }, { to: 'cancelled', label: 'Annulla' }],
  picked_up: [],
  cancelled: [],
}

/** Stati in cui l'ordine si può ancora modificare (stessa regola dell'API). */
export const EDITABLE: OrderStatus[] = ['received', 'confirmed', 'ready']

export const euro =(cents: number) => (cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })
