import { useEffect } from 'react';

export default function NotFound() {
  useEffect(() => {
    document.title = 'Pagina non trovata';
  }, []);

  return (
    <main className="min-h-screen bg-cream flex flex-col items-center justify-center p-6 text-center">
      <span className="font-heading text-9xl font-bold text-esempio-red leading-none mb-4 select-none" aria-hidden="true">
        404
      </span>
      <h1 className="font-heading text-4xl text-anthracite mb-6">
        Pagina non trovata
      </h1>
      <p className="text-lg text-anthracite-soft max-w-md leading-relaxed">
        Il negozio o la pagina che cerchi non esiste o non è più disponibile.
      </p>
    </main>
  );
}
