import { Link } from 'react-router';
import type { Store } from '../../lib/types';
import { telHref } from '../../lib/format';
import { orderPath } from '../../lib/routes';
import StoreMap from './StoreMap';

export default function ContactSection({ store, showMap }: { store: Store; showMap: boolean }) {
  return (
    <section className="py-12 space-y-8" aria-labelledby="contact-heading">
      <div className="space-y-4">
        <h2 id="contact-heading" className="font-heading text-3xl text-anthracite">
          Dove siamo
        </h2>
        <div className="flex flex-col gap-2">
          <p className="text-xl text-anthracite">
            {store.address}
          </p>
          {store.phone && (
            <a
              href={telHref(store.phone)}
              data-track="call"
              className="text-2xl font-semibold text-accent hover:underline decoration-2 underline-offset-8 w-fit focus-visible:ring-2 ring-accent rounded-lg"
            >
              {store.phone}
            </a>
          )}
        </div>
        <p className="text-anthracite-soft text-lg">
          {store.onlineOrders ? (
            <>Si ordina in negozio, per telefono oppure{' '}
              <Link to={orderPath(store.slug)} data-track="order" className="text-accent font-semibold underline underline-offset-4">online, con ritiro in negozio</Link>.</>
          ) : 'Si ordina in negozio o per telefono.'}
        </p>
      </div>

      {showMap && <StoreMap store={store} />}
    </section>
  );
}
