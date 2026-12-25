import { describe, expect, it } from 'vitest'
import {
  esc, guidePage, homePage, injectPage, notFoundPage, orderPage, parseSeoPath, productPage, robotsTxt, sitemapXml, storePage, summary,
} from './render'
import type { PublicGuideResponse, PublicProductResponse, PublicStoreResponse } from '../lib/types'

const ORIGIN = 'https://vetrine.example'
const SHELL = '<!doctype html><html lang="it"><head><meta charset="UTF-8" /><title>Vetrine di quartiere</title></head><body><div id="root"></div></body></html>'
const IMG = 'https://res.cloudinary.com/x/cover.jpg'

const store = {
  id: 's1', slug: 'macelleria-esempio', name: 'Macelleria Esempio', description: 'Carni "scelte" & <salumi>',
  address: 'Via Esempio 1, Torino', phone: '011 123456', latitude: 45, longitude: 7.6, openingHours: [],
  heroImageUrl: IMG, theme: {} as never,
}
const product = (over: object = {}) => ({
  id: 'p1', slug: 'salsiccia', categoryId: 'c1', name: 'Salsiccia', description: null, allergens: [], pagePublished: false,
  imageUrl: null, imageAlt: null, priceCents: 1290, unit: 'kg', isAvailable: true, sortOrder: 0, ...over,
})
const storeData = {
  store, categories: [{ id: 'c1', name: 'Bovino', slug: 'bovino', sortOrder: 0 }],
  products: [product(), product({ id: 'p2', slug: 'fiorentina', name: 'Fiorentina', pagePublished: true }), product({ id: 'p3', name: 'Nascosto', isAvailable: false })],
} as unknown as PublicStoreResponse

describe('percorsi', () => {
  it('riconosce solo vetrina, prodotto e ordina', () => {
    expect(parseSeoPath('/negozio/macelleria-esempio')).toEqual({ kind: 'store', slug: 'macelleria-esempio' })
    expect(parseSeoPath('/negozio/macelleria-esempio/')).toEqual({ kind: 'store', slug: 'macelleria-esempio' })
    expect(parseSeoPath('/negozio/a/ordina')).toEqual({ kind: 'order', slug: 'a' })
    expect(parseSeoPath('/negozio/a/prodotti/salsiccia')).toEqual({ kind: 'product', slug: 'a', productSlug: 'salsiccia' })
    expect(parseSeoPath('/negozio/a/carni/bovino')).toEqual({ kind: 'guide', slug: 'a', categorySlug: 'bovino' })
    for (const p of ['/negozio/a/login', '/negozio', '/admin', '/negozio/A%20b', '/negozio/a/prodotti/../x', '/negozio/a/prodotti']) {
      expect(parseSeoPath(p), p).toBeNull()
    }
  })
})

describe('contenuto delle pagine', () => {
  it('vetrina: titolo, descrizione, anteprima, prodotti visibili con link solo alle pagine pubblicate', () => {
    const page = storePage(storeData, ORIGIN)
    expect(page.title).toBe('Macelleria Esempio – Via Esempio 1, Torino')
    expect(page.url).toBe(`${ORIGIN}/negozio/macelleria-esempio`)
    expect(page.image).toBe(IMG)
    expect(page.body).toContain('<h2>Bovino</h2>')
    expect(page.body).toContain('<a href="/negozio/macelleria-esempio/prodotti/fiorentina">Fiorentina</a>')
    expect(page.body).toContain('<li>Salsiccia – ')
    expect(page.body).not.toContain('Nascosto')
    expect(page.body).toContain('Carni &quot;scelte&quot; &amp; &lt;salumi&gt;')
  })

  it('vetrina: chiusure e offerta nel testo per Google, con escape', () => {
    const data = { ...storeData, store: { ...store, closures: [{ from: '2026-12-24', to: '2026-12-26', note: 'Feste <3' }], offer: { title: 'Arrosto', text: null, priceText: '18 €/kg', validUntil: null } } } as PublicStoreResponse
    const page = storePage(data, ORIGIN)
    expect(page.body).toContain('<p>Chiuso da giovedì 24 dicembre a sabato 26 dicembre – Feste &lt;3</p>')
    expect(page.body).toContain('<h2>Offerta: Arrosto</h2><p>18 €/kg</p>')
  })

  it('prodotto: allergeni con avvertenza, immagine solo dal CDN', () => {
    const data = { store, product: { ...product({ allergens: ['glutine'], imageUrl: 'https://evil.example/x.jpg' }), ingredients: 'Suino, sale', cookingTips: null }, category: null } as unknown as PublicProductResponse
    const page = productPage(data, ORIGIN)
    expect(page.title).toBe('Salsiccia – Macelleria Esempio')
    expect(page.image).toBe(IMG)
    expect(page.body).toContain('<li>Cereali contenenti glutine</li>')
    expect(page.body).toContain('Verifica sempre con il personale')
  })

  it('guida: titolo, tagli consigliati e avviso se gli allergeni sono incompleti', () => {
    const data = {
      store, category: { id: 'c1', name: 'Bovino', slug: 'bovino' },
      guide: { meatType: 'bovino', intro: 'Fassona <piemontese>', storage: 'In frigo', cookingName: 'Brace', cookingText: 'Pochi minuti', imageUrl: null },
      products: [product({ id: 'p2', name: 'Fiorentina' }), product()], recommendedProductIds: ['p2'],
      allergens: { status: 'incomplete', allergens: ['glutine'] },
    } as unknown as PublicGuideResponse
    const page = guidePage(data, ORIGIN)
    expect(page.title).toBe('Bovino: conservazione e cottura – Macelleria Esempio')
    expect(page.url).toBe(`${ORIGIN}/negozio/macelleria-esempio/carni/bovino`)
    expect(page.body).toContain('Fassona &lt;piemontese&gt;')
    expect(page.body).toContain('<h3>Tagli consigliati</h3><ul><li>Fiorentina</li></ul>')
    expect(page.body).toContain('Cereali contenenti glutine')
    expect(page.body).toContain('chiedi al banco')
  })

  it('ordina e pagina non trovata: noindex', () => {
    expect(orderPage(storeData, ORIGIN).noindex).toBe(true)
    expect(notFoundPage(`${ORIGIN}/negozio/x`).noindex).toBe(true)
  })

  it('descrizione breve, tagliata su una parola', () => {
    const s = summary('parola '.repeat(60))
    expect(s.length).toBeLessThanOrEqual(160)
    expect(s.endsWith('…')).toBe(true)
  })
})

