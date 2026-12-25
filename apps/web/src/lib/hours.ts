import type { Closure, DayHours } from './types';

export const SHOP_TIME_ZONE = 'Europe/Rome';
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const DAY_NAMES: Record<number, string> = { 0: 'Domenica', 1: 'Lunedì', 2: 'Martedì', 3: 'Mercoledì', 4: 'Giovedì', 5: 'Venerdì', 6: 'Sabato' };

export function shopClock(now: Date, timeZone = SHOP_TIME_ZONE): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const dayMap: { [key: string]: number } = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = dayMap[parts.find(p => p.type === 'weekday')!.value];
  const hour = parseInt(parts.find(p => p.type === 'hour')!.value, 10);
  const minute = parseInt(parts.find(p => p.type === 'minute')!.value, 10);
  return { day, minutes: hour * 60 + minute };
}

export function toMinutes(hhmm: string): number {
  const [hour, minute] = hhmm.split(':').map(Number);
  return hour * 60 + minute;
}

export function slotsForDay(hours: DayHours[], day: number): { open: string; close: string }[] {
  const dayHours = hours.find(h => h.day === day);
  return dayHours ? dayHours.slots : [];
}

export type OpenStatus =
  | { isOpen: true; closesAt: string }
  | { isOpen: false; nextOpen: { day: number; time: string; isToday: boolean } | null };

/** Vero se la data (YYYY-MM-DD) cade in una chiusura straordinaria, estremi compresi. */
const isClosedOn = (closures: Closure[], date: string) => closures.some((c) => c.from <= date && date <= c.to);

/** Data di calendario del negozio, spostata di `days` giorni. */
function shopDate(now: Date, timeZone: string, days: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Perché un giorno non ha fasce di ritiro: negozio chiuso, oppure aperto ma senza più orari prenotabili. */
export function noSlotsLabel(day: { date: string; closed?: boolean }, hours: DayHours[]): string {
  const [y, m, d] = day.date.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day.closed || !slotsForDay(hours, weekday).length ? 'chiuso' : 'orari finiti';
}

export function getOpenStatus(hours: DayHours[], now: Date, timeZone = SHOP_TIME_ZONE, closures: Closure[] = []): OpenStatus {
  const { day, minutes } = shopClock(now, timeZone);
  const slots = isClosedOn(closures, shopDate(now, timeZone, 0)) ? [] : slotsForDay(hours, day);

  for (const slot of slots) {
    const openMinutes = toMinutes(slot.open);
    const closeMinutes = toMinutes(slot.close);
    if (openMinutes <= minutes && minutes < closeMinutes) {
      return { isOpen: true, closesAt: slot.close };
    }
  }

  // i = 7: stesso giorno della settimana successiva (es. negozio aperto un solo giorno).
  for (let i = 0; i <= 7; i++) {
    const currentDay = (day + i) % 7;
    const daySlots = isClosedOn(closures, shopDate(now, timeZone, i)) ? [] : slotsForDay(hours, currentDay);
    for (const slot of daySlots) {
      const openMinutes = toMinutes(slot.open);
      if (i > 0 || openMinutes > minutes) {
        return { isOpen: false, nextOpen: { day: currentDay, time: slot.open, isToday: i === 0 } };
      }
    }
  }

  return { isOpen: false, nextOpen: null };
}

export function formatDaySlots(slots: { open: string; close: string }[]): string {
  if (slots.length === 0) return 'Chiuso';
  return slots.map(slot => `${slot.open}–${slot.close}`).join(' · ');
}

export function describeStatus(status: OpenStatus): string {
  if (status.isOpen) {
    return `Aperto ora · chiude alle ${status.closesAt}`;
  } else if (status.nextOpen && status.nextOpen.isToday) {
    return `Chiuso · apre alle ${status.nextOpen.time}`;
  } else if (status.nextOpen) {
    return `Chiuso · apre ${DAY_NAMES[status.nextOpen.day].toLowerCase()} alle ${status.nextOpen.time}`;
  } else {
    return 'Chiuso';
  }
}
