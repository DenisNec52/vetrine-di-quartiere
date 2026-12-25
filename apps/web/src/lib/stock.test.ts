import { describe, expect, it } from 'vitest'
import { allocationPreview, fromBase, onlineQuotaBody, sharePercent, shiftDate, toBase } from './stock'

describe('conversioni di unità', () => {
  it('kg ed etti in grammi, con virgola o punto; pezzi interi', () => {
    expect(toBase('1,5', 'kg')).toBe(1500)
    expect(toBase('20', 'kg')).toBe(20_000)
    expect(toBase('0.125', 'kg')).toBe(125)
    expect(toBase('3', 'etto')).toBe(300)
    expect(toBase('12', 'pz')).toBe(12)
  })

  it('valori non validi => null (niente decimali sui pezzi, niente frazioni di grammo, niente negativi)', () => {
    for (const [v, u] of [['1,5', 'pz'], ['0,0005', 'kg'], ['-1', 'kg'], ['abc', 'kg'], ['', 'pz'], ['1e3', 'kg']] as const) {
      expect(toBase(v, u), `${v} ${u}`).toBeNull()
    }
  })

  it('da unità base al testo mostrato', () => {
    expect(fromBase(1500, 'kg')).toBe('1,5')
    expect(fromBase(20_000, 'kg')).toBe('20')
    expect(fromBase(125, 'kg')).toBe('0,125')
    expect(fromBase(300, 'etto')).toBe('3')
    expect(fromBase(7, 'conf')).toBe('7')
  })
})

describe('anteprima ripartizione (stessa regola dell\'API)', () => {
  it('telefono e online per difetto, resto al negozio', () => {
    expect(allocationPreview(20_000, { shop: 50, phone: 25, online: 25 })).toEqual({ shop: 10_000, phone: 5000, online: 5000 })
    expect(allocationPreview(7, { shop: 0, phone: 50, online: 50 })).toEqual({ shop: 1, phone: 3, online: 3 })
    expect(sharePercent(1, 3)).toBe(33.3)
    expect(sharePercent(5, 0)).toBe(0)
  })

  it('giorno precedente e successivo, anche a cavallo di mese e anno', () => {
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('quota online dalla pagina Ordini', () => {
  it('senza piano: tutto online; con piano: negozio e telefono restano, il totale si ricalcola', () => {
    expect(onlineQuotaBody(null, 2000)).toEqual({ mode: 'qty', total: 2000, alloc: { shop: 0, phone: 0, online: 2000 } })
    expect(onlineQuotaBody({ alloc: { shop: 5000, phone: 1000, online: 0 } }, 1500))
      .toEqual({ mode: 'qty', total: 7500, alloc: { shop: 5000, phone: 1000, online: 1500 } })
  })
})
