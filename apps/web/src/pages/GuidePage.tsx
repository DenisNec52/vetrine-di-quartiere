import DemoBanner from '../components/store/DemoBanner';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { PublicGuideResponse } from '../lib/types';
import { api, ApiError } from '../lib/api';
import { useStoreTheme } from '../lib/theme';
import { isSafeUrl } from '../lib/url';
import { cdnImage, cdnSrcSet } from '../lib/image';
import { ALLERGENS, ALLERGEN_DISCLAIMER } from '../lib/catalog';
import { storePath } from '../lib/routes';
import ProductCard from '../components/store/ProductCard';
import HoursBar from '../components/store/HoursBar';
import MobileCallButton from '../components/store/MobileCallButton';
import NotFound from './NotFound';
import { trackVisit } from '../lib/extras';
import { useClickTracking } from '../lib/useClickTracking';

// Guida alle carni di una categoria: testi dell'owner, tagli consigliati, allergeni calcolati dai prodotti.
export default function GuidePage() {
  const { slug, categorySlug } = useParams<{ slug: string; categorySlug: string }>();
  const [data, setData] = useState<PublicGuideResponse | null>(null);
  const [error, setError] = useState<number | null>(null);

  useEffect(() => {
    if (!slug || !categorySlug) return;
    let active = true;
    api.get<PublicGuideResponse>(`/api/v1/public/stores/${encodeURIComponent(slug)}/guides/${encodeURIComponent(categorySlug)}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        trackVisit(res.store.slug, 'guide');
        document.title = `${res.category.name}: conservazione e cottura – ${res.store.name}`;
      })
      .catch((err) => { if (active) setError(err instanceof ApiError ? err.status : 500); });
    return () => { active = false; };
  }, [slug, categorySlug]);

  const themeStyle = useStoreTheme(data?.store.theme);
  useClickTracking(data?.store.slug);

  if (error) return <NotFound />;
  if (!data) return <div className="min-h-screen bg-cream animate-pulse" aria-busy="true" />;

  const { store, category, guide, products, recommendedProductIds, allergens } = data;
  const recommended = products.filter((p) => recommendedProductIds.includes(p.id));
  const paragraphs = (text: string) => text.split(/\n+/).filter((p) => p.trim()).map((p, i) => <p key={i} className={i ? 'mt-4' : ''}>{p}</p>);

  return (
    <div style={themeStyle} className="min-h-screen bg-cream font-body text-anthracite pb-24 sm:pb-12">
      <DemoBanner store={store} />
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-cream-dark">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link to={storePath(store.slug)} className="flex items-center gap-2 text-anthracite-soft hover:text-accent font-medium">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            <span className="truncate max-w-[200px] sm:max-w-none">{store.name}</span>
          </Link>
          <div className="hidden md:block"><HoursBar hours={store.openingHours} phone={store.phone} closures={store.closures} /></div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-6 sm:pt-10 space-y-12">
        <section>
          <span className="text-accent font-bold uppercase tracking-widest text-sm">Guida alle carni</span>
          <h1 className="font-heading text-4xl sm:text-5xl mt-2 mb-6">{category.name}</h1>
          {isSafeUrl(guide.imageUrl) && (
            <img src={cdnImage(guide.imageUrl!, { w: 1280, h: 720 })} srcSet={cdnSrcSet(guide.imageUrl!, [640, 960, 1280], 16 / 9)}
              sizes="(min-width: 768px) 768px, 100vw" width={1280} height={720} alt="" decoding="async"
              className="w-full aspect-[16/9] object-cover rounded-3xl mb-8 shadow-sm" />
          )}
          <div className="text-xl leading-relaxed text-anthracite-soft">{paragraphs(guide.intro)}</div>
        </section>

        <section>
          <h2 className="font-heading text-3xl mb-4">Conservazione</h2>
          <div className="text-lg leading-relaxed text-anthracite-soft">{paragraphs(guide.storage)}</div>
        </section>

        <section>
          <h2 className="font-heading text-3xl mb-4">Come cucinarlo: {guide.cookingName}</h2>
          <div className="text-lg leading-relaxed text-anthracite-soft">{paragraphs(guide.cookingText)}</div>
          {recommended.length > 0 && (
            <>
              <h3 className="font-bold text-xl mt-8 mb-4">Tagli consigliati</h3>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {recommended.map((p) => <ProductCard key={p.id} product={p} storeSlug={store.slug} />)}
              </div>
            </>
          )}
        </section>

        <section className="rounded-2xl border-2 border-accent bg-white p-6 shadow-sm" aria-labelledby="allergens-title">
          <h2 id="allergens-title" className="text-xl font-bold mb-3">Allergeni dei prodotti {category.name.toLowerCase()}</h2>
          {allergens.status === 'none' && <p>Nessun allergene nei prodotti di questa categoria.</p>}
          {allergens.allergens.length > 0 && (
            <>
              <p className="mb-2">{allergens.status === 'incomplete' ? 'Allergeni indicati finora:' : 'Presenti in almeno un prodotto:'}</p>
              <ul className="list-disc pl-6 mb-2">
                {allergens.allergens.map((a) => <li key={a}>{ALLERGENS[a]?.label ?? a}</li>)}
              </ul>
            </>
          )}
          {allergens.status === 'incomplete' && (
            <p className="font-bold text-amber-900">Dati sugli allergeni incompleti: chiedi al banco.</p>
          )}
          <p className="mt-3 text-sm text-anthracite-soft">{ALLERGEN_DISCLAIMER}</p>
        </section>

        {products.length > 0 && (
          <section>
            <h2 className="font-heading text-3xl mb-6">Tutti i prodotti {category.name.toLowerCase()}</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => <ProductCard key={p.id} product={p} storeSlug={store.slug} />)}
            </div>
          </section>
        )}
      </main>

      {store.phone && <MobileCallButton phone={store.phone} />}
    </div>
  );
}
