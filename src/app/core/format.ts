import { Snak, Term } from './models';

/** The value of `map` in the first language of `chain`, or any value. */
export function pick<V>(map: Record<string, V> | undefined, chain: string[]): { lang: string; value: V } | undefined {
  if (!map) return undefined;
  for (const lang of chain) {
    if (lang in map) return { lang, value: map[lang] };
  }
  const first = Object.keys(map)[0];
  return first === undefined ? undefined : { lang: first, value: map[first] };
}

/** `de-AT` → `['de-AT', 'de', …fallback]`, like the server's fallback chain. */
export function langChain(lang: string, fallback: string[] = ['en']): string[] {
  const chain: string[] = [];
  const parts = lang.split('-');
  for (let i = parts.length; i > 0; i--) chain.push(parts.slice(0, i).join('-'));
  for (const f of fallback) if (!chain.includes(f)) chain.push(f);
  return chain;
}

const PRECISION_LABEL: Record<string, string> = {
  billion_years: 'billion years',
  hundred_million_years: 'hundred million years',
  ten_million_years: 'ten million years',
  million_years: 'million years',
  hundred_thousand_years: 'hundred thousand years',
  ten_thousand_years: 'ten thousand years',
  millennium: 'millennium',
  century: 'century',
  decade: 'decade',
};

/** A time value as text, as precise as its precision. */
export function formatTime(value: string, precision: string, calendar: string): string {
  const negative = value.startsWith('-');
  const body = negative ? value.slice(1) : value;
  const [date] = body.split('T');
  const year = String(Number(date.split('-')[0]));
  let text: string;
  if (precision === 'month' || precision === 'day' || precision.endsWith('hour') || precision === 'minute' || precision === 'second') {
    text = body.replace(/^0+(?=\d{4})/, '');
  } else if (precision === 'year') {
    text = year;
  } else {
    text = `${year} (${PRECISION_LABEL[precision] ?? precision})`;
  }
  if (negative) text = `${text} BCE`;
  if (calendar === 'julian') text += ' (Julian)';
  return text;
}

/**
 * One value as plain text. Entity values are not resolved here (see the
 * `ob-value` component, which links them); `labels` gives their labels.
 */
export function snakText(snak: Snak, labels: Record<string, Term> = {}): string {
  const label = (id: string) => labels[id]?.value ?? id;
  switch (snak.type) {
    case 'somevalue':
      return 'unknown value';
    case 'novalue':
      return 'no value';
    case 'item':
    case 'property':
      return label(snak.value);
    case 'string':
    case 'external_id':
    case 'url':
      return snak.value;
    case 'text':
      return `${snak.text} (${snak.lang})`;
    case 'quantity': {
      const unit = snak.unit ? ` ${label(snak.unit)}` : '';
      const bounds = snak.bounds ? ` [${snak.bounds.lower}–${snak.bounds.upper}]` : '';
      return `${snak.amount}${unit}${bounds}`;
    }
    case 'time':
      return formatTime(snak.value, snak.precision, snak.calendar);
    case 'globe_coordinate':
      return `${snak.lat}, ${snak.lon}`;
  }
}

/** `2026-12-23T10:14:40Z` → local date and time, minutes precision. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
