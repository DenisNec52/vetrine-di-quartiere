import { describe, expect, it } from 'vitest'
import { formatPrice, mapsHref, telHref } from './format'

const normalize = (s: string) => s.replace(/[\u00A0\u202F]/g, ' ')

describe('formatPrice', () => {
  it('ritorna null quando il prezzo non è impostato', () => {
    expect(formatPrice(null, 'kg')).toBeNull()
    expect(formatPrice(null, null)).toBeNull()
  })

  it('formatta lo zero', () => {
    expect(normalize(formatPrice(0, 'kg')!)).toBe('0,00 € / kg')
  })

  it('aggiunge l\'unità quando è presente', () => {
    expect(normalize(formatPrice(999, 'kg')!)).toBe('9,99 € / kg')
    expect(normalize(formatPrice(1050, null)!)).toBe('10,50 €')
  })

  it('usa il separatore delle migliaia da diecimila euro in su', () => {
    expect(normalize(formatPrice(999900, null)!)).toBe('9999,00 €')
    expect(normalize(formatPrice(1000000, null)!)).toBe('10.000,00 €')
    expect(normalize(formatPrice(12345600, 'kg')!)).toBe('123.456,00 € / kg')
  })
})

describe('telHref', () => {
  it('tiene solo più e cifre', () => {
    expect(telHref('+39 02 1234-5678')).toBe('tel:+390212345678')
    expect(telHref('347.123.45.67')).toBe('tel:3471234567')
  })
})

describe('mapsHref', () => {
  it('usa le coordinate quando sono valide', () => {
    const base = 'https://www.google.com/maps/search/?api=1&query='
    expect(mapsHref({ latitude: 41.9028, longitude: 12.4964, address: 'Via Roma 1', name: 'Bar' })).toBe(`${base}41.9028%2C12.4964`)
    expect(mapsHref({ latitude: 0, longitude: 0, address: null, name: 'Bar' })).toBe(`${base}0%2C0`)
  })

  it('ricade su nome e indirizzo senza coordinate', () => {
    expect(mapsHref({ latitude: null, longitude: null, address: 'Via Roma 1', name: 'Bar' })).toBe('https://www.google.com/maps/search/?api=1&query=Bar%20Via%20Roma%201')
    expect(mapsHref({ latitude: NaN, longitude: 12, address: null, name: 'Bar' })).toBe('https://www.google.com/maps/search/?api=1&query=Bar')
  })
})
