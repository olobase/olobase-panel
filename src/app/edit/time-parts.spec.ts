import { describe as group, expect, it } from 'vitest';

import { daysInMonth, describe, formatTime, fromEra, julianToGregorian, parseTime, toEra } from './time-parts';

group('time parts', () => {
  it('parses and formats per precision', () => {
    expect(parseTime('1815-12-10')).toMatchObject({ year: 1815, month: 12, day: 10 });
    expect(parseTime('-0500').year).toBe(-500);
    expect(formatTime({ year: 1815, month: 12, day: 10 }, 'month')).toBe('1815-12');
    expect(formatTime({ year: -500 }, 'century')).toBe('-0500');
    expect(formatTime({ year: 1815, month: 12, day: 10, hour: 14, minute: 30 }, 'minute')).toBe('1815-12-10T14:30Z');
    expect(formatTime({ year: 1815, month: 12, day: 10 }, 'second')).toBe('1815-12-10T00:00:00Z');
    expect(formatTime({ year: null }, 'year')).toBe('');
  });
  it('converts eras (astronomical years)', () => {
    expect(toEra(0)).toEqual({ year: 1, bce: true });
    expect(toEra(-500)).toEqual({ year: 501, bce: true });
    expect(fromEra(501, true)).toBe(-500);
    expect(fromEra(1815, false)).toBe(1815);
  });
  it('knows month lengths per calendar', () => {
    expect(daysInMonth(1700, 2, 'julian')).toBe(29);
    expect(daysInMonth(1700, 2, 'gregorian')).toBe(28);
    expect(daysInMonth(2000, 2, 'gregorian')).toBe(29);
  });
  it('converts Julian dates like the server', () => {
    expect(julianToGregorian(1642, 12, 25)).toEqual({ year: 1643, month: 1, day: 4 });
    expect(julianToGregorian(1582, 10, 4)).toEqual({ year: 1582, month: 10, day: 14 });
    expect(julianToGregorian(1700, 2, 29)).toEqual({ year: 1700, month: 3, day: 11 });
  });
  it('describes', () => {
    expect(describe({ year: 1815, month: 12, day: 10 }, 'day')).toBe('10 December 1815');
    expect(describe({ year: 1843 }, 'decade')).toBe('1840s');
    expect(describe({ year: 1843 }, 'century')).toBe('19th century');
    expect(describe({ year: 1900 }, 'century')).toBe('19th century');
    expect(describe({ year: -500 }, 'year')).toBe('501 BCE');
    expect(describe({ year: 1999 }, 'millennium')).toBe('2nd millennium');
    expect(describe({ year: 1815, month: 12, day: 10, hour: 14, minute: 5 }, 'minute')).toBe('10 December 1815, 14:05 UTC');
    expect(describe({ year: -2000000 }, 'million_years')).toBe('about 2 million years ago');
  });
});
