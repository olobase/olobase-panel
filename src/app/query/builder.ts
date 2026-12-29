/**
 * The visual query builder: a list of conditions and columns, and the pure
 * function that writes them as SPARQL 1.1.
 */
import { Datatype } from '../core/models';
import { Model } from './model';

/** Stands for the item's label where a property ID is expected. */
export const NAME = 'name';

export type Op =
  | 'is' | 'is_not' | 'contains' | 'starts'
  | 'eq' | 'gt' | 'ge' | 'lt' | 'le'
  | 'in' | 'from' | 'before'
  | 'any' | 'none';

export interface Condition {
  /** Tells rows apart in the form; not part of the query. */
  key: number;
  /** Property ID, or `NAME`. */
  property: string;
  op: Op;
  /** An item ID, a text, a number, or a date (`1815`, `1815-12`, `1815-12-10`). */
  value: string;
  /** Only labels and texts in these languages; none: in any language. */
  langs?: string[];
}

export interface BuilderSpec {
  /** A schema ID: only items the schema applies to. */
  schema: string;
  conditions: Condition[];
  /** Property IDs shown as columns. */
  columns: string[];
  /**
   * Languages of each column (`NAME`: the item), the first that has a text
   * wins. Items get a `?…Label` column; texts are shown in that language.
   */
  columnLangs?: Record<string, string[]>;
  /** Columns (`NAME`: the item) that must have a name or text in their languages; items without one are left out. */
  required?: string[];
  /** Languages for all name columns, in queries saved before there was `columnLangs`. */
  labels: string;
  /** `''`, `NAME`, or a property ID. */
  sort: string;
  descending: boolean;
  /** Only the number of items. */
  count: boolean;
  limit: number;
}

export function emptySpec(): BuilderSpec {
  return { schema: '', conditions: [], columns: [], labels: '', sort: '', descending: false, count: false, limit: 100 };
}

export function isEmpty(s: BuilderSpec): boolean {
  return !s.schema && !s.conditions.length && !s.columns.length && !s.labels && !s.sort && !Object.values(s.columnLangs ?? {}).some((l) => l.length) && !s.count;
}

export const OP_LABELS: Record<Op, string> = {
  is: 'is', is_not: 'is not', contains: 'contains', starts: 'starts with',
  eq: '=', gt: '>', ge: '≥', lt: '<', le: '≤',
  in: 'in / on', from: 'from', before: 'before',
  any: 'has a value', none: 'has no value',
};

/** The comparisons that make sense for a datatype; the first is the default. */
export function opsFor(datatype: Datatype | typeof NAME | undefined): Op[] {
  switch (datatype) {
    case NAME:
      return ['contains', 'starts', 'is', 'any', 'none'];
    case 'item':
    case 'property':
      return ['is', 'is_not', 'any', 'none'];
    case 'string':
    case 'external_id':
    case 'url':
      return ['is', 'contains', 'starts', 'any', 'none'];
    case 'text':
      return ['contains', 'starts', 'is', 'any', 'none'];
    case 'quantity':
      return ['ge', 'gt', 'eq', 'le', 'lt', 'any', 'none'];
    case 'time':
      return ['from', 'before', 'in', 'any', 'none'];
    default:
      return ['any', 'none'];
  }
}

/** Whether a language can be chosen: labels, and texts with a language. */
export function hasLang(datatype: Datatype | typeof NAME | undefined): boolean {
  return datatype === NAME || datatype === 'text';
}

/** The shape of a BCP 47 tag. */
export function isLang(tag: string): boolean {
  return /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(tag);
}

/** Whether a column can have languages: the item, columns of items or properties, and texts. */
export function columnHasLang(property: string, model: Model): boolean {
  return ['item', 'property', 'text', NAME].includes(datatypeOf(property, model) ?? '');
}

/** The languages chosen for a column. */
export function langsOfColumn(spec: BuilderSpec, property: string, model: Model): string[] {
  if (!columnHasLang(property, model)) return [];
  if (spec.columnLangs) return (spec.columnLangs[property] ?? []).filter(isLang);
  return datatypeOf(property, model) === 'text' ? [] : spec.labels.split(',').filter(isLang);
}

