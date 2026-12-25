import { useState } from 'react';
import type { Store } from '../../lib/types';
import { mapsHref } from '../../lib/format';

export default function StoreMap({ store }: { store: Store }) {
  const [showIframe, setShowIframe] = useState(false);
  const lat = store.latitude;
  const lon = store.longitude;
  const hasCoords = lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon);

  if (showIframe && hasCoords) {
    const bbox = `${lon - 0.004}%2C${lat - 0.0025}%2C${lon + 0.004}%2C${lat + 0.0025}`;
    return (
      <iframe
        title={`Mappa: ${store.name}`}
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
        className="w-full aspect-[16/9] rounded-2xl border-0"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lon}`}
      />
    );
  }

  return (
    <div className="relative flex flex-col items-center justify-center p-6 text-center aspect-[16/9] rounded-2xl bg-cream-dark overflow-hidden">
      <svg 
        className="w-10 h-10 mb-4 text-anthracite/30" 
        fill="none" 
        stroke="currentColor" 
        viewBox="0 0 24 24" 
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
      
      <p className="text-lg font-medium mb-6 text-anthracite max-w-md">
        {store.address}
      </p>

      <div className="flex flex-wrap justify-center gap-3">
        {hasCoords && (
          <button
            type="button"
            onClick={() => setShowIframe(true)}
            className="px-6 py-3 bg-accent text-white rounded-full font-semibold hover:opacity-90 transition-opacity cursor-pointer focus-visible:ring-2 ring-accent ring-offset-2"
          >
            Mostra mappa
          </button>
        )}
        <a
          href={mapsHref(store)}
          target="_blank"
          rel="noopener noreferrer"
          data-track="directions"
          className="px-6 py-3 bg-white text-anthracite border border-anthracite/10 rounded-full font-semibold hover:bg-white/80 transition-colors focus-visible:ring-2 ring-accent ring-offset-2"
        >
          Apri in Google Maps
        </a>
      </div>

      {hasCoords && (
        <p className="mt-4 text-sm text-anthracite-soft">
          La mappa viene caricata da OpenStreetMap solo dopo il clic.
        </p>
      )}
    </div>
  );
}