describe('inserimento in index.html', () => {
  it('sostituisce il titolo, aggiunge meta e anteprima, mette il testo dentro #root', () => {
    const html = injectPage(SHELL, storePage(storeData, ORIGIN))
    expect(html).not.toContain('<title>Vetrine di quartiere</title>')
    expect(html).toContain('<meta property="og:site_name" content="Vetrine di quartiere">')
    expect(html).toContain('<title>Macelleria Esempio – Via Esempio 1, Torino</title>')
    expect(html).toContain('<meta name="description" content="Carni &quot;scelte&quot; &amp; &lt;salumi&gt;">')
    expect(html).toContain(`<meta property="og:image" content="${IMG}">`)
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/negozio/macelleria-esempio">`)
    expect(html).toMatch(/<div id="root"><h1>Macelleria Esempio<\/h1>/)
    expect(html).not.toContain('noindex')
  })

  it('i dati strutturati non possono chiudere il tag script', () => {
    const evil = { ...storeData, store: { ...store, name: '</script><script>alert(1)</script>' } } as PublicStoreResponse
    const html = injectPage(SHELL, storePage(evil, ORIGIN))
    expect(html).not.toContain('</script><script>')
    expect(esc('<a>')).toBe('&lt;a&gt;')
  })

  it('anteprima social a 1200x630 dal CDN; una sola descrizione anche se la pagina base ne ha una', () => {
    const cdn = 'https://res.cloudinary.com/demo/image/upload/c_limit,w_1600/v1/vetrine/s1/cover/c.jpg'
    const shell = SHELL.replace('<title>', '<meta name="description" content="generica" />\n    <title>')
    const html = injectPage(shell, storePage({ ...storeData, store: { ...store, heroImageUrl: cdn } } as PublicStoreResponse, ORIGIN))
    expect(html).toContain('<meta property="og:image" content="https://res.cloudinary.com/demo/image/upload/c_fill,w_1200,h_630,f_auto,q_auto/c_limit,w_1600/v1/vetrine/s1/cover/c.jpg">')
    expect(html).toContain('<meta property="og:image:width" content="1200">')
    expect(html).toContain('<meta property="og:image:alt" content="Macelleria Esempio">')
    expect(html.match(/<meta name="description"/g)).toHaveLength(1)
    expect(html).not.toContain('generica')
  })
})

const ldOf = (page: { jsonLd?: object | object[] }) => (Array.isArray(page.jsonLd) ? page.jsonLd : [page.jsonLd]) as Record<string, unknown>[]

