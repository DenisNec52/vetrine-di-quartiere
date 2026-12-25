import { ALLERGENS, ALLERGEN_DISCLAIMER } from '../lib/catalog.js'
import { closureLabel, formatPrice } from '../lib/format.js'
import { SOCIAL_IMAGE, cdnImage } from '../lib/image.js'
import { guidePath, orderPath, productPath, storePath } from '../lib/routes.js'
import type {
  DayHours, DirectoryResponse, PublicGuideResponse, PublicProductResponse, PublicStoreResponse, Store, StoreKind, Unit,
} from '../lib/types.js'

// Pagine pubbliche leggibili senza JavaScript (Google, WhatsApp, Facebook): il middleware di Vercel
// mette in index.html titolo, descrizione, anteprima e un contenuto in solo testo dentro #root.
// React usa createRoot (non hydrateRoot): al primo render sostituisce quel contenuto, nessun confronto.
// Qui anche sitemap.xml e robots.txt. Solo funzioni pure, testabili senza rete.

export const SITE_NAME = 'Vetrine di quartiere'

export type SeoRoute =
  | { kind: 'home' }
  | { kind: 'store'; slug: string }
  | { kind: 'product'; slug: string; productSlug: string }
  | { kind: 'order'; slug: string }
  | { kind: 'guide'; slug: string; categorySlug: string }

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Solo la home e le pagine pubbliche della vetrina; login e tutto il resto => null (pagina normale). */
export function parseSeoPath(pathname: string): SeoRoute | null {
  if (pathname === '/' || pathname === '') return { kind: 'home' }
  const parts = pathname.replace(/\/+$/, '').split('/').slice(1)
  if (parts[0] !== 'negozio' || !parts[1] || !SEGMENT.test(parts[1])) return null
  const slug = parts[1]
  if (parts.length === 2) return { kind: 'store', slug }
  if (parts.length === 3 && parts[2] === 'ordina') return { kind: 'order', slug }
  if (parts.length === 4 && parts[2] === 'prodotti' && SEGMENT.test(parts[3])) return { kind: 'product', slug, productSlug: parts[3] }
  if (parts.length === 4 && parts[2] === 'carni' && SEGMENT.test(parts[3])) return { kind: 'guide', slug, categorySlug: parts[3] }
  return null
}

/** Endpoint dell'API pubblica con i dati della pagina. */
export function apiPathFor(route: SeoRoute): string {
  if (route.kind === 'home') return '/api/v1/public/directory'
  const base = `/api/v1/public/stores/${route.slug}`
  if (route.kind === 'product') return `${base}/products/${route.productSlug}`
  if (route.kind === 'guide') return `${base}/guides/${route.categorySlug}`
  return base
}

