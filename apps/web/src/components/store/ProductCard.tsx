import type { Product } from '../../lib/types';
import { Link } from 'react-router';
import { isSafeUrl } from '../../lib/url';
import { formatPrice } from '../../lib/format';
import { cdnImage, cdnSrcSet } from '../../lib/image';
import AllergenBadges from './AllergenBadges';
import { productPath } from '../../lib/routes';

interface ProductCardProps {
  product: Product;
  storeSlug: string;
  categoryName?: string;
}

export default function ProductCard({ product, storeSlug, categoryName }: ProductCardProps) {
  const priceLabel = formatPrice(product.priceCents, product.unit);
  const hasImage = isSafeUrl(product.imageUrl);

  const cardClasses = `
    group flex flex-col h-full bg-white rounded-2xl shadow-sm overflow-hidden
    hover:shadow-md motion-safe:transition-shadow
    ${!product.isAvailable ? 'opacity-70' : ''}
  `.trim();

  const content = (
    <>
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream-dark">
        {hasImage ? (
          <img
            src={cdnImage(product.imageUrl!, { w: 640, h: 480 })}
            srcSet={cdnSrcSet(product.imageUrl!, [320, 480, 640, 960], 4 / 3)}
            sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
            width={640}
            height={480}
            alt={product.imageAlt || product.name}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
            <svg
              className="w-12 h-12 text-accent/40 mb-3"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
            {categoryName && (
              <span className="text-[10px] uppercase tracking-widest text-anthracite-soft font-semibold">
                {categoryName}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col flex-1 p-5">
        <h3 className="font-heading text-2xl text-anthracite mb-1 leading-tight">
          {product.name}
        </h3>

        {product.description && (
          <p className="text-anthracite-soft text-base line-clamp-1 mb-3">
            {product.description}
          </p>
        )}

        <div className="mb-4">
          <AllergenBadges allergens={product.allergens} size="sm" />
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2">
          {priceLabel ? (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-medium bg-cream text-anthracite">
              {priceLabel}
            </span>
          ) : (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-medium bg-cream text-anthracite-soft italic">
              Prezzo in negozio
            </span>
          )}

          {!product.isAvailable && (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-medium bg-esempio-red/10 text-esempio-red">
              Non disponibile
            </span>
          )}
        </div>

        {product.pagePublished && (
          <div className="mt-5 flex items-center text-accent font-medium text-sm">
            <span>Scopri di più</span>
            <span className="ml-1 transition-transform group-hover:translate-x-1" aria-hidden="true">→</span>
          </div>
        )}
      </div>
    </>
  );

  if (product.pagePublished) {
    return (
      <Link
        to={productPath(storeSlug, product.slug)}
        className={cardClasses}
        aria-label={`Scopri di più su ${product.name}`}
      >
        {content}
      </Link>
    );
  }

  return (
    <article className={cardClasses}>
      {content}
    </article>
  );
}
