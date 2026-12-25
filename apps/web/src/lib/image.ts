// Foto del CDN (Cloudinary) alla misura giusta: il telefono scarica una foto da schermo, non l'originale.
// Gli URL salvati sono già "lato lungo massimo 1600px"; qui si aggiunge un passaggio di ridimensionamento.
// URL di altri host restano come sono (nessuna trasformazione possibile).

const CDN_PREFIX = 'https://res.cloudinary.com/'
const UPLOAD = '/image/upload/'

export type ImageSize = { w: number; h?: number }

/** URL ridimensionato: con `h` ritaglia a quella proporzione, senza solo larghezza massima. */
export function cdnImage(url: string, { w, h }: ImageSize): string {
  if (!url.startsWith(CDN_PREFIX) || !url.includes(UPLOAD)) return url
  const step = h ? `c_fill,w_${w},h_${h},f_auto,q_auto` : `c_limit,w_${w},f_auto,q_auto`
  return url.replace(UPLOAD, `${UPLOAD}${step}/`)
}

/** srcset con più larghezze alla stessa proporzione (il browser sceglie in base allo schermo). */
export function cdnSrcSet(url: string, widths: number[], ratio?: number): string | undefined {
  if (!url.startsWith(CDN_PREFIX) || !url.includes(UPLOAD)) return undefined
  return widths.map((w) => `${cdnImage(url, { w, h: ratio ? Math.round(w / ratio) : undefined })} ${w}w`).join(', ')
}

/** Anteprima per WhatsApp, Facebook e simili: 1200 x 630, la misura che mostrano grande. */
export const SOCIAL_IMAGE = { w: 1200, h: 630 } as const
