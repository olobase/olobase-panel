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
}

export interface BuilderSpec {
  /** A schema ID: only items the schema applies to. */
  schema: string;
  conditions: Condition[];
  /** Property IDs shown as columns. */
  columns: string[];
  /** Adds `?…Label` columns in this language; `''`: none. */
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
  return !s.schema && !s.conditions.length && !s.columns.length && !s.labels && !s.sort && !s.count;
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
      return ['contains', 'starts', 'is'];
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
    case 'contains': return `CONTAINS(LCASE(STR(${variable})), LCASE(${str(v)}))`;
    case 'starts': return `STRSTARTS(LCASE(STR(${variable})), LCASE(${str(v)}))`;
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

/** Variable names from keys or labels, unique within the query. */
function variables(model: Model): (property: string) => string {
  const taken = new Set(['?item', '?itemLabel', '?name', '?type', '?count']);
  const byProperty = new Map<string, string>([[NAME, '?name']]);
  return (id) => {
    let name = byProperty.get(id);
    if (!name) {
      const p = model.property(id);
      const base = (p?.key ?? p?.label?.value ?? id).normalize('NFD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      name = `?${/^[A-Za-z]/.test(base) ? base : id}`;
      if (taken.has(name) || taken.has(`${name}Label`)) name += `_${id}`;
      taken.add(name);
      taken.add(`${name}Label`);
      byProperty.set(id, name);
    }
    return name;
  };
}

/**
 * Writes the query. Conditions without a usable value are left out. Tests
 * on the same property apply to the same value, so `≥ 1000` and `< 5000`
 * make a range, and a column shows the value that passed.
 */
export function buildQuery(spec: BuilderSpec, model: Model): string {
  const variable = variables(model);
  const body: string[] = [];
  /** Properties whose variable has a required triple already. */
  const bound = new Set<string>();
  let repeats = false;

  const schema = model.data.schemas.find((s) => s.id === spec.schema);
  const types = Object.entries(schema?.applies_to ?? {}).filter(([, items]) => items.length);
  const patterns = types.map(([p, items]) =>
    items.length === 1
      ? [`?item obd:${p} obe:${items[0]} .`]
      : [`VALUES ?type { ${items.map((e) => `obe:${e}`).join(' ')} }`, `?item obd:${p} ?type .`],
  );
  if (patterns.length === 1) body.push(...patterns[0]);
  else if (patterns.length) body.push(patterns.map((lines) => `{ ${lines.join(' ')} }`).join(' UNION '));
  if (patterns.length > 1 || patterns[0]?.length === 2) repeats = true;

  const usable = spec.conditions.filter((c) => c.property && !valueProblem(c, model));
  const filters = new Map<string, string[]>();
  const absent: string[] = [];
  for (const c of usable) {
    const type = datatypeOf(c.property, model);
    if (c.op === 'any') {
      if (!filters.has(c.property)) filters.set(c.property, []);
    } else if (c.op === 'none') {
      absent.push(`FILTER NOT EXISTS { ?item obd:${c.property} ?no_${c.property} }`);
    } else if (c.op === 'is_not') {
      absent.push(`FILTER NOT EXISTS { ?item obd:${c.property} ${term(c, type)} }`);
    } else {
      const t = test(c, variable(c.property), type);
      if (t === null) body.push(`?item obd:${c.property} ${term(c, type)} .`);
      else filters.set(c.property, [...(filters.get(c.property) ?? []), t]);
    }
  }

  const columns = spec.count ? [] : [...new Set(spec.columns)].filter((p) => p && p !== NAME);
  const sort = spec.count ? '' : spec.sort;
  // Every pattern needs a start: without a required triple, all items.
  if (!body.length && !filters.size) body.push('?item a ob:Item .');
  for (const [p, tests] of filters) {
    const v = variable(p);
    body.push(`?item ${p === NAME ? 'rdfs:label' : `obd:${p}`} ${v} .`, ...tests.map((t) => `FILTER(${t})`));
    bound.add(p);
    if (!columns.includes(p)) repeats = true;
  }
  body.push(...absent);
  const lang = spec.count ? '' : spec.labels;
  const selected = ['?item'];
  const label = (v: string) => `OPTIONAL { ${v} rdfs:label ${v}Label . FILTER(LANG(${v}Label) = ${str(lang)}) }`;
  if (lang) {
    body.push(label('?item'));
    selected.push('?itemLabel');
  }
  for (const p of columns) {
    const v = variable(p);
    const named = lang && ['item', 'property'].includes(model.property(p)?.datatype ?? '');
    selected.push(v, ...(named ? [`${v}Label`] : []));
    if (bound.has(p)) {
      if (named) body.push(label(v));
    } else {
      // The label stays inside: with no value, it would match every label there is.
      body.push(`OPTIONAL { ?item obd:${p} ${v}${named ? ` . ${label(v)}` : ''} }`);
      bound.add(p);
    }
  }

  let order = '';
  if (sort === NAME && lang) {
    order = '?itemLabel';
  } else if (sort) {
    // Sorting needs the value among the columns when the rows are DISTINCT.
    order = sort === NAME ? '?name' : variable(sort);
    if (!bound.has(sort)) body.push(`OPTIONAL { ?item ${sort === NAME ? 'rdfs:label' : `obd:${sort}`} ${order} }`);
    if (!selected.includes(order)) selected.push(order);
  }

  const head = spec.count ? 'SELECT (COUNT(DISTINCT ?item) AS ?count)' : `SELECT ${repeats ? 'DISTINCT ' : ''}${selected.join(' ')}`;
  const tail: string[] = [];
  if (order) tail.push(`ORDER BY ${spec.descending ? `DESC(${order})` : order}`);
  if (!spec.count && spec.limit > 0) tail.push(`LIMIT ${Math.floor(spec.limit)}`);
  return `${head} WHERE {\n${body.map((l) => `  ${l}`).join('\n')}\n}\n${tail.map((l) => `${l}\n`).join('')}`;
}
