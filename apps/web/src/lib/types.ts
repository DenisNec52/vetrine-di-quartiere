import type { AllergenId, FontPairId } from './catalog.js'

export type Role = 'admin' | 'shop_owner'
export type TimeSlot = { open: string; close: string }
export type DayHours = { day: number; slots: TimeSlot[] } // 0=domenica..6=sabato, slots vuoti = chiuso
export type Unit = 'kg' | 'etto' | 'pz' | 'conf'

export interface AuthUser { id: string; email: string; username: string | null; role: Role; storeId: string | null }

/** Riga dell'elenco utenti dell'admin (GET /admin/users). */
export interface UserRow {
  id: string; email: string; username: string | null; role: Role; isActive: boolean; createdAt: string
  store: { id: string; name: string; slug: string } | null
}

export interface ThemeSections { products: boolean; hours: boolean; map: boolean; contacts: boolean }
export interface StoreTheme {
  fontPair: FontPairId
  accentColor: string
  tagline: string | null
  about: string | null
  sections: ThemeSections
}

export interface Store {
  id: string; slug: string; name: string; description: string | null; address: string | null; phone: string | null
  latitude: number | null; longitude: number | null; openingHours: DayHours[]; heroImageUrl: string | null
  theme: StoreTheme; isActive?: boolean
  /** Solo nelle risposte dell'area riservata; li modifica solo l'admin. */
  modules?: { orders?: boolean; guides?: boolean }
  /** Solo nell'area riservata: impostazioni degli ordini online (le gestisce l'owner). */
  ordering?: Partial<OrderingSettings>
  /** Solo in vetrina: true se i clienti possono ordinare online. */
  onlineOrders?: boolean
  /** Chiusure straordinarie (in vetrina solo quelle future). */
  closures?: Closure[]
  /** Offerta della settimana (in vetrina solo se non scaduta). */
  offer?: StoreOffer | null
  /** Link alla scheda Google per le recensioni. */
  reviewUrl?: string | null
  /** Tipo di negozio (lo imposta l'admin): serve a Google per capire che attività è. */
  kind?: StoreKind | null
  /** Negozio inventato per mostrare il servizio. */
  demo?: boolean
}
export type StoreKind = 'macelleria' | 'panetteria' | 'frutta' | 'gastronomia' | 'altro'
export const STORE_KIND_LABEL: Record<StoreKind, string> = {
  macelleria: 'Macelleria', panetteria: 'Panetteria', frutta: 'Frutta e verdura', gastronomia: 'Gastronomia', altro: 'Altro',
}

/** Elenco pubblico dei negozi (home e sitemap): GET /public/directory. */
export interface DirectoryStore {
  slug: string; name: string; address: string | null; kind: StoreKind | null; heroImageUrl: string | null; demo?: boolean
  updatedAt: string | null
  products: { slug: string; updatedAt: string | null }[]
  guides: { slug: string; updatedAt: string | null }[]
}
export interface DirectoryResponse { stores: DirectoryStore[] }
export interface Closure { from: string; to: string; note: string | null }
export interface StoreOffer { title: string; text: string | null; priceText: string | null; validUntil: string | null }
export interface OrderingSettings {
  onlineEnabled: boolean; autoConfirm: boolean; slotMinutes: 15 | 30 | 60; cutoffMinutes: number; daysAhead: number
  privacyNotice: string | null
}
export interface Category { id: string; name: string; slug: string; sortOrder: number }

/** Prodotto come appare nella griglia pubblica. */
export interface Product {
  id: string; slug: string; categoryId: string | null; name: string; description: string | null
  allergens: AllergenId[]; pagePublished: boolean
  imageUrl: string | null; imageAlt: string | null; priceCents: number | null; unit: Unit | null
  isAvailable: boolean; sortOrder: number
}
/** Prodotto completo (pagina dedicata e area admin). */
export interface ProductDetail extends Product {
  ingredients: string | null; cookingTips: string | null
  /** Solo nell'area riservata: l'owner conferma che allergeni e ingredienti sono completi. */
  allergensVerified?: boolean
}

export type MeatType = 'bovino' | 'suino' | 'pollame' | 'agnello' | 'vitello'
export interface GuideTexts { intro: string; storage: string; cookingName: string; cookingText: string }
/** Guida alle carni come la vede l'area riservata. */
export interface Guide extends GuideTexts {
  id: string; categoryId: string; meatType: MeatType; recommendedProductIds: string[]
  imageUrl: string | null; published: boolean
}
export interface GuidesResponse { guides: Guide[]; templates: Record<MeatType, GuideTexts>; meatTypes: { id: MeatType; label: string }[] }
export type AllergenStatus = 'none' | 'some' | 'incomplete'
export interface PublicGuideResponse {
  store: Store; category: Pick<Category, 'id' | 'name' | 'slug'>
  guide: GuideTexts & { meatType: MeatType; imageUrl: string | null }
  products: Product[]; recommendedProductIds: string[]
  allergens: { status: AllergenStatus; allergens: AllergenId[] }
}

export interface PublicStoreResponse {
  store: Store; categories: Category[]; products: Product[]
  /** Guide alle carni pubblicate (link sotto la categoria). */
  guides?: { categoryId: string; meatType: MeatType }[]
}
export interface PublicProductResponse { store: Store; product: ProductDetail; category: Pick<Category, 'id' | 'name' | 'slug'> | null }
export type { AllergenId, FontPairId } from './catalog.js'
