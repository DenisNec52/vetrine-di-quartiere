import type { DayHours } from '../../lib/types';
import { WEEK_ORDER, DAY_NAMES, formatDaySlots, slotsForDay, shopClock } from '../../lib/hours';

export default function OpeningHours({ hours }: { hours: DayHours[] }) {
  const today = shopClock(new Date()).day;

  return (
    <section className="py-12 px-4 bg-cream">
      <div className="max-w-2xl mx-auto">
        <h2 className="font-heading text-3xl text-anthracite mb-8">Orari</h2>
        
        <div className="overflow-hidden rounded-2xl border border-anthracite/5 shadow-sm">
          <table className="w-full border-collapse bg-transparent">
            <caption className="sr-only">Orari di apertura settimanali</caption>
            <tbody>
              {WEEK_ORDER.map((day) => {
                const isToday = day === today;
                const slots = slotsForDay(hours, day);
                const formatted = formatDaySlots(slots);
                const isClosed = slots.length === 0;

                return (
                  <tr 
                    key={day} 
                    className={`
                      transition-colors
                      ${isToday ? 'bg-white font-semibold' : 'bg-transparent'}
                      ${!isToday ? 'border-b border-anthracite/5 last:border-0' : ''}
                    `}
                  >
                    <td className="py-4 px-6 text-lg text-anthracite">
                      <div className="flex items-center gap-3">
                        <span>{DAY_NAMES[day]}</span>
                        {isToday && (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-accent text-white">
                            Oggi
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={`py-4 px-6 text-lg text-right ${isClosed ? 'text-anthracite-soft' : 'text-anthracite'}`}>
                      {formatted}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
