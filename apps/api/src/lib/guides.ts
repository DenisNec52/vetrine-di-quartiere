// Guide alle carni: una pagina per categoria (Bovino, Suino...) con introduzione, conservazione,
// un metodo di cottura e i tagli consigliati. I testi iniziali sono SOLO bozze: il server rifiuta di
// pubblicare una guida finché l'owner non li ha riscritti (vedi draftFields).

export const MEAT_TYPES = ['bovino', 'suino', 'pollame', 'agnello', 'vitello'] as const;
export type MeatType = (typeof MEAT_TYPES)[number];

export interface GuideTexts {
  intro: string;
  storage: string;
  cookingName: string;
  cookingText: string;
}

export const MEAT_LABELS: Record<MeatType, string> = {
  bovino: 'Bovino', suino: 'Suino', pollame: 'Pollame', agnello: 'Agnello', vitello: 'Vitello',
};

const FRIDGE = 'Conserva la carne in frigorifero, nella parte più fredda (0-4 °C), ben chiusa e separata dai cibi pronti. '
  + 'Consumala entro la data indicata dal banco.';

export const DEFAULT_GUIDES: Record<MeatType, GuideTexts> = {
  bovino: {
    intro: 'Il bovino è la carne più versatile del banco: tagli teneri per la griglia e tagli da cottura lunga per brasati e bolliti. '
      + 'Racconta qui da dove arriva la vostra carne e come la scegliete.',
    storage: `${FRIDGE} La carne macinata va consumata in giornata.`,
    cookingName: 'Alla griglia',
    cookingText: 'Togli la carne dal frigorifero mezz\'ora prima, cuocila su brace o piastra ben calda e sala alla fine. '
      + 'Lasciala riposare qualche minuto prima di tagliarla. Hamburger e macinati vanno cotti fino al centro.',
  },
  suino: {
    intro: 'Il suino dà tagli saporiti e convenienti: dalle costine per la griglia all\'arista per il forno, fino alle salsicce. '
      + 'Racconta qui da dove arrivano i vostri maiali e come preparate le salsicce.',
    storage: `${FRIDGE} Salsicce e macinati vanno consumati entro un giorno.`,
    cookingName: 'Arrosto al forno',
    cookingText: 'Rosola la carne in padella su tutti i lati, poi finisci la cottura in forno con erbe e un filo di vino bianco. '
      + 'Salsicce e macinati vanno sempre cotti fino al centro.',
  },
  pollame: {
    intro: 'Pollo, tacchino e faraona sono carni leggere e veloci da cucinare. '
      + 'Racconta qui da quali allevamenti arriva il vostro pollame.',
    storage: `${FRIDGE} Il pollame va consumato entro uno o due giorni. Non lavarlo sotto l'acqua: gli schizzi portano i batteri sul lavello.`,
    cookingName: 'Al forno con patate',
    cookingText: 'Condisci con olio, sale, rosmarino e aglio e cuoci in forno caldo con le patate. '
      + 'Il pollame va sempre cotto a fondo: la carne non deve restare rosa e il succo deve uscire chiaro.',
  },
  agnello: {
    intro: 'L\'agnello ha una carne tenera e dal gusto deciso, protagonista delle feste. '
      + 'Racconta qui da dove arriva il vostro agnello e in quali periodi lo trovate al banco.',
    storage: FRIDGE,
    cookingName: 'Scottadito',
    cookingText: 'Batti leggermente le costolette, condiscile con olio, sale e rosmarino e cuocile pochi minuti per lato su piastra o brace molto calda.',
  },
  vitello: {
    intro: 'Il vitello ha una carne chiara e delicata, ideale per scaloppine, cotolette e arrosti. '
      + 'Racconta qui da dove arriva il vostro vitello.',
    storage: FRIDGE,
    cookingName: 'Scaloppine',
    cookingText: 'Infarina leggermente le fettine, rosolale in padella con burro per un minuto per lato e sfuma con vino bianco o limone.',
  },
};

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Campi ancora vuoti o identici a un testo di esempio (di QUALSIASI carne: cambiare tipo non basta):
 * la guida non si può pubblicare finché ce ne sono.
 */
export function draftFields(_meatType: MeatType, texts: Partial<Record<keyof GuideTexts, string | null>>): (keyof GuideTexts)[] {
  const out: (keyof GuideTexts)[] = [];
  for (const k of ['intro', 'storage', 'cookingText'] as const) {
    const value = norm(texts[k]);
    if (!value || MEAT_TYPES.some((m) => norm(DEFAULT_GUIDES[m][k]) === value)) out.push(k);
  }
  if (!norm(texts.cookingName)) out.push('cookingName');
  return out;
}

export type AllergenStatus = 'none' | 'some' | 'incomplete';

/**
 * Allergeni della categoria, calcolati dai prodotti. "Nessun allergene" SOLO se ci sono prodotti, sono tutti
 * verificati e nessuno ne ha; se anche uno solo non è verificato => "incomplete" (in pagina: chiedi al banco).
 */
export function allergenSummary(products: { allergens?: string[] | null; allergensVerified?: boolean | null }[]) {
  const ids = [...new Set(products.flatMap((p) => p.allergens ?? []))].sort();
  const complete = products.length > 0 && products.every((p) => p.allergensVerified === true);
  const status: AllergenStatus = !complete ? 'incomplete' : ids.length ? 'some' : 'none';
  return { status, allergens: ids };
}

/** Vero se allergeni o ingredienti cambiano rispetto a quelli salvati (ordine degli allergeni ignorato). */
export function compositionChanged(
  before: { allergens?: string[] | null; ingredients?: string | null },
  patch: { allergens?: string[]; ingredients?: string | null },
) {
  const sameAllergens = patch.allergens === undefined
    || [...patch.allergens].sort().join(',') === [...(before.allergens ?? [])].sort().join(',');
  const sameIngredients = patch.ingredients === undefined || norm(patch.ingredients) === norm(before.ingredients);
  return !sameAllergens || !sameIngredients;
}
