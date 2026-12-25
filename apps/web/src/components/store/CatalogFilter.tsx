import type { Category } from '../../lib/types';

interface CatalogFilterProps {
  categories: Category[];
  activeCategoryId: string | 'all';
  onCategoryChange: (id: string | 'all') => void;
  query: string;
  onQueryChange: (q: string) => void;
  resultCount: number;
}

export default function CatalogFilter({
  categories,
  activeCategoryId,
  onCategoryChange,
  query,
  onQueryChange,
  resultCount
}: CatalogFilterProps) {
  return (
    <div className="sticky top-0 z-20 bg-cream/95 backdrop-blur-md border-b border-cream-dark">
      <div className="max-w-7xl mx-auto">
        <nav 
          aria-label="Categorie" 
          className="flex gap-2 overflow-x-auto snap-x scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-4 px-4 sm:px-6"
        >
          <button
            type="button"
            aria-pressed={activeCategoryId === 'all'}
            onClick={() => onCategoryChange('all')}
            className={`
              flex-none snap-start min-h-11 px-5 rounded-full text-base font-medium transition-colors cursor-pointer
              ${activeCategoryId === 'all' 
                ? 'bg-accent text-white shadow-sm' 
                : 'bg-white text-anthracite border border-cream-dark hover:bg-cream-dark/50'}
            `}
          >
            Tutti
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              aria-pressed={activeCategoryId === category.id}
              onClick={() => onCategoryChange(category.id)}
              className={`
                flex-none snap-start min-h-11 px-5 rounded-full text-base font-medium transition-colors cursor-pointer
                ${activeCategoryId === category.id 
                  ? 'bg-accent text-white shadow-sm' 
                  : 'bg-white text-anthracite border border-cream-dark hover:bg-cream-dark/50'}
              `}
            >
              {category.name}
            </button>
          ))}
        </nav>

        <div className="px-4 pb-4 sm:px-6">
          <div className="relative w-full sm:max-w-md">
            <label htmlFor="product-search" className="sr-only">
              Cerca un prodotto
            </label>
            <div className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none">
              <svg 
                className="w-5 h-5 text-anthracite-soft" 
                fill="none" 
                stroke="currentColor" 
                viewBox="0 0 24 24" 
                aria-hidden="true"
              >
                <path 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                  strokeWidth={2} 
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" 
                />
              </svg>
            </div>
            <input
              id="product-search"
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Cerca: es. salsiccia"
              className="w-full h-12 pl-11 pr-4 bg-white border border-cream-dark rounded-full text-lg text-anthracite placeholder:text-anthracite-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-shadow"
            />
          </div>
        </div>

        <div aria-live="polite" className="sr-only">
          {resultCount} {resultCount === 1 ? 'prodotto trovato' : 'prodotti trovati'}
        </div>
      </div>
    </div>
  );
}
