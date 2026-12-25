import { Link } from 'react-router';
import { telHref } from '../../lib/format';

// Barra fissa in basso su mobile: "Ordina" (se il negozio accetta ordini online) e "Chiama".
export default function MobileCallButton({ phone, orderHref }: { phone: string | null; orderHref?: string | null }) {
  if (!phone && !orderHref) return null;
  const base = 'flex items-center justify-center gap-2 flex-1 rounded-full py-4 text-lg font-semibold shadow-lg active:scale-[0.98] transition-transform focus-visible:ring-2 ring-accent ring-offset-2';

  return (
    <div className="sm:hidden fixed inset-x-0 bottom-0 z-30 p-3 bg-cream/95 backdrop-blur border-t border-anthracite/5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex gap-3">
      {orderHref && (
        <Link to={orderHref} data-track="order" className={`${base} bg-accent text-white`}>Ordina</Link>
      )}
      {phone && (
        <a href={telHref(phone)} data-track="call" className={`${base} ${orderHref ? 'bg-white text-anthracite border border-anthracite/10' : 'bg-accent text-white'}`}>
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
          </svg>
          {orderHref ? 'Chiama' : 'Chiama il negozio'}
        </a>
      )}
    </div>
  );
}
