import { useEffect, type CSSProperties } from 'react'
import { FONT_PAIRS, isAccentValid, type FontPairId } from './catalog'
import type { StoreTheme } from './types'

// Font self-hosted (@fontsource): solo i file della coppia scelta, caricati on demand. Nessuna richiesta a Google Fonts.
const loaders: Record<FontPairId, () => Promise<unknown>> = {
  classico: () => Promise.all([
    import('@fontsource/playfair-display/600.css'), import('@fontsource/playfair-display/700.css'),
    import('@fontsource/inter/400.css'), import('@fontsource/inter/600.css'),
  ]),
  elegante: () => Promise.all([
    import('@fontsource/cormorant-garamond/600.css'), import('@fontsource/cormorant-garamond/700.css'),
    import('@fontsource/source-sans-3/400.css'), import('@fontsource/source-sans-3/600.css'),
  ]),
  moderno: () => Promise.all([
    import('@fontsource/dm-serif-display/400.css'),
    import('@fontsource/dm-sans/400.css'), import('@fontsource/dm-sans/600.css'),
  ]),
  artigianale: () => Promise.all([
    import('@fontsource/lora/600.css'), import('@fontsource/lora/700.css'),
    import('@fontsource/nunito-sans/400.css'), import('@fontsource/nunito-sans/600.css'),
  ]),
  deciso: () => Promise.all([
    import('@fontsource/fraunces/600.css'), import('@fontsource/fraunces/700.css'),
    import('@fontsource/work-sans/400.css'), import('@fontsource/work-sans/600.css'),
  ]),
}

const DEFAULT_ACCENT = '#7a1f1f'

/** Normalizza il tema ricevuto: valori fuori lista => default (difesa in profondità oltre a Zod lato API). */
export function safeTheme(theme: StoreTheme | null | undefined) {
  const fontPair: FontPairId = theme && theme.fontPair in FONT_PAIRS ? theme.fontPair : 'classico'
  const accent = theme && isAccentValid(theme.accentColor) ? theme.accentColor : DEFAULT_ACCENT
  return { fontPair, accent }
}

/**
 * Restituisce lo style da mettere sul contenitore della vetrina: solo variabili CSS
 * con valori presi da liste chiuse. Le utility Tailwind bg-accent, text-accent, font-heading, font-body le leggono.
 */
export function useStoreTheme(theme: StoreTheme | null | undefined): CSSProperties {
  const { fontPair, accent } = safeTheme(theme)
  useEffect(() => { void loaders[fontPair]() }, [fontPair])
  const pair = FONT_PAIRS[fontPair]
  return {
    '--store-accent': accent,
    '--store-font-heading': `"${pair.heading}"`,
    '--store-font-body': `"${pair.body}"`,
  } as CSSProperties
}
