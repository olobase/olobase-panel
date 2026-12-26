/**
 * Time values in parts: the rules of the server (astronomical years, month
 * lengths per calendar), plus a readable description for people.
 */

import type { TimePrecision } from '../core/models';

export type Calendar = 'gregorian' | 'julian';

export const PRECISIONS = [
  'billion_years', 'hundred_million_years', 'ten_million_years', 'million_years',
  'hundred_thousand_years', 'ten_thousand_years', 'millennium', 'century', 'decade',
  'year', 'month', 'day', 'hour', 'minute', 'second',
] as const satisfies readonly TimePrecision[];
export type Precision = TimePrecision;

export interface TimeParts {
  /** Astronomical: 0 is 1 BCE, -500 is 501 BCE. */
  year: number | null;
  month?: number;
  day?: number;
  hour?: number;
  minute?: number;
  second?: number;
}

/** How fine a precision is: year = 9, month = 10, … */
export function rank(p: string): number {
  return PRECISIONS.indexOf(p as Precision);
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** `"-0500"`, `"1815-12-10T14:30Z"` → parts; `null` year when unreadable. */
export function parseTime(value: string): TimeParts {
  const m = /^(-)?(\d{1,16})(?:-(\d{2}))?(?:-(\d{2}))?(?:T(\d{2})(?::(\d{2}))?(?::(\d{2}))?Z?)?$/.exec(value.trim());
  if (!m) return { year: null };
  const n = (s?: string) => (s === undefined ? undefined : Number(s));
  return {
    year: Number(m[2]) * (m[1] ? -1 : 1),
    month: n(m[3]),
    day: n(m[4]),
    hour: n(m[5]),
    minute: n(m[6]),
    second: n(m[7]),
  };
}

const pad = (n: number | undefined, w = 2) => String(n ?? 1).padStart(w, '0');

/** The value the server expects for a precision: as many parts as it needs. */
export function formatTime(p: TimeParts, precision: string): string {
  if (p.year === null || !Number.isFinite(p.year)) return '';
  const y = `${p.year < 0 ? '-' : ''}${pad(Math.abs(p.year), 4)}`;
  const r = rank(precision);
  if (r < rank('month')) return y;
  const ym = `${y}-${pad(p.month)}`;
  if (r === rank('month')) return ym;
  const ymd = `${ym}-${pad(p.day)}`;
  if (r === rank('day')) return ymd;
  const h = pad(p.hour ?? 0);
  if (r === rank('hour')) return `${ymd}T${h}Z`;
  const hm = `${h}:${pad(p.minute ?? 0)}`;
  if (r === rank('minute')) return `${ymd}T${hm}Z`;
  return `${ymd}T${hm}:${pad(p.second ?? 0)}Z`;
}

/** Year as people write it: 1815 → {1815, CE}; -500 → {501, BCE}. */
export function toEra(year: number): { year: number; bce: boolean } {
  return year <= 0 ? { year: 1 - year, bce: true } : { year, bce: false };
}

export function fromEra(year: number, bce: boolean): number {
  return bce ? 1 - year : year;
}

export function isLeap(year: number, calendar: Calendar): boolean {
  const m = (a: number, b: number) => ((a % b) + b) % b;
  return calendar === 'julian' ? m(year, 4) === 0 : m(year, 4) === 0 && (m(year, 100) !== 0 || m(year, 400) === 0);
}

export function daysInMonth(year: number, month: number, calendar: Calendar): number {
  if (month === 2) return isLeap(year, calendar) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Julian calendar date → Gregorian, through the Julian day number. */
export function julianToGregorian(y: number, m: number, d: number): { year: number; month: number; day: number } {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  const jdn = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
  // Gregorian from JDN (Richards' algorithm).
  const f = jdn + 1401 + Math.floor((Math.floor((4 * jdn + 274277) / 146097) * 3) / 4) - 38;
  const e = 4 * f + 3;
  const g = Math.floor((e % 1461) / 4);
  const h = 5 * g + 2;
  const day = Math.floor((h % 153) / 5) + 1;
  const month = ((Math.floor(h / 153) + 2) % 12) + 1;
  const year = Math.floor(e / 1461) - 4716 + Math.floor((12 + 2 - month) / 12);
  return { year, month, day };
}

/** The Gregorian calendar began on 15 October 1582. */
export function beforeGregorianReform(p: TimeParts): boolean {
  if (p.year === null) return false;
  const key = p.year * 10000 + (p.month ?? 12) * 100 + (p.day ?? 31);
  return key < 15821015;
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}

function eraYear(year: number): string {
  const e = toEra(year);
  return e.bce ? `${e.year.toLocaleString('en')} BCE` : String(e.year);
}

/** "10 December 1815", "1840s", "19th century", "501 BCE", "about 2 million years ago". */
export function describe(p: TimeParts, precision: string): string {
  if (p.year === null) return '';
  const y = p.year;
  const r = rank(precision);
  if (r <= rank('ten_thousand_years')) {
    const unit = {
      billion_years: 1e9, hundred_million_years: 1e8, ten_million_years: 1e7,
      million_years: 1e6, hundred_thousand_years: 1e5, ten_thousand_years: 1e4,
    }[precision as 'million_years'];
    const away = Math.abs(y - new Date().getUTCFullYear());
    const n = Math.round(away / unit) * unit;
    const text = n >= 1e9 ? `${n / 1e9} billion` : n >= 1e6 ? `${n / 1e6} million` : n.toLocaleString('en');
    return `about ${text} years ${y > new Date().getUTCFullYear() ? 'from now' : 'ago'}`;
  }
  const e = toEra(y);
  if (precision === 'millennium') return `${ordinal(Math.ceil(e.year / 1000))} millennium${e.bce ? ' BCE' : ''}`;
  if (precision === 'century') return `${ordinal(Math.ceil(e.year / 100))} century${e.bce ? ' BCE' : ''}`;
  if (precision === 'decade') return e.bce ? `${Math.floor(e.year / 10) * 10}s BCE` : `${Math.floor(y / 10) * 10}s`;
  if (precision === 'year') return eraYear(y);
  const month = MONTHS[(p.month ?? 1) - 1] ?? '?';
  if (precision === 'month') return `${month} ${eraYear(y)}`;
  const date = `${p.day ?? 1} ${month} ${eraYear(y)}`;
  if (precision === 'day') return date;
  const t = [p.hour ?? 0, p.minute ?? 0, p.second ?? 0].slice(0, r - rank('day')).map((n) => pad(n)).join(':');
  return `${date}, ${t}${precision === 'hour' ? ':00' : ''} UTC`;
}
