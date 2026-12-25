import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isSafeUrl } from './url'

const file = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url))
const seed = JSON.parse(readFileSync(file('seed/macelleria-demo.json'), 'utf8'))
const credits = readFileSync(file('apps/web/public/demo/crediti.html'), 'utf8')

describe('negozio dimostrativo', () => {
  it('ogni foto esiste, è accettata dal sito e ha un credito', () => {
    const urls: string[] = [seed.store.heroImageUrl, ...seed.products.map((p: { imageUrl: string }) => p.imageUrl)]
    for (const url of urls) {
      expect(isSafeUrl(url), url).toBe(true)
      expect(existsSync(file(`apps/web/public${url}`)), url).toBe(true)
    }
    expect(credits.match(/<li>/g)).toHaveLength(urls.length)
  })

  it('nessun contatto reale e solo percorsi /demo/ semplici', () => {
    expect(seed.store).toMatchObject({ demo: true, phone: null, address: null })
    for (const bad of ['/demo/../x.webp', '/demo/x.svg', '//evil.example/demo/x.webp']) expect(isSafeUrl(bad), bad).toBe(false)
  })
})
