import { Datatype, EntityKind, Snak, SnakMap, Statement } from '../core/models';

// Checks done in the browser before saving, so that mistakes show next to the
// field at once. They mirror the server's rules; the server still checks
// everything (and more: that targets exist, uniqueness, …).

const MAX_TERM = 250;
const MAX_STRING = 1500;
export const LANG = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/;
const KEY = /^[a-z][a-z0-9_]{0,63}$/;
const ID_LIKE = /^[pes]\d+$/;
const DECIMAL = /^[+-]?\d+(\.\d+)?$/;
const HTTP_URL = /^https?:\/\/[^\s]+$/;

/** The date format each precision needs; coarser than a year means a year. */
const TIME_FORMATS: Record<string, [RegExp, string]> = {
  month: [/^[+-]?\d{4,}-\d{2}$/, 'YYYY-MM'],
  day: [/^[+-]?\d{4,}-\d{2}-\d{2}$/, 'YYYY-MM-DD'],
  hour: [/^[+-]?\d{4,}-\d{2}-\d{2}T\d{2}Z$/, 'YYYY-MM-DDThhZ'],
  minute: [/^[+-]?\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}Z$/, 'YYYY-MM-DDThh:mmZ'],
  second: [/^[+-]?\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, 'YYYY-MM-DDThh:mm:ssZ'],
};
const YEAR: [RegExp, string] = [/^[+-]?\d{4,}$/, 'YYYY'];

/** Field errors by field name: `labels`, `lang:2`, `term:2`, `key`, `value:population:0`, … */
export type FieldErrors = Record<string, string>;

export interface Draft {
  kind: EntityKind;
  terms: { lang: string; label: string; description: string; aliases: string }[];
  datatype: string;
  key: string;
  formatterUrl: string;
  equivalentIri: string;
  appliesTo: string;
  fields: string;
  statements: Record<string, Statement[]>;
  datatypeOf: (property: string) => Datatype;
  /** A schema slot that may stay empty: its empty values are left out, not errors. */
  slot?: (property: string, qualifier?: string) => boolean;
}

/** A value nobody filled in. */
export function isBlank(s: Snak): boolean {
  switch (s.type) {
    case 'somevalue':
    case 'novalue':
      return false;
    case 'text':
      return !s.text.trim();
    case 'quantity':
      return !s.amount.trim();
    case 'globe_coordinate':
      return Number.isNaN(s.lat) && Number.isNaN(s.lon);
    default:
      return !s.value.trim();
  }
}

export function checkDraft(d: Draft): FieldErrors {
  const e: FieldErrors = {};

  // Terms.
  const hasLabel = d.terms.some((t) => t.label.trim());
  const hasDescription = d.terms.some((t) => t.description.trim());
  if (d.kind !== 'item' && !hasLabel) {
    e['labels'] = `A ${d.kind} needs a label in at least one language.`;
  } else if (d.kind === 'item' && !hasLabel && !hasDescription) {
    e['labels'] = 'Give the item a label or a description in at least one language.';
  }
  d.terms.forEach((t, i) => {
    if (!LANG.test(t.lang.trim())) e[`lang:${i}`] = `“${t.lang}” is not a language tag (e.g. en, tr, de-AT).`;
    const long = [t.label, t.description, ...t.aliases.split('\n')].find((x) => x.trim().length > MAX_TERM);
    if (long) e[`term:${i}`] = `At most ${MAX_TERM} characters (one is ${long.trim().length}).`;
    const aliases = t.aliases.split('\n').map((a) => a.trim()).filter(Boolean);
    if (new Set(aliases).size < aliases.length) e[`term:${i}`] = 'An alias is listed twice.';
    else if (t.label.trim() && aliases.includes(t.label.trim())) e[`term:${i}`] = 'An alias repeats the label.';
  });

  // Property and schema settings.
  if (d.kind !== 'item' && d.key.trim()) {
    const k = d.key.trim();
    if (!KEY.test(k)) e['key'] = 'Use a-z, 0-9 and _, starting with a letter (at most 64).';
    else if (ID_LIKE.test(k)) e['key'] = 'A key must not look like an ID (p12, e7, s3).';
  }
  if (d.kind === 'property') {
    if (!d.datatype) e['datatype'] = 'Choose a datatype.';
    if (d.datatype === 'external_id') {
      for (const [field, value] of [['formatter', d.formatterUrl], ['iri', d.equivalentIri]] as const) {
        const v = value.trim();
        if (v && (!v.includes('$1') || !HTTP_URL.test(v.replace('$1', 'x')))) {
          e[field] = 'An http(s) address containing $1, where the identifier goes.';
        }
      }
    }
  }
  if (d.kind === 'schema') {
    const applies = parse(d.appliesTo);
    if (!d.appliesTo.trim()) e['applies'] = 'Choose at least one type under Applies to.';
    else if (applies.error) e['applies'] = applies.error;
    else if (!isObject(applies.value)) e['applies'] = 'An object: { "instance_of": ["E3"] }.';
    const fields = parse(d.fields);
    if (d.fields.trim()) {
      if (fields.error) e['fields'] = fields.error;
      else if (!Array.isArray(fields.value)) e['fields'] = 'A list: [ { "property": …, "type": … } ].';
    }
  }

  // Values.
  for (const [p, list] of Object.entries(d.statements)) {
    list.forEach((s, i) => {
      if (d.slot?.(p) && isBlank(s.value)) return;
      const problem = checkValue(s.value, d.datatypeOf(p));
      if (problem) e[`value:${p}:${i}`] = problem;
      // Qualifier and reference values carry their type; check their form.
      const sub = (prefix: string, map: SnakMap) => {
        for (const [q, snaks] of Object.entries(map)) {
          snaks.forEach((v, j) => {
            if (prefix.startsWith('qual:') && d.slot?.(p, q) && isBlank(v)) return;
            const msg = v.type === 'somevalue' || v.type === 'novalue' ? '' : checkValue(v, v.type);
            if (msg) e[`${prefix}:${q}:${j}`] = msg;
          });
        }
      };
      sub(`qual:${p}:${i}`, s.qualifiers ?? {});
      (s.references ?? []).forEach((r, ri) => sub(`ref:${p}:${i}:${ri}`, r));
    });
  }
  return e;
}

