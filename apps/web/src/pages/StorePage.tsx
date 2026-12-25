import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router';
import type { PublicStoreResponse } from '../lib/types';
import { api, ApiError } from '../lib/api';
import { useStoreTheme } from '../lib/theme';
import { guidePath, orderPath, storeLoginPath } from '../lib/routes';
import { filterProducts } from '../lib/filterProducts';
import DemoBanner from '../components/store/DemoBanner';
import StoreHero from '../components/store/StoreHero';
import HoursBar from '../components/store/HoursBar';
import CatalogFilter from '../components/store/CatalogFilter';
import ProductCard from '../components/store/ProductCard';
import OpeningHours from '../components/store/OpeningHours';
import ContactSection from '../components/store/ContactSection';
import MobileCallButton from '../components/store/MobileCallButton';
import StoreNotices from '../components/store/StoreNotices';
import { trackVisit } from '../lib/extras';
import { useClickTracking } from '../lib/useClickTracking';
import { isSafeUrl } from '../lib/url';
import NotFound from './NotFound';

export default function StorePage() {
  const { slug } = useParams();
  const [data, setData] = useState<PublicStoreResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<string | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const themeStyle = useStoreTheme(data?.store.theme);
  useClickTracking(data?.store.slug);

  useEffect(() => {
    let ignore = false;
    setLoading(true);

    api.get<PublicStoreResponse>(`/api/v1/public/stores/${encodeURIComponent(slug ?? '')}`)
      .then((res) => {
        if (!ignore) {
          setData(res);
          trackVisit(res.store.slug, 'store');
          setError(null);
          document.title = `${res.store.name}${res.store.address ? ` – ${res.store.address}` : ''}`;
        }
      })
      .catch((err) => {
        if (!ignore) setError(err);
      })
      .finally(() => {
        if (!ignore) setLoading(ignore);
      });

    return () => {
      ignore = true;
    };
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-cream motion-safe:animate-pulse" aria-busy="true">
        <div className="h-64 sm:h-96 bg-cream-dark w-full" />
        <div className="max-w-6xl mx-auto px-4 py-12">
          <div className="h-10 bg-cream-dark w-48 mb-8 rounded-lg" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-80 bg-white rounded-2xl shadow-sm" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error instanceof ApiError && error.status === 404) {
    return <NotFound />;
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-4 text-center">
        <h1 className="font-heading text-3xl mb-4">Si è verificato un errore</h1>
        <p className="text-anthracite-soft mb-8">Non è stato possibile caricare la vetrina.</p>
        <button
          onClick={() => window.location.reload()}
          className="px-6 py-3 bg-anthracite text-white rounded-xl font-medium hover:opacity-90 transition-opacity"
        >
          Riprova
        </button>
      </div>
    );
  }

  const { store, categories, products } = data;
  const { theme } = store;

  const categoriesWithProducts = categories
    .filter(cat => products.some(p => p.categoryId === cat.id))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const uncategorizedProducts = products
    .filter(p => !p.categoryId)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const filtered = filterProducts(products, activeCategoryId, searchQuery);
  const isFiltering = searchQuery.length > 0 || activeCategoryId !== 'all';
  const aboutText = theme.about || store.description;

  return (
    <div style={themeStyle} className="min-h-screen bg-cream font-body text-anthracite pb-24 sm:pb-0">
      <DemoBanner store={store} />
      <StoreHero store={store} />
      <StoreNotices store={store} />
      
      {theme.sections.hours && (
        <HoursBar hours={store.openingHours} phone={store.phone} closures={store.closures} />
      )}

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        {aboutText && (
          <section className="py-12 border-b border-cream-dark">
            <div className="max-w-3xl">
              <h2 className="font-heading text-3xl mb-6">Chi siamo</h2>
              <div className="text-xl leading-relaxed text-anthracite-soft">
                {aboutText.split('\n').filter(Boolean).map((para, i) => (
                  <p key={i} className="mb-4 last:mb-0">{para}</p>
                ))}
              </div>
            </div>
          </section>
        )}

        {theme.sections.products && (
          <section className="py-12">
            <CatalogFilter
              categories={categoriesWithProducts}
              activeCategoryId={activeCategoryId}
              onCategoryChange={setActiveCategoryId}
              query={searchQuery}
              onQueryChange={setSearchQuery}
              resultCount={filtered.length}
            />

            {isFiltering ? (
              <div className="mt-8">
                {filtered.length > 0 ? (
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {filtered.map(product => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        storeSlug={store.slug}
                        categoryName={categories.find(c => c.id === product.categoryId)?.name}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-24">
                    <p className="text-xl text-anthracite-soft mb-6">Nessun prodotto trovato.</p>
                    <button
                      onClick={() => { setSearchQuery(''); setActiveCategoryId('all'); }}
                      className="text-accent font-medium underline underline-offset-4"
                    >
                      Mostra tutti
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-12 space-y-16">
                {categoriesWithProducts.map(cat => (
                  <section key={cat.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 mb-8">
                      <h2 className="font-heading text-3xl">{cat.name}</h2>
                      {data.guides?.some((g) => g.categoryId === cat.id) && (
                        <Link to={guidePath(store.slug, cat.slug)} className="font-bold text-accent underline underline-offset-4 hover:opacity-80">
                          Guida: conservazione, cottura e allergeni →
                        </Link>
                      )}
                    </div>
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {products
                        .filter(p => p.categoryId === cat.id)
                        .sort((a, b) => a.sortOrder - b.sortOrder)
                        .map(product => (
                          <ProductCard
                            key={product.id}
                            product={product}
                            storeSlug={store.slug}
                          />
                        ))}
                    </div>
                  </section>
                ))}

                {uncategorizedProducts.length > 0 && (
                  <section>
                    <h2 className="font-heading text-3xl mb-8">Altri prodotti</h2>
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {uncategorizedProducts.map(product => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          storeSlug={store.slug}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </section>
        )}

        <section className="py-12 grid lg:grid-cols-2 gap-12 border-t border-cream-dark">
          {theme.sections.hours && (
            <OpeningHours hours={store.openingHours} />
          )}
          {theme.sections.contacts && (
            <ContactSection store={store} showMap={theme.sections.map} />
          )}
          {isSafeUrl(store.reviewUrl) && (
            <div className="lg:col-span-2">
              <a href={store.reviewUrl!} target="_blank" rel="noopener noreferrer" data-track="review"
                className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-accent px-6 py-3 font-bold text-accent hover:bg-accent hover:text-white">
                <span aria-hidden="true">★</span> Ti siamo piaciuti? Lascia una recensione su Google
              </a>
            </div>
          )}
        </section>
      </main>

      <footer className="bg-white py-12 border-t border-cream-dark">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 text-center">
          <p className="text-anthracite-soft text-sm mb-4">
            {store.onlineOrders
              ? 'Ordini online con ritiro in negozio: si paga al banco, il prezzo finale dipende dal peso.'
              : 'Vetrina informativa: niente acquisti online. Si ordina in negozio o per telefono.'}
          </p>
          <Link to={storeLoginPath(store.slug)} className="text-anthracite-soft text-sm hover:text-accent hover:underline">
            Area riservata
          </Link>
        </div>
      </footer>

      <MobileCallButton
        phone={theme.sections.contacts ? store.phone : null}
        orderHref={store.onlineOrders ? orderPath(store.slug) : null}
      />
    </div>
  );
}