export interface SeoPage {
  title: string
  description: string
  url: string
  image: string | null
  imageAlt?: string
  type: 'website' | 'product' | 'business.business'
  noindex?: boolean
  /** HTML già sicuro (testi passati da esc) da mettere dentro #root. */
  body: string
  /** Uno o più blocchi di dati strutturati (schema.org). */
  jsonLd?: object | object[]
}

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Testo su una riga, al massimo `max` caratteri, tagliato su una parola. */
export function summary(text: string, max = 160): string {
  const s = text.replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const cut = s.slice(0, max - 1)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : cut.length)}…`
}

// Solo immagini del nostro CDN come anteprima (gli URL arrivano dal database).
const safeImage = (u: string | null | undefined) => (u && u.startsWith('https://res.cloudinary.com/') ? u : null)
const paragraphs = (text: string | null) =>
  (text ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')

// ---------- Dati strutturati (schema.org) ----------

/** Tipo schema.org più preciso per ogni tipo di negozio: aiuta Google a mostrarlo nelle ricerche giuste. */
const SCHEMA_TYPE: Record<StoreKind, string> = {
  macelleria: 'ButcherShop', panetteria: 'Bakery', frutta: 'GroceryStore', gastronomia: 'Store', altro: 'Store',
}
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Orari settimanali nel formato di Google: una voce per fascia, i giorni con gli stessi orari insieme. */
export function openingHoursSpec(hours: DayHours[]) {
  const bySlot = new Map<string, string[]>()
  for (const d of [...hours].sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7))) {
    for (const s of d.slots) {
      if (!/^\d\d:\d\d$/.test(s.open) || !/^\d\d:\d\d$/.test(s.close) || !DAY_NAMES[d.day]) continue
      const key = `${s.open}-${s.close}`
      bySlot.set(key, [...(bySlot.get(key) ?? []), DAY_NAMES[d.day]])
    }
  }
  return [...bySlot].map(([key, days]) => {
    const [opens, closes] = key.split('-')
    return { '@type': 'OpeningHoursSpecification', dayOfWeek: days, opens, closes }
  })
}

function businessLd(store: Store, url: string) {
  const image = safeImage(store.heroImageUrl)
  const hours = openingHoursSpec(store.openingHours ?? [])
  return {
    '@context': 'https://schema.org',
    '@type': SCHEMA_TYPE[store.kind ?? 'altro'] ?? 'Store',
    '@id': `${url}#negozio`,
    name: store.name,
    url,
    ...(store.description ? { description: summary(store.description, 300) } : {}),
    ...(store.address ? { address: store.address } : {}),
    ...(store.phone ? { telephone: store.phone } : {}),
    ...(image ? { image: cdnImage(image, { w: 1200 }) } : {}),
    ...(store.latitude !== null && store.longitude !== null
      ? { geo: { '@type': 'GeoCoordinates', latitude: store.latitude, longitude: store.longitude } } : {}),
    ...(hours.length ? { openingHoursSpecification: hours } : {}),
    currenciesAccepted: 'EUR',
    paymentAccepted: 'Contanti, carte',
    ...(store.onlineOrders ? { potentialAction: { '@type': 'OrderAction', target: url.replace(/\/?$/, '/ordina') } } : {}),
  }
}

/** Percorso di navigazione (Home › Negozio › Pagina), mostrato da Google sotto il titolo. */
function breadcrumbLd(items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  }
}

// Codici UN/CEFACT dell'unità di prezzo: al kg, all'etto, al pezzo.
const UNIT_CODE: Record<Unit, string> = { kg: 'KGM', etto: 'HGM', pz: 'H87', conf: 'H87' }

// ---------- Pagine ----------

export function storePage(data: PublicStoreResponse, origin: string): SeoPage {
  const { store, categories, products } = data
  const url = `${origin}${storePath(store.slug)}`
  const place = store.address ? ` – ${store.address}` : ''
  const description = summary(store.description || `${store.name}${place}. Prodotti, orari e contatti.`)
  const visible = products.filter((p) => p.isAvailable)
  const groups = [
    ...categories.map((c) => ({ name: c.name, items: visible.filter((p) => p.categoryId === c.id) })),
    { name: 'Altri prodotti', items: visible.filter((p) => !p.categoryId || !categories.some((c) => c.id === p.categoryId)) },
  ].filter((g) => g.items.length)
  const item = (p: (typeof products)[number]) => {
    const price = formatPrice(p.priceCents, p.unit)
    const name = p.pagePublished ? `<a href="${esc(productPath(store.slug, p.slug))}">${esc(p.name)}</a>` : esc(p.name)
    return `<li>${name}${price ? ` – ${esc(price)}` : ''}</li>`
  }
  const body = [
    `<h1>${esc(store.name)}</h1>`,
    paragraphs(store.description),
    store.address ? `<p>${esc(store.address)}</p>` : '',
    store.phone ? `<p>Telefono: ${esc(store.phone)}</p>` : '',
    store.onlineOrders ? `<p><a href="${esc(orderPath(store.slug))}">Ordina online e ritira in negozio</a></p>` : '',
    ...(store.closures ?? []).slice(0, 3).map((c) => `<p>Chiuso ${esc(closureLabel(c.from, c.to))}${c.note ? ` – ${esc(c.note)}` : ''}</p>`),
    store.offer ? `<h2>Offerta: ${esc(store.offer.title)}</h2>${store.offer.priceText ? `<p>${esc(store.offer.priceText)}</p>` : ''}${store.offer.text ? `<p>${esc(store.offer.text)}</p>` : ''}` : '',
    ...groups.map((g) => `<h2>${esc(g.name)}</h2><ul>${g.items.map(item).join('')}</ul>`),
  ].join('')
  return {
    title: `${store.name}${place}`,
    description,
    url,
    image: safeImage(store.heroImageUrl),
    imageAlt: store.name,
    type: 'business.business',
    noindex: !!store.demo,
    body,
    jsonLd: store.demo ? undefined : [businessLd(store, url), breadcrumbLd([{ name: SITE_NAME, url: `${origin}/` }, { name: store.name, url }])],
  }
}

