import { describe, expect, it } from 'vitest'
import { cdnImage, cdnSrcSet } from './image'

const URL = 'https://res.cloudinary.com/demo/image/upload/c_limit,f_auto,h_1600,q_auto,w_1600/v1/vetrine/abc/products/p.jpg'

describe('foto alla misura giusta', () => {
  it('aggiunge il ridimensionamento subito dopo /image/upload/', () => {
    expect(cdnImage(URL, { w: 640, h: 480 })).toBe(
      'https://res.cloudinary.com/demo/image/upload/c_fill,w_640,h_480,f_auto,q_auto/c_limit,f_auto,h_1600,q_auto,w_1600/v1/vetrine/abc/products/p.jpg')
    expect(cdnImage(URL, { w: 800 })).toContain('/image/upload/c_limit,w_800,f_auto,q_auto/')
  })

  it('altri host restano invariati, senza srcset', () => {
    const other = 'https://example.com/foto.jpg'
    expect(cdnImage(other, { w: 640 })).toBe(other)
    expect(cdnSrcSet(other, [320, 640])).toBeUndefined()
  })

  it('srcset con le larghezze e la stessa proporzione', () => {
    const set = cdnSrcSet(URL, [400, 800], 4 / 3)!
    expect(set.split(', ')).toHaveLength(2)
    expect(set).toContain('c_fill,w_400,h_300')
    expect(set).toContain('c_fill,w_800,h_600')
    expect(set).toMatch(/ 400w, .* 800w$/)
  })
})
