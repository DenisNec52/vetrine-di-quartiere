import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import ProductCard from './components/store/ProductCard'
import StoreHero from './components/store/StoreHero'
import { isSafeUrl } from './lib/url'
import type { Product, Store } from './lib/types'

const XSS = '<script>alert(1)</script><img src=x onerror=alert(1)>'

const product: Product = {
  id: '1', slug: 'p', categoryId: null, name: XSS, description: XSS, allergens: ['latte'], pagePublished: true,
  imageUrl: 'javascript:alert(1)', imageAlt: null, priceCents: null, unit: null, isAvailable: true, sortOrder: 0,
}
const store: Store = {
  id: 's', slug: 'negozio-test', name: XSS, description: XSS, address: 'Via Roma 1', phone: '+39 011 000000',
  latitude: null, longitude: null, openingHours: [], heroImageUrl: 'javascript:alert(1)',
  theme: { fontPair: 'classico', accentColor: '#7a1f1f', tagline: XSS, about: XSS, sections: { products: true, hours: true, map: true, contacts: true } },
}

const render = (el: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>)

describe('XSS: testo del negozio reso come testo', () => {
  it('ProductCard esegue l\'escape e non usa URL javascript:', () => {
    const html = render(<ProductCard product={product} storeSlug="negozio-test" />)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toMatch(/src="javascript:/i)
  })

  it('StoreHero esegue l\'escape di nome e slogan', () => {
    const html = render(<StoreHero store={store} />)
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toMatch(/(src|href)="javascript:/i)
  })

  it('isSafeUrl accetta solo http/https', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,x', 'JaVaScRiPt:alert(1)', '//evil.example', '', null]) expect(isSafeUrl(u)).toBe(false)
    expect(isSafeUrl('https://example.com/a.jpg')).toBe(true)
  })
})
