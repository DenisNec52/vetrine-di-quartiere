import { describe, expect, it } from 'vitest'
import { afterLoginPath, homeFor, productPath, storeLoginPath, storePath } from './routes'

describe('route del frontend', () => {
  it('ogni ruolo ha la sua area', () => {
    expect(homeFor('admin')).toBe('/admin')
    expect(homeFor('shop_owner')).toBe('/area-proprietario')
  })

  it('dopo il login non si finisce nell\'area di un altro ruolo né su URL esterni', () => {
    expect(afterLoginPath('shop_owner', '/admin')).toBe('/area-proprietario')
    expect(afterLoginPath('admin', '/area-proprietario')).toBe('/admin')
    expect(afterLoginPath('admin', '//evil.example/admin')).toBe('/admin')
    expect(afterLoginPath('admin', 'https://evil.example')).toBe('/admin')
    expect(afterLoginPath('admin', '/admin')).toBe('/admin')
    expect(afterLoginPath('shop_owner', undefined)).toBe('/area-proprietario')
  })

  it('slug codificati nei percorsi delle vetrine', () => {
    expect(storePath('macelleria-esempio')).toBe('/negozio/macelleria-esempio')
    expect(productPath('a b', '../x')).toBe('/negozio/a%20b/prodotti/..%2Fx')
  })

  it('login del negozio sotto il percorso della vetrina', () => {
    expect(storeLoginPath('macelleria-esempio')).toBe('/negozio/macelleria-esempio/login')
  })
})