export function productPage(data: PublicProductResponse, origin: string): SeoPage {
  const { store, product: p } = data
  const url = `${origin}${productPath(store.slug, p.slug)}`
  const storeUrl = `${origin}${storePath(store.slug)}`
  const price = formatPrice(p.priceCents, p.unit)
  const allergens = p.allergens.map((a) => ALLERGENS[a]?.label).filter(Boolean)
  const image = safeImage(p.imageUrl) ?? safeImage(store.heroImageUrl)
  const body = [
    `<p><a href="${esc(storePath(store.slug))}">${esc(store.name)}</a></p>`,
    `<h1>${esc(p.name)}</h1>`,
    price ? `<p>${esc(price)}</p>` : '<p>Prezzo in negozio</p>',
    paragraphs(p.description),
    p.ingredients ? `<h2>Ingredienti</h2>${paragraphs(p.ingredients)}` : '',
    allergens.length ? `<h2>Allergeni</h2><ul>${allergens.map((a) => `<li>${esc(a!)}</li>`).join('')}</ul><p>${esc(ALLERGEN_DISCLAIMER)}</p>` : '',
    p.cookingTips ? `<h2>Consigli di cottura</h2>${paragraphs(p.cookingTips)}` : '',
  ].join('')
  // Scheda prodotto per Google solo con un prezzo vero: senza, mancherebbe il dato principale.
  const productLd = p.priceCents !== null && p.unit ? {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    url,
    ...(p.description ? { description: summary(p.description, 300) } : {}),
    ...(image ? { image: cdnImage(image, { w: 1200 }) } : {}),
    ...(data.category ? { category: data.category.name } : {}),
    offers: {
      '@type': 'Offer',
      price: (p.priceCents / 100).toFixed(2),
      priceCurrency: 'EUR',
      availability: p.isAvailable ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      priceSpecification: {
        '@type': 'UnitPriceSpecification', price: (p.priceCents / 100).toFixed(2), priceCurrency: 'EUR',
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: UNIT_CODE[p.unit] },
      },
      seller: { '@id': `${storeUrl}#negozio`, name: store.name },
    },
  } : null
  return {
    title: `${p.name} – ${store.name}`,
    description: summary(p.description || `${p.name} da ${store.name}${store.address ? `, ${store.address}` : ''}.`),
    url,
    image,
    imageAlt: p.imageAlt || p.name,
    type: 'product',
    noindex: !!store.demo,
    body,
    jsonLd: store.demo ? undefined : [
      ...(productLd ? [productLd] : []),
      breadcrumbLd([{ name: SITE_NAME, url: `${origin}/` }, { name: store.name, url: storeUrl }, { name: p.name, url }]),
    ],
  }
}