export function takesValue(op: Op): boolean {
  return op !== 'any' && op !== 'none';
}

function datatypeOf(property: string, model: Model): Datatype | typeof NAME | undefined {
  return property === NAME ? NAME : model.property(property)?.datatype;
}

/** Why the value of a condition cannot be used yet, or `''`. */
export function valueProblem(c: Condition, model: Model): string {
  if (!takesValue(c.op)) return '';
  const v = c.value.trim();
  if (!v) return 'No value yet: this condition is left out.';
  switch (datatypeOf(c.property, model)) {
    case 'item':
      return /^E\d+$/.test(v) ? '' : 'Pick an item from the list.';
    case 'property':
      return /^P\d+$/.test(v) ? '' : 'Pick a property from the list.';
    case 'quantity':
      return /^[+-]?\d+(\.\d+)?$/.test(v) ? '' : 'Write a number, like 1500 or 2.5.';
    case 'time':
      return parseDate(v) ? '' : 'Write a year, a month or a day: 1815, 1815-12 or 1815-12-10.';
    case 'url':
      return c.op === 'is' && !/^[A-Za-z][\w+.-]*:[^\s<>"{}|\\^`]+$/.test(v) ? 'Write a full address, like https://example.org/.' : '';
    default:
      return '';
  }
}

function parseDate(v: string): { year: string; month?: string; day?: string; literal: string } | null {
  const m = /^(-?\d{4,})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(v);
  if (!m) return null;
  const [, year, month, day] = m;
  if (month && (+month < 1 || +month > 12)) return null;
  if (day) {
    const d = new Date(Date.UTC(2000, +month - 1, +day));
    d.setUTCFullYear(+year, +month - 1, +day);
    if (d.getUTCMonth() !== +month - 1 || d.getUTCDate() !== +day) return null;
  }
  const type = day ? 'date' : month ? 'gYearMonth' : 'gYear';
  return { year, month, day, literal: `"${v}"^^xsd:${type}` };
}

/** A SPARQL string literal. */
function str(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;
}

/** A text as tests that ignore case compare it. */
export function foldText(value: string): string {
  return value.normalize('NFC').toLowerCase().replace(/i\u0307|ı/g, 'i');
}

/**
 * A test that ignores case. `İ`, `I`, `ı` and `i` count as the same letter:
 * `LCASE` knows no Turkish and turns `İ` into `i` with a separate dot, so
 * "istanbul" would not find "İstanbul".
 */
function textTest(fn: string, variable: string, value: string): string {
  const folded = foldText(value);
  const text = `LCASE(STR(${variable}))`;
  return `${fn}(${folded.includes('i') ? `REPLACE(${text}, "i\\u0307|ı", "i")` : text}, ${str(folded)})`;
}

/** Keeps texts in one of the languages; `en` includes `en-GB`. */
function langTest(variable: string, langs: string[]): string {
  return langs.map((l) => `LANGMATCHES(LANG(${variable}), ${str(l)})`).join(' || ');
}

/** The test on a variable, or `null` when the value stands in the triple itself. */
function test(c: Condition, variable: string, datatype: ReturnType<typeof datatypeOf>): string | null {
  const v = c.value.trim();
  if (datatype === 'time') {
    const d = parseDate(v)!;
    if (c.op === 'from') return `${variable} >= ${d.literal}`;
    if (c.op === 'before') return `${variable} < ${d.literal}`;
    const parts = [`YEAR(${variable}) = ${+d.year}`];
    if (d.month) parts.push(`MONTH(${variable}) = ${+d.month}`);
    if (d.day) parts.push(`DAY(${variable}) = ${+d.day}`);
    return parts.join(' && ');
  }
  switch (c.op) {
    case 'eq': return `${variable} = ${v}`;
    case 'gt': return `${variable} > ${v}`;
    case 'ge': return `${variable} >= ${v}`;
    case 'lt': return `${variable} < ${v}`;
    case 'le': return `${variable} <= ${v}`;
    case 'contains': return textTest('CONTAINS', variable, v);
    case 'starts': return textTest('STRSTARTS', variable, v);
    case 'is': return datatype === 'text' || datatype === NAME ? `STR(${variable}) = ${str(v)}` : null;
    default: return null;
  }
}

/** The value of an `is` / `is not` condition as an RDF term. */
function term(c: Condition, datatype: ReturnType<typeof datatypeOf>): string {
  const v = c.value.trim();
  if (datatype === 'item' || datatype === 'property') return `obe:${v}`;
  return datatype === 'url' ? `<${v}>` : str(v);
}

/** Variable names from keys or labels, unique within the query. `suffix` tells apart several values of one property. */
function variables(model: Model): (property: string, suffix?: string) => string {
  const taken = new Set(['?item', '?itemLabel', '?name', '?type', '?count']);
  const byProperty = new Map<string, string>([[NAME, '?name']]);
  return (id, suffix = '') => {
    let name = byProperty.get(id + suffix);
    if (!name) {
      const p = model.property(id);
      const base = ((p?.key ?? p?.label?.value ?? id) + suffix).normalize('NFD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      name = `?${/^[A-Za-z]/.test(base) ? base : id}`;
      if (taken.has(name) || taken.has(`${name}Label`)) name += `_${id}`;
      taken.add(name);
      taken.add(`${name}Label`);
      byProperty.set(id + suffix, name);
    }
    return name;
  };
}

/**
 * Writes the query. Conditions without a usable value are left out. Tests
 * on the same property apply to the same value, so `≥ 1000` and `< 5000`
 * make a range, and a column shows the value that passed. Tests in different
 * languages are about different values.
 */
export function buildQuery(spec: BuilderSpec, model: Model): string {
  const variable = variables(model);
  const body: string[] = [];
  /** Properties whose variable has a required triple already. */
  const bound = new Set<string>();
  let repeats = false;

  const schema = model.data.schemas.find((s) => s.id === spec.schema);
  const types = Object.entries(schema?.applies_to ?? {}).filter(([, items]) => items.length);
  const patterns = types.map(([p, items]) => {
    const path = model.typePath(schema!, p);
    return items.length === 1
      ? [`?item ${path} obe:${items[0]} .`]
      : [`VALUES ?type { ${items.map((e) => `obe:${e}`).join(' ')} }`, `?item ${path} ?type .`];
  });
  if (patterns.length === 1) body.push(...patterns[0]);
  else if (patterns.length) body.push(patterns.map((lines) => `{ ${lines.join(' ')} }`).join(' UNION '));
  // An item can have two of the types, or two subtypes of one.
  if (patterns.length > 1 || patterns[0]?.length === 2 || patterns[0]?.[0].includes('*')) repeats = true;

  const usable = spec.conditions.filter((c) => c.property && !valueProblem(c, model));
  /** By property, and by languages when a property is tested in several. */
  const filters = new Map<string, { property: string; variable: string; tests: string[] }>();
  const mainLangs = new Map<string, string>();
  const group = (c: Condition, langs: string[]) => {
    const tags = [...langs].sort().join('_');
    if (!mainLangs.has(c.property)) mainLangs.set(c.property, tags);
    const suffix = mainLangs.get(c.property) === tags ? '' : `_${tags || 'any'}`;
    const key = c.property + suffix;
    let g = filters.get(key);
    if (!g) {
      const v = variable(c.property, suffix);
      g = { property: c.property, variable: v, tests: langs.length ? [langTest(v, langs)] : [] };
      filters.set(key, g);
    }
    return g;
  };
  const triple = (p: string) => (p === NAME ? 'rdfs:label' : `obd:${p}`);
  const absent: string[] = [];
  for (const c of usable) {
    const type = datatypeOf(c.property, model);
    const langs = hasLang(type) ? (c.langs ?? []).filter(isLang) : [];
    if (c.op === 'any') {
      group(c, langs);
    } else if (c.op === 'none') {
      const v = `?no_${c.property}`;
      absent.push(`FILTER NOT EXISTS { ?item ${triple(c.property)} ${v}${langs.length ? ` . FILTER(${langTest(v, langs)})` : ''} }`);
    } else if (c.op === 'is_not') {
      absent.push(`FILTER NOT EXISTS { ?item obd:${c.property} ${term(c, type)} }`);
    } else {
      // Which variable is known only after the group is; `is` on other datatypes needs none.
      if (test(c, '?x', type) === null) body.push(`?item obd:${c.property} ${term(c, type)} .`);
      else {
        const g = group(c, langs);
        g.tests.push(test(c, g.variable, type)!);
      }
    }
  }

  const columns = spec.count ? [] : [...new Set(spec.columns)].filter((p) => p && p !== NAME);
  const sort = spec.count ? '' : spec.sort;
  // Every pattern needs a start: without a required triple, all items.
  if (!body.length && !filters.size) body.push('?item a ob:Item .');
  for (const [key, g] of filters) {
    body.push(`?item ${triple(g.property)} ${g.variable} .`, ...g.tests.map((t) => `FILTER(${t})`));
    bound.add(key);
    if (!columns.includes(key)) repeats = true;
  }
  body.push(...absent);
  const selected = ['?item'];
  // A text found in one language stays; the next languages only fill the gaps.
  const inLangs = (pattern: string, v: string, tests: string[], required: boolean) => {
    if (required && tests.length === 1) return [`${pattern} .`, `FILTER(${tests[0]})`];
    const lines = tests.map((t) => `OPTIONAL { ${pattern} . FILTER(${t}) }`);
    return required ? [...lines, `FILTER(BOUND(${v}))`] : lines;
  };
  const label = (v: string, langs: string[], required: boolean) =>
    inLangs(`${v} rdfs:label ${v}Label`, `${v}Label`, langs.map((l) => `LANG(${v}Label) = ${str(l)}`), required);
  const isRequired = (p: string) => spec.required?.includes(p) ?? false;
  const itemLangs = spec.count ? [] : langsOfColumn(spec, NAME, model);
  if (itemLangs.length) {
    body.push(...label('?item', itemLangs, isRequired(NAME)));
    selected.push('?itemLabel');
  }
  for (const p of columns) {
    const v = variable(p);
    const langs = langsOfColumn(spec, p, model);
    const text = datatypeOf(p, model) === 'text';
    const named = langs.length > 0 && !text;
    selected.push(v, ...(named ? [`${v}Label`] : []));
    if (bound.has(p)) {
      if (named) body.push(...label(v, langs, isRequired(p)));
    } else if (text && langs.length) {
      body.push(...inLangs(`?item obd:${p} ${v}`, v, langs.map((l) => langTest(v, [l])), isRequired(p)));
      bound.add(p);
    } else if (named && isRequired(p)) {
      body.push(`?item obd:${p} ${v} .`, ...label(v, langs, true));
      bound.add(p);
    } else {
      // The label stays inside: with no value, it would match every label there is.
      body.push(`OPTIONAL { ?item obd:${p} ${v}${named ? ` . ${label(v, langs, false).join(' ')}` : ''} }`);
      bound.add(p);
    }
  }

  let order = '';
  if (sort === NAME && itemLangs.length) {
    order = '?itemLabel';
  } else if (sort) {
    // Sorting needs the value among the columns when the rows are DISTINCT.
    order = sort === NAME ? '?name' : variable(sort);
    if (!bound.has(sort)) body.push(`OPTIONAL { ?item ${triple(sort)} ${order} }`);
    if (!selected.includes(order)) selected.push(order);
  }

  const head = spec.count ? 'SELECT (COUNT(DISTINCT ?item) AS ?count)' : `SELECT ${repeats ? 'DISTINCT ' : ''}${selected.join(' ')}`;
  const tail: string[] = [];
  if (order) tail.push(`ORDER BY ${spec.descending ? `DESC(${order})` : order}`);
  if (!spec.count && spec.limit > 0) tail.push(`LIMIT ${Math.floor(spec.limit)}`);
  return `${head} WHERE {\n${body.map((l) => `  ${l}`).join('\n')}\n}\n${tail.map((l) => `${l}\n`).join('')}`;
}
