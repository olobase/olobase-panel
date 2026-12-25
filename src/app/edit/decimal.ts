/**
 * Exact decimal arithmetic on strings, for quantity amounts and bounds
 * (no floating point: "0.1" + "0.2" is "0.3").
 */

const DECIMAL = /^[+-]?\d+(\.\d+)?$/;

/** `1,5` → `1.5`, spaces removed; `undefined` when it is not a decimal. */
export function parseDecimal(text: string): string | undefined {
  let t = text.trim().replace(/\s+/g, '');
  if (t.includes(',') && !t.includes('.')) t = t.replace(',', '.');
  return DECIMAL.test(t) ? t : undefined;
}

function scaled(a: string): { n: bigint; scale: number } {
  const neg = a.startsWith('-');
  const [i, f = ''] = a.replace(/^[+-]/, '').split('.');
  return { n: BigInt(i + f) * (neg ? -1n : 1n), scale: f.length };
}

function format(n: bigint, scale: number): string {
  const neg = n < 0n;
  let s = (neg ? -n : n).toString().padStart(scale + 1, '0');
  if (scale) s = `${s.slice(0, -scale)}.${s.slice(-scale)}`.replace(/\.?0+$/, '');
  return (neg && s !== '0' ? '-' : '') + s;
}

function align(a: string, b: string): [bigint, bigint, number] {
  const x = scaled(a);
  const y = scaled(b);
  const scale = Math.max(x.scale, y.scale);
  return [x.n * 10n ** BigInt(scale - x.scale), y.n * 10n ** BigInt(scale - y.scale), scale];
}

export function add(a: string, b: string): string {
  const [x, y, s] = align(a, b);
  return format(x + y, s);
}

export function sub(a: string, b: string): string {
  const [x, y, s] = align(a, b);
  return format(x - y, s);
}

/** -1, 0 or 1. */
export function compare(a: string, b: string): number {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** `amount ± t` when the bounds are symmetric, else `undefined`. */
export function tolerance(amount: string, lower: string, upper: string): string | undefined {
  const d = sub(upper, amount);
  return compare(sub(amount, lower), d) === 0 ? d : undefined;
}
