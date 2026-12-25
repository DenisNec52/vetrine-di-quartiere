// Liste chiuse condivise con il frontend (apps/web/src/lib/catalog.ts deve restare allineato).
// Il proprietario sceglie SOLO tra questi ID: niente CSS, font o HTML liberi.

export const FONT_PAIRS = {
  classico: { heading: 'Playfair Display', body: 'Inter' },
  elegante: { heading: 'Cormorant Garamond', body: 'Source Sans 3' },
  moderno: { heading: 'DM Serif Display', body: 'DM Sans' },
  artigianale: { heading: 'Lora', body: 'Nunito Sans' },
  deciso: { heading: 'Fraunces', body: 'Work Sans' },
} as const;
export type FontPairId = keyof typeof FONT_PAIRS;
export const FONT_PAIR_IDS = Object.keys(FONT_PAIRS) as [FontPairId, ...FontPairId[]];

// I 14 allergeni dell'Allegato II del Reg. UE 1169/2011.
export const ALLERGENS = {
  glutine: 'Cereali contenenti glutine',
  crostacei: 'Crostacei',
  uova: 'Uova',
  pesce: 'Pesce',
  arachidi: 'Arachidi',
  soia: 'Soia',
  latte: 'Latte e lattosio',
  'frutta-a-guscio': 'Frutta a guscio',
  sedano: 'Sedano',
  senape: 'Senape',
  sesamo: 'Semi di sesamo',
  solfiti: 'Anidride solforosa e solfiti',
  lupini: 'Lupini',
  molluschi: 'Molluschi',
} as const;
export type AllergenId = keyof typeof ALLERGENS;
export const ALLERGEN_IDS = Object.keys(ALLERGENS) as [AllergenId, ...AllergenId[]];

// Sfondo fisso della vetrina (cream) e testo bianco sui pulsanti: l'accento deve reggere entrambi.
export const THEME_BACKGROUNDS = ['#faf6ee', '#ffffff'] as const;
export const MIN_CONTRAST = 4.5;

export type ThemeSections = { products: boolean; hours: boolean; map: boolean; contacts: boolean };
export type StoreTheme = {
  fontPair: FontPairId;
  accentColor: string; // #rrggbb
  tagline: string | null;
  about: string | null;
  sections: ThemeSections;
};

export const DEFAULT_THEME: StoreTheme = {
  fontPair: 'classico',
  accentColor: '#7a1f1f',
  tagline: null,
  about: null,
  sections: { products: true, hours: true, map: true, contacts: true },
};

// Rapporto di contrasto WCAG 2.x tra due colori #rrggbb.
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

export function slugify(input: string) {
  return input.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