/** What is wrong with a value, or `''`. */
export function checkValue(s: Snak, datatype: Datatype): string {
  if (s.type === 'somevalue' || s.type === 'novalue') return '';
  if (s.type !== datatype) return `Expected a ${datatype} value.`;
  switch (s.type) {
    case 'item':
      return /^E[1-9]\d*$/.test(s.value) ? '' : 'Choose an item from the suggestions.';
    case 'property':
      return /^P[1-9]\d*$/.test(s.value) ? '' : 'Choose a property from the suggestions.';
    case 'string':
    case 'external_id':
      if (!s.value.trim()) return 'Fill in a value, or remove it.';
      if (s.value !== s.value.trim()) return 'Remove the spaces at the start or end.';
      return s.value.length > MAX_STRING ? `At most ${MAX_STRING} characters.` : '';
    case 'url':
      if (!s.value.trim()) return 'Fill in an address, or remove it.';
      return HTTP_URL.test(s.value) ? '' : 'An address starting with http:// or https://, without spaces.';
    case 'text':
      if (!s.text.trim()) return 'Fill in a text, or remove it.';
      if (!LANG.test(s.lang.trim())) return 'Give the language of the text (e.g. en).';
      return s.text.length > MAX_STRING ? `At most ${MAX_STRING} characters.` : '';
    case 'quantity':
      if (!s.amount.trim()) return 'Fill in an amount, or remove it.';
      if (!DECIMAL.test(s.amount.trim())) return 'A number, with a dot for decimals: 1500 or 1.75.';
      return s.unit && !/^E[1-9]\d*$/.test(s.unit) ? 'Choose the unit from the suggestions.' : '';
    case 'time': {
      if (!s.value.trim()) return 'Fill in a date, or remove it.';
      const [re, format] = TIME_FORMATS[s.precision] ?? YEAR;
      return re.test(s.value.trim()) ? '' : `With precision “${s.precision.replaceAll('_', ' ')}” write ${format}.`;
    }
    case 'globe_coordinate':
      if (Number.isNaN(s.lat) || s.lat < -90 || s.lat > 90) return 'Latitude between −90 and 90.';
      if (Number.isNaN(s.lon) || s.lon < -180 || s.lon > 180) return 'Longitude between −180 and 180.';
      return Number.isNaN(s.precision) || s.precision <= 0 ? 'Precision must be a positive number of degrees.' : '';
  }
}

/**
 * The form field a server violation path belongs to (`labels.en` → the row of
 * `en`, `statements.population[1].value` → that value), or `undefined`.
 */
export function fieldOfPath(path: string, langs: string[]): string | undefined {
  const term = /^(labels|descriptions|aliases)\.([^.[]+)/.exec(path);
  if (term) {
    const i = langs.indexOf(term[2]);
    return i >= 0 ? `term:${i}` : 'labels';
  }
  if (path === 'labels') return 'labels';
  const qual = /^statements\.([^[]+)\[(\d+)\]\.qualifiers\.([^[]+)\[(\d+)\]/.exec(path);
  if (qual) return `qual:${qual[1]}:${qual[2]}:${qual[3]}:${qual[4]}`;
  const ref = /^statements\.([^[]+)\[(\d+)\]\.references\[(\d+)\]\.([^[]+)\[(\d+)\]/.exec(path);
  if (ref) return `ref:${ref[1]}:${ref[2]}:${ref[3]}:${ref[4]}:${ref[5]}`;
  const value = /^statements\.([^[]+)\[(\d+)\]/.exec(path);
  if (value) return `value:${value[1]}:${value[2]}`;
  if (path === 'key') return 'key';
  if (path === 'datatype') return 'datatype';
  if (path === 'formatter_url') return 'formatter';
  if (path === 'equivalent_iri') return 'iri';
  if (path.startsWith('applies_to')) return 'applies';
  if (path.startsWith('languages')) return 'languages';
  if (path.startsWith('fields')) return 'fields';
  return undefined;
}

function parse(text: string): { value?: unknown; error?: string } {
  if (!text.trim()) return {};
  try {
    return { value: JSON.parse(text) };
  } catch (e) {
    return { error: `Not valid JSON: ${(e as Error).message}` };
  }
}

function isObject(v: unknown): boolean {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
