import { describe, it, expect } from 'vitest';
import { shopClock, toMinutes, slotsForDay, getOpenStatus, formatDaySlots, describeStatus } from './hours';
import type { DayHours } from './types';

const butcherHours: DayHours[] = [
  { day: 2, slots: [{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }] },
  { day: 3, slots: [{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }] },
  { day: 4, slots: [{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }] },
  { day: 5, slots: [{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }] },
  { day: 6, slots: [{ open: '08:00', close: '13:00' }, { open: '15:30', close: '19:00' }] },
];

describe('shopClock', () => {
  it('should return correct day and minutes for a given date', () => {
    const date = new Date('2026-10-13T08:00:00Z'); // Rome 10:00
    expect(shopClock(date)).toEqual({ day: 2, minutes: 600 });
  });
});

describe('toMinutes', () => {
  it('should convert "HH:MM" to minutes', () => {
    expect(toMinutes('08:00')).toBe(480);
    expect(toMinutes('13:00')).toBe(780);
  });
});

describe('slotsForDay', () => {
  it('should return slots for a given day', () => {
    expect(slotsForDay(butcherHours, 2)).toEqual([{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }]);
    expect(slotsForDay(butcherHours, 0)).toEqual([]);
  });
});

describe('getOpenStatus', () => {
  it('should return open status for a given date', () => {
    const openDate = new Date('2026-10-13T08:00:00Z'); // Rome 10:00
    expect(getOpenStatus(butcherHours, openDate)).toEqual({ isOpen: true, closesAt: '13:00' });

    const closedDate = new Date('2026-10-13T12:30:00Z'); // Rome 14:30
    expect(getOpenStatus(butcherHours, closedDate)).toEqual({ isOpen: false, nextOpen: { day: 2, time: '16:00', isToday: true } });

    const closedExactDate = new Date('2026-10-13T13:00:00Z'); // Rome 15:00
    expect(getOpenStatus(butcherHours, closedExactDate)).toEqual({ isOpen: false, nextOpen: { day: 2, time: '16:00', isToday: true } });

    const closedSaturdayDate = new Date('2026-10-17T18:00:00Z'); // Rome 20:00
    expect(getOpenStatus(butcherHours, closedSaturdayDate)).toEqual({ isOpen: false, nextOpen: { day: 2, time: '08:00', isToday: false } });

    const closedMondayDate = new Date('2026-10-12T10:00:00Z'); // Rome 12:00
    expect(getOpenStatus(butcherHours, closedMondayDate)).toEqual({ isOpen: false, nextOpen: { day: 2, time: '08:00', isToday: false } });

    const openSaturdayDate = new Date('2026-10-17T14:00:00Z'); // Rome 16:00
    expect(getOpenStatus(butcherHours, openSaturdayDate)).toEqual({ isOpen: true, closesAt: '19:00' });

    expect(getOpenStatus([], new Date('2026-10-13T08:00:00Z'))).toEqual({ isOpen: false, nextOpen: null });
  });
});

describe('formatDaySlots', () => {
  it('should format day slots correctly', () => {
    expect(formatDaySlots([{ open: '08:00', close: '13:00' }, { open: '16:00', close: '19:30' }])).toBe('08:00–13:00 · 16:00–19:30');
    expect(formatDaySlots([])).toBe('Chiuso');
  });
});

describe('describeStatus', () => {
  it('should describe status correctly', () => {
    expect(describeStatus({ isOpen: true, closesAt: '13:00' })).toBe('Aperto ora · chiude alle 13:00');
    expect(describeStatus({ isOpen: false, nextOpen: { day: 2, time: '16:00', isToday: true } })).toBe('Chiuso · apre alle 16:00');
    expect(describeStatus({ isOpen: false, nextOpen: { day: 2, time: '08:00', isToday: false } })).toBe('Chiuso · apre martedì alle 08:00');
    expect(describeStatus({ isOpen: false, nextOpen: null })).toBe('Chiuso');
  });
});