export function guidePage(data: PublicGuideResponse, origin: string): SeoPage {
  const { store, category, guide, allergens: a } = data
  const url = `${origin}${guidePath(store.slug, category.slug)}`
  const storeUrl = `${origin}${storePath(store.slug)}`
  const allergenText = a.status === 'none' ? 'Nessun allergene nei prodotti di questa categoria.'
    : [a.allergens.length ? `Allergeni presenti: ${a.allergens.map((id) => ALLERGENS[id]?.label ?? id).join(', ')}.` : '',
      a.status === 'incomplete' ? 'Dati sugli allergeni incompleti: chiedi al banco.' : ''].filter(Boolean).join(' ')
  const recommended = data.products.filter((p) => data.recommendedProductIds.includes(p.id))
  const title = `${category.name}: conservazione e cottura – ${store.name}`
  const body = [
    `<p><a href="${esc(storePath(store.slug))}">${esc(store.name)}</a></p>`,
    `<h1>${esc(category.name)}</h1>`,
    paragraphs(guide.intro),
    `<h2>Conservazione</h2>${paragraphs(guide.storage)}`,
    `<h2>Come cucinarlo: ${esc(guide.cookingName)}</h2>${paragraphs(guide.cookingText)}`,
    recommended.length ? `<h3>Tagli consigliati</h3><ul>${recommended.map((p) => `<li>${esc(p.name)}</li>`).join('')}</ul>` : '',
    `<h2>Allergeni</h2><p>${esc(allergenText)}</p><p>${esc(ALLERGEN_DISCLAIMER)}</p>`,
  ].join('')
  const image = safeImage(guide.imageUrl) ?? safeImage(store.heroImageUrl)
  return {
    title,
    description: summary(guide.intro),
    url,
    image,
    imageAlt: category.name,
    type: 'website',
    noindex: !!store.demo,
    body,
    jsonLd: store.demo ? undefined : [
      {
        '@context': 'https://schema.org', '@type': 'Article', headline: summary(title, 110), url,
        description: summary(guide.intro, 300), inLanguage: 'it-IT',
        ...(image ? { image: cdnImage(image, { w: 1200 }) } : {}),
        author: { '@id': `${storeUrl}#negozio`, name: store.name },
        publisher: { '@id': `${storeUrl}#negozio`, name: store.name },
      },
      breadcrumbLd([{ name: SITE_NAME, url: `${origin}/` }, { name: store.name, url: storeUrl }, { name: category.name, url }]),
    ],
  }
}

export function orderPage(data: PublicStoreResponse, origin: string): SeoPage {
  const { store } = data
  return {
    title: `Ordina – ${store.name}`,
    description: summary(`Ordina online da ${store.name} e ritira in negozio${store.address ? ` (${store.address})` : ''}. Pagamento al banco.`),
    url: `${origin}${orderPath(store.slug)}`,
    image: safeImage(store.heroImageUrl),
    imageAlt: store.name,
    type: 'website',
    // Pagina di servizio: la condivisione ha l'anteprima, ma non va nei risultati di ricerca.
    noindex: true,
    body: `<h1>Ordina da ${esc(store.name)}</h1><p>Scegli i prodotti e l'orario di ritiro in negozio.</p>`,
  }
}

export const HOME_DESCRIPTION =
  'Le vetrine online delle botteghe di quartiere: prodotti, prezzi, orari, allergeni e contatti. In molti negozi puoi anche ordinare online e ritirare al banco.'

export function homePage(data: DirectoryResponse, origin: string): SeoPage {
  const stores = data.stores
  const body = [
    `<h1>${esc(SITE_NAME)}</h1>`,
    `<p>${esc(HOME_DESCRIPTION)}</p>`,
    stores.length ? `<h2>I negozi</h2><ul>${stores.map((s) =>
      `<li><a href="${esc(storePath(s.slug))}">${esc(s.name)}</a>${s.address ? ` – ${esc(s.address)}` : ''}</li>`).join('')}</ul>` : '',
  ].join('')
  const image = stores.map((s) => safeImage(s.heroImageUrl)).find(Boolean) ?? null
  return {
    title: `${SITE_NAME} – le botteghe del quartiere online`,
    description: HOME_DESCRIPTION,
    url: `${origin}/`,
    image,
    imageAlt: SITE_NAME,
    type: 'website',
    body,
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: `${origin}/`, inLanguage: 'it-IT' },
      {
        '@context': 'https://schema.org', '@type': 'ItemList', name: 'Negozi',
        itemListElement: stores.filter((s) => !s.demo).map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.name, url: `${origin}${storePath(s.slug)}` })),
      },
    ],
  }
}

export const notFoundPage = (url: string): SeoPage => ({
  title: 'Pagina non trovata', description: 'La pagina che cerchi non esiste.', url, image: null, type: 'website',
  noindex: true, body: '<h1>Pagina non trovata</h1>',
})

