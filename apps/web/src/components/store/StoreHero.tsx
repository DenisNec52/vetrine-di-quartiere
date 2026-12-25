import type { Store } from '../../lib/types';
import { isSafeUrl } from '../../lib/url';
import { Link } from 'react-router';
import { telHref, mapsHref } from '../../lib/format';
import { orderPath, storePath } from '../../lib/routes';
import ShareButton from './ShareButton';
import { cdnImage, cdnSrcSet } from '../../lib/image';

export default function StoreHero({ store }: { store: Store }) {
  const hasImage = isSafeUrl(store.heroImageUrl);

  return (
    <section className="relative w-full h-[60vh] min-h-[360px] max-h-[640px] overflow-hidden bg-cream-dark">
      {hasImage ? (
        <>
          <img
            src={cdnImage(store.heroImageUrl!, { w: 1600 })}
            srcSet={cdnSrcSet(store.heroImageUrl!, [640, 960, 1280, 1600])}
            sizes="100vw"
            alt={store.name}
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div 
            className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" 
            aria-hidden="true" 
          />
        </>
      ) : (
        <div
          className="absolute inset-0 bg-accent bg-linear-to-tr from-white/10 via-transparent to-white/10"
          aria-hidden="true"
        >
          <div className="absolute inset-0 opacity-10 [background-image:repeating-linear-gradient(45deg,transparent,transparent_20px,rgba(255,255,255,0.5)_20px,rgba(255,255,255,0.5)_40px)]" />
        </div>
      )}

      <div className="relative h-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col justify-end pb-12 sm:pb-16">
        <div className="max-w-3xl space-y-4">
          <h1 className="font-heading text-4xl sm:text-6xl text-white drop-shadow-sm font-bold leading-tight">
            {store.name}
          </h1>

          {store.theme.tagline && (
            <p className="text-xl sm:text-2xl text-white/90 font-body leading-relaxed max-w-2xl">
              {store.theme.tagline}
            </p>
          )}

          <div className="flex flex-wrap gap-4 pt-4">
            {store.onlineOrders && (
              <Link
                to={orderPath(store.slug)}
                data-track="order"
                className="inline-flex items-center justify-center min-h-[44px] bg-accent text-white px-7 py-3 rounded-full font-bold text-lg shadow-lg ring-2 ring-white/80 transition-transform active:scale-95 hover:opacity-90 focus-visible:ring-4 focus-visible:ring-white"
              >
                Ordina e ritira
              </Link>
            )}
            {store.phone && (
              <a
                href={telHref(store.phone)}
                data-track="call"
                className="inline-flex items-center justify-center min-h-[44px] bg-white text-anthracite px-6 py-3 rounded-full font-semibold text-base transition-transform active:scale-95 hover:bg-cream focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
              >
                Chiama
              </a>
            )}
            {/* Senza indirizzo né coordinate la mappa cercherebbe a caso: niente pulsante. */}
            {(store.address || Number.isFinite(store.latitude)) && (
              <a  
                href={mapsHref(store)}  
                target="_blank"  
                rel="noopener noreferrer"  
                data-track="directions"  
                className="inline-flex items-center justify-center min-h-[44px] border border-white text-white px-6 py-3 rounded-full font-semibold text-base transition-colors hover:bg-white/10 active:scale-95 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2"  
              >  
                Come arrivare  
              </a>
            )}
            <ShareButton
              title={store.name}
              text={store.theme.tagline ? `${store.name} – ${store.theme.tagline}` : `${store.name}: prodotti, orari e contatti`}
              path={storePath(store.slug)}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
