import { useState, useEffect } from 'react';
import type { Closure, DayHours } from '../../lib/types';
import { getOpenStatus, describeStatus } from '../../lib/hours';
import { telHref } from '../../lib/format';

export default function HoursBar({ hours, phone, closures }: { hours: DayHours[]; phone: string | null; closures?: Closure[] }) {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(new Date());
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  const status = getOpenStatus(hours, now, undefined, closures);
  const statusText = describeStatus(status);

  return (
    <div className="w-full bg-cream-dark border-y border-anthracite/5" role="status">
      <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span 
            className={`w-2.5 h-2.5 rounded-full motion-safe:animate-pulse ${status.isOpen ? 'bg-green-700' : 'bg-anthracite-soft'}`} 
            aria-hidden="true" 
          />
          <span className="text-base font-semibold text-anthracite">
            {statusText}
          </span>
        </div>

        {phone && (
          <a 
            href={telHref(phone)}
            data-track="call"
            className="hidden md:flex items-center gap-2 text-anthracite hover:text-accent transition-colors group"
            aria-label={`Chiama il negozio: ${phone}`}
          >
            <svg 
              className="w-5 h-5 text-anthracite group-hover:text-accent transition-colors" 
              fill="none" 
              stroke="currentColor" 
              viewBox="0 0 24 24" 
              aria-hidden="true"
            >
              <path 
                strokeLinecap="round" 
                strokeLinejoin="round" 
                strokeWidth={2} 
                d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" 
              />
            </svg>
            <span className="text-base font-medium">{phone}</span>
          </a>
        )}
      </div>
    </div>
  );
}