describe('dati strutturati per Google', () => {
  const hours = [
    { day: 1, slots: [{ open: '08:00', close: '13:00' }] }, { day: 2, slots: [{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }] },
    { day: 0, slots: [] },
  ]

  it('negozio: tipo preciso (macelleria = ButcherShop), orari raggruppati, ordine online e percorso', () => {
    const data = { ...storeData, store: { ...store, kind: 'macelleria', openingHours: hours, onlineOrders: true } } as unknown as PublicStoreResponse
    const [business, crumbs] = ldOf(storePage(data, ORIGIN))
    expect(business['@type']).toBe('ButcherShop')
    expect(business.openingHoursSpecification).toEqual([
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday'], opens: '08:00', closes: '13:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Tuesday'], opens: '16:00', closes: '19:30' },
    ])
    expect(business.potentialAction).toEqual({ '@type': 'OrderAction', target: `${ORIGIN}/negozio/macelleria-esempio/ordina` })
    expect(crumbs['@type']).toBe('BreadcrumbList')
    // Senza tipo: negozio generico.
    expect(ldOf(storePage(storeData, ORIGIN))[0]['@type']).toBe('Store')
  })

  it('prodotto con prezzo: offerta in euro con unità e disponibilità; senza prezzo solo il percorso', () => {
    const withPrice = { store, product: { ...product(), ingredients: null, cookingTips: null }, category: { id: 'c1', name: 'Bovino', slug: 'bovino' } } as unknown as PublicProductResponse
    const [p, crumbs] = ldOf(productPage(withPrice, ORIGIN))
    expect(p).toMatchObject({ '@type': 'Product', name: 'Salsiccia', category: 'Bovino' })
    expect(p.offers).toMatchObject({
      price: '12.90', priceCurrency: 'EUR', availability: 'https://schema.org/InStock',
      priceSpecification: { referenceQuantity: { unitCode: 'KGM' } },
    })
    expect((crumbs.itemListElement as unknown[]).length).toBe(3)
    const noPrice = { ...withPrice, product: { ...withPrice.product, priceCents: null } } as PublicProductResponse
    expect(ldOf(productPage(noPrice, ORIGIN)).map((b) => b['@type'])).toEqual(['BreadcrumbList'])
  })
})

describe('home, sitemap e robots', () => {
  const directory = {
    stores: [{
      slug: 'macelleria-esempio', name: 'Macelleria <del> Esempio', address: 'Torino', kind: 'macelleria', heroImageUrl: null,
      updatedAt: '2026-11-18T10:00:00.000Z', products: [{ slug: 'salsiccia', updatedAt: '2026-11-10T08:00:00.000Z' }],
      guides: [{ slug: 'bovino', updatedAt: null }],
    }],
  } as const

  it('la home è una pagina SEO con l\'elenco dei negozi', () => {
    expect(parseSeoPath('/')).toEqual({ kind: 'home' })
    const page = homePage(directory as never, ORIGIN)
    expect(page.url).toBe(`${ORIGIN}/`)
    expect(page.body).toContain('<a href="/negozio/macelleria-esempio">Macelleria &lt;del&gt; Esempio</a> – Torino')
    expect(ldOf(page).map((b) => b['@type'])).toEqual(['WebSite', 'ItemList'])
  })

  it('sitemap: home, vetrine, prodotti e guide con data di modifica', () => {
    const xml = sitemapXml(directory as never, ORIGIN)
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/)
    expect(xml).toContain(`<url><loc>${ORIGIN}/</loc></url>`)
    expect(xml).toContain(`<url><loc>${ORIGIN}/negozio/macelleria-esempio</loc><lastmod>2026-11-18</lastmod></url>`)
    expect(xml).toContain(`<loc>${ORIGIN}/negozio/macelleria-esempio/prodotti/salsiccia</loc><lastmod>2026-11-10</lastmod>`)
    expect(xml).toContain(`<url><loc>${ORIGIN}/negozio/macelleria-esempio/carni/bovino</loc></url>`)
    expect(sitemapXml({ stores: [{ ...directory.stores[0], slug: 'x"><evil', products: [], guides: [] }] } as never, ORIGIN)).not.toContain('evil')
  })

  it('negozio dimostrativo: mai su Google (noindex, niente dati strutturati, fuori dalla sitemap)', () => {
    const demo = { ...store, demo: true }
    const page = storePage({ ...storeData, store: demo } as PublicStoreResponse, ORIGIN)
    expect(page.noindex).toBe(true)
    expect(page.jsonLd).toBeUndefined()
    const prod = productPage({ store: demo, product: { ...product(), ingredients: null, cookingTips: null }, category: null } as unknown as PublicProductResponse, ORIGIN)
    expect(prod.noindex).toBe(true)
    expect(prod.jsonLd).toBeUndefined()
    expect(sitemapXml({ stores: [{ ...directory.stores[0], demo: true }] } as never, ORIGIN)).not.toContain('/negozio/')
    expect(storePage(storeData, ORIGIN).noindex).toBe(false)
  })

  it('robots: sito vero con sitemap e aree riservate escluse; sito di test tutto escluso', () => {
    const live = robotsTxt(ORIGIN, false)
    expect(live).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`)
    for (const path of ['/admin', '/area-proprietario', '/login', '/api/']) expect(live).toContain(`Disallow: ${path}`)
    expect(live).not.toMatch(/^Disallow: \/$/m)
    expect(robotsTxt(ORIGIN, true)).toBe('User-agent: *\nDisallow: /\n')
  })
})