/** Inserisce la pagina nell'index.html di Vite: tag nel <head> al posto del <title>, testo dentro #root. */
export function injectPage(html: string, page: SeoPage): string {
  const meta = (attr: 'name' | 'property', key: string, value: string) => `<meta ${attr}="${key}" content="${esc(value)}">`
  // Anteprima alla misura che WhatsApp e Facebook mostrano grande (1200 x 630).
  const image = page.image ? cdnImage(page.image, SOCIAL_IMAGE) : null
  const ld = page.jsonLd ? (Array.isArray(page.jsonLd) ? page.jsonLd : [page.jsonLd]) : []
  const head = [
    `<title>${esc(page.title)}</title>`,
    meta('name', 'description', page.description),
    `<link rel="canonical" href="${esc(page.url)}">`,
    page.noindex ? meta('name', 'robots', 'noindex') : '',
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:type', page.type),
    meta('property', 'og:title', page.title),
    meta('property', 'og:description', page.description),
    meta('property', 'og:url', page.url),
    meta('property', 'og:locale', 'it_IT'),
    image ? meta('property', 'og:image', image) : '',
    image ? meta('property', 'og:image:width', String(SOCIAL_IMAGE.w)) : '',
    image ? meta('property', 'og:image:height', String(SOCIAL_IMAGE.h)) : '',
    image && page.imageAlt ? meta('property', 'og:image:alt', page.imageAlt) : '',
    meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
    meta('name', 'twitter:title', page.title),
    meta('name', 'twitter:description', page.description),
    // Dati strutturati: blocchi di soli dati, il browser non li esegue. "<" escapato: niente chiusure del tag.
    ...ld.map((block) => `<script type="application/ld+json">${JSON.stringify(block).replace(/</g, '\\u003c')}</script>`),
  ].filter(Boolean).join('\n    ')
  // Il <head> di base ha già una descrizione generica: la si toglie per non averne due.
  const withHead = html
    .replace(/<meta name="description"[^>]*>\s*/, '')
    .replace(/<title>[\s\S]*?<\/title>/, () => head)
  return withHead.replace('<div id="root"></div>', () => `<div id="root">${page.body}</div>`)
}

// ---------- sitemap.xml e robots.txt ----------

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const lastmod = (iso: string | null) => (iso && /^\d{4}-\d\d-\d\d/.test(iso) ? `<lastmod>${iso.slice(0, 10)}</lastmod>` : '')

/** Elenco delle pagine da far conoscere a Google: home, vetrine, pagine prodotto e guide pubblicate. */
export function sitemapXml(data: DirectoryResponse, origin: string): string {
  const urls: string[] = [`<url><loc>${xmlEsc(`${origin}/`)}</loc></url>`]
  for (const s of data.stores) {
    if (!SEGMENT.test(s.slug) || s.demo) continue // un negozio inventato non va su Google
    urls.push(`<url><loc>${xmlEsc(`${origin}${storePath(s.slug)}`)}</loc>${lastmod(s.updatedAt)}</url>`)
    for (const p of s.products) {
      if (SEGMENT.test(p.slug)) urls.push(`<url><loc>${xmlEsc(`${origin}${productPath(s.slug, p.slug)}`)}</loc>${lastmod(p.updatedAt)}</url>`)
    }
    for (const g of s.guides) {
      if (SEGMENT.test(g.slug)) urls.push(`<url><loc>${xmlEsc(`${origin}${guidePath(s.slug, g.slug)}`)}</loc>${lastmod(g.updatedAt)}</url>`)
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}

/**
 * Regole per i motori di ricerca. Sito vero: tutto visibile tranne aree riservate e login (le pagine
 * d'ordine restano leggibili per l'anteprima nelle chat: le tiene fuori da Google il loro "noindex").
 * Sito di test: niente indicizzazione, così Google non lo confonde con quello vero.
 */
export function robotsTxt(origin: string, isPreview: boolean): string {
  if (isPreview) return 'User-agent: *\nDisallow: /\n'
  return [
    'User-agent: *',
    'Disallow: /admin',
    'Disallow: /area-proprietario',
    'Disallow: /login',
    'Disallow: /api/',
    'Disallow: /negozio/*/login',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n')
}
