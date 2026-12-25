import { describe, expect, it } from 'vitest'
import { closureLabel, longDate } from './extras'

describe('date della vetrina', () => {
  it('giorno e intervallo leggibili in italiano', () => {
    expect(longDate('2026-12-24')).toBe('giovedì 24 dicembre')
    expect(closureLabel('2026-12-24', '2026-12-24')).toBe('giovedì 24 dicembre')
    expect(closureLabel('2026-08-10', '2026-08-20')).toBe('da lunedì 10 agosto a giovedì 20 agosto')
  })
})
