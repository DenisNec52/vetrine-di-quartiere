// Specchio di apps/api/src/lib/catalog.ts: liste chiuse. Tenere allineati gli ID.

export const FONT_PAIRS = {
  classico: { label: 'Classico', heading: 'Playfair Display', body: 'Inter' },
  elegante: { label: 'Elegante', heading: 'Cormorant Garamond', body: 'Source Sans 3' },
  moderno: { label: 'Moderno', heading: 'DM Serif Display', body: 'DM Sans' },
  artigianale: { label: 'Artigianale', heading: 'Lora', body: 'Nunito Sans' },
  deciso: { label: 'Deciso', heading: 'Fraunces', body: 'Work Sans' },
} as const;
export type FontPairId = keyof typeof FONT_PAIRS;
export const FONT_PAIR_IDS = Object.keys(FONT_PAIRS) as FontPairId[];

// 14 allergeni Reg. UE 1169/2011, Allegato II. `short` = etichetta per icone/badge.
export const ALLERGENS = {
  glutine: { label: 'Cereali contenenti glutine', short: 'Glutine' },
  crostacei: { label: 'Crostacei', short: 'Crostacei' },
  uova: { label: 'Uova', short: 'Uova' },
  pesce: { label: 'Pesce', short: 'Pesce' },
  arachidi: { label: 'Arachidi', short: 'Arachidi' },
  soia: { label: 'Soia', short: 'Soia' },
  latte: { label: 'Latte e lattosio', short: 'Latte' },
  'frutta-a-guscio': { label: 'Frutta a guscio', short: 'Frutta a guscio' },
  sedano: { label: 'Sedano', short: 'Sedano' },
  senape: { label: 'Senape', short: 'Senape' },
  sesamo: { label: 'Semi di sesamo', short: 'Sesamo' },
  solfiti: { label: 'Anidride solforosa e solfiti', short: 'Solfiti' },
  lupini: { label: 'Lupini', short: 'Lupini' },
  molluschi: { label: 'Molluschi', short: 'Molluschi' },
} as const;
export type AllergenId = keyof typeof ALLERGENS;
export const ALLERGEN_IDS = Object.keys(ALLERGENS) as AllergenId[];

export const ALLERGEN_DISCLAIMER = 'Informazioni indicative. Verifica sempre con il personale del negozio.'

export const THEME_BACKGROUNDS = ['#faf6ee', '#ffffff'] as const;
export const MIN_CONTRAST = 4.5;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
/** Stessa regola del backend: usata dall'editor per avvisare prima del salvataggio. */
export function isAccentValid(hex: string) {
  return /^#[0-9a-f]{6}$/i.test(hex) && THEME_BACKGROUNDS.every((bg) => contrastRatio(hex.toLowerCase(), bg) >= MIN_CONTRAST);
}
