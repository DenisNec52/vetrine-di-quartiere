import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { LOGIN_PATH, storePath } from '../lib/routes';
import { cdnImage } from '../lib/image';
import { isSafeUrl } from '../lib/url';
import { STORE_KIND_LABEL, type DirectoryResponse, type DirectoryStore } from '../lib/types';

// Home della piattaforma: cosa offre e l'elenco dei negozi attivi (dall'API, non scritto nel codice).
const POINTS = [
  { title: 'Prodotti e prezzi', text: 'Il banco sempre aggiornato, con allergeni e consigli di cottura.' },
  { title: 'Orari e contatti', text: 'Aperto adesso? Chiama o trova la strada con un tocco.' },
  { title: 'Ordina e ritira', text: 'Nei negozi che lo offrono: prenoti online e paghi al banco.' },
];

export default function Home() {
  const [stores, setStores] = useState<DirectoryStore[] | null>(null);

  useEffect(() => {
    let active = true;
    api.get<DirectoryResponse>('/api/v1/public/directory')
      .then((r) => { if (active) setStores(r.stores); })
      .catch(() => { if (active) setStores([]); });
    return () => { active = false; };
  }, []);

  return (
    <div className="min-h-screen bg-cream flex flex-col">
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
        <header className="text-center max-w-3xl mx-auto">
          <h1 className="font-heading text-5xl md:text-7xl text-anthracite mb-6 tracking-tight">
            Vetrine di quartiere
          </h1>
          <p className="text-xl md:text-2xl text-anthracite-soft leading-relaxed">
            Le botteghe sotto casa, online. Scopri prodotti, prezzi, orari e allergeni dei tuoi negozi di fiducia
            e, dove è possibile, ordina e ritira al banco.
          </p>
        </header>

        <ul className="mt-14 grid gap-4 sm:grid-cols-3">
          {POINTS.map((p) => (
            <li key={p.title} className="bg-white rounded-2xl p-6 border border-cream-dark">
              <h2 className="font-heading text-2xl text-anthracite mb-2">{p.title}</h2>
              <p className="text-anthracite-soft">{p.text}</p>
            </li>
          ))}
        </ul>

        <section className="mt-16" aria-labelledby="stores-title">
          <h2 id="stores-title" className="text-sm font-bold uppercase tracking-widest text-anthracite-soft mb-6 text-center">
            I negozi
          </h2>
          {stores === null ? (
            <div className="grid gap-6 sm:grid-cols-2" aria-busy="true">
              {[0, 1].map((i) => <div key={i} className="h-64 rounded-2xl bg-cream-dark motion-safe:animate-pulse" />)}
            </div>
          ) : stores.length === 0 ? (
            <p className="text-center text-anthracite-soft">I negozi saranno presto online.</p>
          ) : (
            <ul className="grid gap-6 sm:grid-cols-2">
              {stores.map((s) => (
                <li key={s.slug}>
                  <Link
                    to={storePath(s.slug)}
                    className="group block h-full bg-white rounded-2xl shadow-sm border border-cream-dark overflow-hidden transition-all hover:shadow-md hover:-translate-y-1 focus-visible:ring-2 ring-esempio-red outline-none"
                  >
                    <div className="aspect-[16/9] bg-cream-dark overflow-hidden">
                      {isSafeUrl(s.heroImageUrl) && (
                        <img src={cdnImage(s.heroImageUrl, { w: 800, h: 450 })} width={800} height={450} alt=""
                          loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="p-6">
                      {s.demo && (
                        <p className="mb-2 inline-block rounded-full bg-anthracite px-3 py-1 text-sm font-medium text-white">Negozio dimostrativo</p>
                      )}
                      {s.kind && s.kind !== 'altro' && (
                        <p className="text-xs uppercase tracking-widest font-semibold text-anthracite-soft mb-1">{STORE_KIND_LABEL[s.kind]}</p>
                      )}
                      <h3 className="font-heading text-3xl text-anthracite group-hover:text-esempio-red transition-colors">{s.name}</h3>
                      {s.address && <p className="mt-1 text-lg text-anthracite-soft">{s.address}</p>}
                      <p className="mt-4 font-medium text-esempio-red">Visita la vetrina <span aria-hidden="true">→</span></p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <footer className="p-8 text-center border-t border-cream-dark">
        <Link
          to={LOGIN_PATH}
          className="text-anthracite-soft hover:text-anthracite text-sm font-medium transition-colors focus-visible:ring-2 ring-esempio-red rounded px-2 py-1 outline-none"
        >
          Area riservata
        </Link>
      </footer>
    </div>
  );
}
