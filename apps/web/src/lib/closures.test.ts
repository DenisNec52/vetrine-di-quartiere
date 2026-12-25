import { describe, expect, it } from 'vitest';
import { storePage } from '../seo/render';
import { describeStatus, getOpenStatus, noSlotsLabel } from './hours';
import type { DayHours, PublicStoreResponse } from './types';

const hours: DayHours[] = [2, 3, 4, 5, 6].map((day) => ({ day, slots: [{ open: '08:00', close: '19:00' }] }));
const TUESDAY_10 = new Date('2026-10-13T08:00:00Z'); // martedì 13 ottobre, 10:00 in Italia

describe('chiusure straordinarie in vetrina', () => {
  it('nel giorno di chiusura il negozio non risulta aperto', () => {
    const status = getOpenStatus(hours, TUESDAY_10, undefined, [{ from: '2026-10-13', to: '2026-10-14', note: null }]);
    expect(describeStatus(status)).toBe('Chiuso · apre giovedì alle 08:00');
  });

  it('salta i giorni di chiusura quando cerca la prossima apertura', () => {
    const status = getOpenStatus(hours, TUESDAY_10, undefined, [{ from: '2026-10-13', to: '2026-10-31', note: null }]);
    expect(describeStatus(status)).toBe('Chiuso');
  });

  it('"chiuso" solo se il negozio è chiuso, non quando gli orari di oggi sono finiti', () => {
    expect(noSlotsLabel({ date: '2026-10-13', closed: false }, hours)).toBe('orari finiti');
    expect(noSlotsLabel({ date: '2026-10-13', closed: true }, hours)).toBe('chiuso');
    expect(noSlotsLabel({ date: '2026-10-12', closed: false }, hours)).toBe('chiuso'); // lunedì di riposo
  });

  it('le anteprime scrivono le date in italiano', () => {
    const data = {
      store: {
        slug: 'prova', name: 'Prova', description: null, address: null, phone: null, openingHours: hours, latitude: null,
        longitude: null, heroImageUrl: null, kind: null, demo: false,
        closures: [{ from: '2026-12-24', to: '2026-12-24', note: null }], offer: null,
      },
      categories: [], products: [],
    } as unknown as PublicStoreResponse;
    const { body } = storePage(data, 'https://example.test');
    expect(body).toContain('Chiuso giovedì 24 dicembre');
    expect(body).not.toContain('2026-12-24');
  });
});
