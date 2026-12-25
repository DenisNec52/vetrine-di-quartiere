import DemoBanner from '../components/store/DemoBanner';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { PublicProductResponse } from '../lib/types';
import { api, ApiError } from '../lib/api';
import { useStoreTheme } from '../lib/theme';
import { isSafeUrl } from '../lib/url';
import { formatPrice, telHref } from '../lib/format';
import { cdnImage, cdnSrcSet } from '../lib/image';
import AllergenBadges from '../components/store/AllergenBadges';
import HoursBar from '../components/store/HoursBar';
import MobileCallButton from '../components/store/MobileCallButton';
import NotFound from './NotFound';
import { orderPath, productPath, storePath } from '../lib/routes';
import { useClickTracking } from '../lib/useClickTracking';
import ShareButton from '../components/store/ShareButton';
import { trackVisit } from '../lib/extras';

export default function ProductPage() {
  const { slug, productSlug } = useParams<{ slug: string; productSlug: string }>();
  const [data, setData] = useState<PublicProductResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<number | null>(null);
  useClickTracking(data?.store.slug);

  useEffect(() => {
    let active = true;
    if (!slug || !productSlug) return;

    setLoading(true);
    api.get<PublicProductResponse>(`/api/v1/public/stores/${encodeURIComponent(slug)}/products/${encodeURIComponent(productSlug)}`)
      .then((res) => {
        if (active) {
          setData(res);
          trackVisit(res.store.slug, 'product', res.product.slug);
          document.title = `${res.product.name} – ${res.store.name}`;
        }
      })
      .catch((err) => {
        if (active) {
          if (err instanceof ApiError) {
            setError(err.status);
          } else {
            setError(500);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [slug, productSlug]);

  const themeStyle = useStoreTheme(data?.store.theme);

  if (loading) {
    return (
      <div className="min-h-screen bg-cream animate-pulse">
        <div className="h-14 bg-white border-b border-cream-dark" />
        <div className="max-w-5xl mx-auto mt-8 px-4">
          <div className="aspect-[16/10] bg-cream-dark rounded-3xl mb-8" />
          <div className="h-8 bg-cream-dark w-1/3 mb-4 rounded" />
          <div className="h-12 bg-cream-dark w-2/3 mb-8 rounded" />
          <div className="space-y-4">
            <div className="h-4 bg-cream-dark rounded" />
            <div className="h-4 bg-cream-dark rounded" />
            <div className="h-4 bg-cream-dark w-1/2 rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (error === 404 || !data) {
    return <NotFound />;
  }

  const { store, product, category } = data;
  const priceDisplay = formatPrice(product.priceCents, product.unit);

  const renderMultiLine = (text: string | null) => {
    if (!text) return null;
    return text.split('\n').filter(p => p.trim() !== '').map((para, i) => (
      <p key={i} className={i > 0 ? 'mt-4' : ''}>
        {para}
      </p>
    ));
  };

  return (
    <div style={themeStyle} className="min-h-screen bg-cream font-body text-anthracite pb-24 sm:pb-12">
      <DemoBanner store={store} />
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-cream-dark">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link 
            to={storePath(store.slug)}
            className="flex items-center gap-2 text-anthracite-soft hover:text-accent transition-colors font-medium"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            <span className="truncate max-w-[200px] sm:max-w-none">{store.name}</span>
          </Link>
          <div className="hidden md:block">
            <HoursBar hours={store.openingHours} phone={store.phone} closures={store.closures} />
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 sm:pt-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12">
          {/* Image Section */}
          <section>
            <div className="aspect-[4/3] lg:aspect-[1/1] overflow-hidden rounded-2xl sm:rounded-3xl bg-cream-dark shadow-sm">
              {isSafeUrl(product.imageUrl) ? (
                <img
                  src={cdnImage(product.imageUrl, { w: 1000, h: 1000 })}
                  srcSet={cdnSrcSet(product.imageUrl, [480, 720, 1000, 1400], 1)}
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  width={1000}
                  height={1000}
                  alt={product.imageAlt || product.name}
                  fetchPriority="high"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-anthracite-soft/20">
                  <svg className="w-24 h-24" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
              )}
            </div>
          </section>

          {/* Details Section */}
          <section className="flex flex-col">
            {category && (
              <span className="text-accent font-bold uppercase tracking-widest text-sm mb-2">
                {category.name}
              </span>
            )}
            <h1 className="font-heading text-4xl sm:text-5xl lg:text-6xl text-anthracite mb-4 leading-tight">
              {product.name}
            </h1>

            <div className="flex items-center gap-4 mb-8">
              {product.isAvailable ? (
                <span className="text-2xl font-bold text-anthracite">
                  {priceDisplay || "Prezzo in negozio"}
                </span>
              ) : (
                <span className="px-3 py-1 bg-cream-dark text-anthracite-soft rounded-full text-sm font-bold uppercase tracking-wide">
                  Non disponibile
                </span>
              )}
            </div>

            {product.description && (
              <div className="text-xl text-anthracite-soft leading-relaxed mb-10">
                {renderMultiLine(product.description)}
              </div>
            )}

            {/* Allergens Box */}
            <div className="rounded-2xl border-2 border-accent bg-white p-6 mb-10 shadow-sm">
              <div className="flex items-center gap-3 mb-4">
                <svg className="w-6 h-6 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <h2 className="text-xl font-bold">Allergeni</h2>
              </div>
              <AllergenBadges allergens={product.allergens} size="lg" showDisclaimer />
            </div>

            {/* Additional Info */}
            <div className="space-y-10">
              {product.ingredients && (
                <div>
                  <h2 className="font-heading text-3xl mb-4">Composizione</h2>
                  <div className="text-lg leading-relaxed text-anthracite-soft">
                    {renderMultiLine(product.ingredients)}
                  </div>
                </div>
              )}

              {product.cookingTips && (
                <div>
                  <h2 className="font-heading text-3xl mb-4">Come cucinarlo</h2>
                  <div className="text-lg leading-relaxed text-anthracite-soft">
                    {renderMultiLine(product.cookingTips)}
                  </div>
                </div>
              )}
            </div>

            {/* CTA */}
            <div className="mt-12 p-8 rounded-3xl bg-white border border-cream-dark text-center">
              <p className="text-lg mb-6">Vuoi prenotare questo prodotto o ricevere più informazioni?</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
              {store.onlineOrders && (
                <Link to={orderPath(store.slug)} data-track="order"
                  className="inline-flex items-center justify-center px-8 py-4 bg-accent text-white rounded-full font-bold text-lg hover:opacity-90 transition-opacity focus-visible:ring-4 ring-accent/30">
                  Ordina e ritira
                </Link>
              )}
              {store.phone && (
                <a
                  href={telHref(store.phone)}
                  data-track="call"
                  className={`inline-flex items-center justify-center gap-3 px-8 py-4 rounded-full font-bold text-lg transition-opacity focus-visible:ring-4 ring-accent/30 ${store.onlineOrders ? 'border-2 border-accent text-accent hover:bg-cream' : 'bg-accent text-white hover:opacity-90'}`}
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                  </svg>
                  Chiama il negozio
                </a>
              )}
              <ShareButton variant="outline" title={`${product.name} – ${store.name}`}
                text={`${product.name} da ${store.name}`}
                path={productPath(store.slug, product.slug)} />
              </div>
            </div>
          </section>
        </div>
      </main>

      <MobileCallButton phone={store.phone} orderHref={store.onlineOrders ? orderPath(store.slug) : null} />
    </div>
  );
}
