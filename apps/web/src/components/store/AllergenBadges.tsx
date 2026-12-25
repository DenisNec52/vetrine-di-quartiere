import type { ReactNode } from 'react';
import type { AllergenId } from '../../lib/types';
import { ALLERGENS, ALLERGEN_DISCLAIMER } from '../../lib/catalog';

interface Props {
  allergens: AllergenId[];
  size?: 'sm' | 'lg';
  showDisclaimer?: boolean;
}

const ALLERGEN_ICONS: Record<AllergenId, ReactNode> = {
  glutine: (
    <path d="M12 2v20M9 4l3-2 3 2M9 8l3-2 3 2M9 12l3-2 3 2M9 16l3-2 3 2" />
  ),
  crostacei: (
    <path d="M12 10a4 4 0 100-8 4 4 0 000 8zM12 10v12M8 14h8M8 18h8M18 6h3M6 6H3" />
  ),
  uova: (
    <path d="M12 22c4-1 7-6 7-11s-3-9-7-9-7 4-7 9 3 10 7 11z" />
  ),
  pesce: (
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM13 12a2 2 0 11-4 0 2 2 0 014 0z" />
  ),
  arachidi: (
    <path d="M9 7c0-3 6-3 6 0 0 2-2 3-2 5 0 2 2 3 2 5 0 3-6 3-6 0 0-2 2-3 2-5 0-2-2-3-2-5z" />
  ),
  soia: (
    <path d="M12 2c-4 0-4 6-4 10s0 10 4 10 4-6 4-10S16 2 12 2zM12 6v1M12 11v1M12 16v1" />
  ),
  latte: (
    <path d="M9 2h6l1 5v13a2 2 0 01-2 2H10a2 2 0 01-2-2V7l1-5zM8 9h8" />
  ),
  'frutta-a-guscio': (
    <path d="M12 22c5 0 8-4 8-10S17 2 12 2 4 6 4 12s3 10 8 10zM8 10l8 4" />
  ),
  sedano: (
    <path d="M8 22V2M12 22V5M16 22V8M8 7l-3-2M12 10l-3-2M16 13l-3-2" />
  ),
  senape: (
    <path d="M9 8h6V4H9v4zm-1 0h8v12H8V8zM8 13h8" />
  ),
  sesamo: (
    <path d="M8 6h.01M12 4h.01M16 6h.01M10 10h.01M14 10h.01M8 14h.01M12 16h.01M16 14h.01" />
  ),
  solfiti: (
    <path d="M8 2h8v7c0 3-2 5-4 5s-4-2-4-5V2zM12 14v6M9 22h6" />
  ),
  lupini: (
    <path d="M12 22V12M12 12l4-4M12 12l-4-4M12 17l3-3M12 17l-3-3" />
  ),
  molluschi: (
    <path d="M12 3a9 9 0 000 18c5 0 9-4 9-9s-4-9-9-9zM4 12h16" />
  ),
};

export default function AllergenBadges({ allergens, size = 'sm', showDisclaimer = false }: Props) {
  if (allergens.length === 0 && !showDisclaimer) return null;

  const isLg = size === 'lg';
  const iconSize = isLg ? 24 : 16;

  return (
    <div className="w-full">
      {allergens.length > 0 ? (
        <ul
          aria-label="Allergeni"
          className={
            isLg
              ? 'grid grid-cols-2 sm:grid-cols-3 gap-3'
              : 'flex flex-wrap gap-1.5'
          }
        >
          {allergens.map((id) => {
            const data = ALLERGENS[id];
            if (!data) return null;

            return (
              <li
                key={id}
                className={
                  isLg
                    ? 'flex items-center gap-3 p-3 rounded-xl border border-accent/30 bg-white text-anthracite'
                    : 'flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cream-dark text-anthracite text-sm'
                }
              >
                <svg
                  aria-hidden="true"
                  width={iconSize}
                  height={iconSize}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={isLg ? 'text-accent shrink-0' : 'shrink-0'}
                >
                  {ALLERGEN_ICONS[id]}
                </svg>
                <span className="font-medium leading-none">
                  {isLg ? data.label : data.short}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-anthracite-soft italic">
          Nessun allergene indicato dal negozio.
        </p>
      )}

      {showDisclaimer && (
        <p className="text-sm text-anthracite-soft mt-3 leading-relaxed">
          {ALLERGEN_DISCLAIMER}
        </p>
      )}
    </div>
  );
}
