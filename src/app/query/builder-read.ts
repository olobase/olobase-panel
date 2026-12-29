/**
 * Reads a query back into the builder's form, the reverse of `buildQuery`.
 *
 * Only queries the form can show completely are read: every part must be
 * understood, otherwise the answer is `null`. A form that silently left out
 * a condition would be worse than none. Pure, no I/O.
 */
import { Datatype } from '../core/models';
import { BuilderSpec, Condition, NAME, Op, emptySpec, foldText, hasLang, isLang, valueProblem } from './builder';
import { Model } from './model';
import { Prefix } from './sparql-editor';

/** Thrown inside when a part does not fit the form. */
class NoFit extends Error {}

function no(): never {
  throw new NoFit();
}

export function readQuery(src: string, model: Model, prefixes: Prefix[] = []): BuilderSpec | null {
  try {
    return new Reader(model).read(new Parser(lex(src), prefixes).query());
  } catch (e) {
    if (e instanceof NoFit) return null;
    throw e;
  }
}

// ---- Text → parts ----

type Expr =
  | { kind: 'call'; name: string; args: Expr[] }
  | { kind: 'op'; op: string; left: Expr; right: Expr }
  | { kind: 'term'; text: string };

type Part =
  | { kind: 'triple'; s: string; p: string; o: string }
  | { kind: 'filter'; test: Expr }
  | { kind: 'optional' | 'absent'; parts: Part[] }
  | { kind: 'values'; variable: string; items: string[] };

interface Query {
  count: boolean;
  selected: string[];
  parts: Part[];
  order: string;
  descending: boolean;
  limit: number;
}

const TOKEN =
  /(?:\s+|#[^\n]*)|((?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(?:@[A-Za-z][\w-]*|\^\^[A-Za-z][\w-]*:\w+)?|<[^\s<>"{}|\\^`]*>|[?$]\w+|[A-Za-z][\w-]*:[\w-]*|[+-]?\d+(?:\.\d+)?(?!\w)|[A-Za-z_]\w*|&&|\|\||[<>!]=|[{}().,;=<>/*])/y;

function lex(src: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src);
    if (!m) no();
    if (m[1]) out.push(m[1].replace(/^\$/, '?'));
  }
  return out;
}

const isVar = (t: string) => t.startsWith('?');

class Parser {
  private i = 0;

  constructor(
    private readonly tokens: string[],
    private readonly prefixes: Prefix[],
  ) {}

  private is(...words: string[]): boolean {
    return words.every((w, k) => this.tokens[this.i + k]?.toUpperCase() === w);
  }

  private take(...words: string[]): boolean {
    if (!this.is(...words)) return false;
    this.i += words.length;
    return true;
  }

  private need(...words: string[]): void {
    if (!this.take(...words)) no();
  }

  private next(shape: RegExp): string {
    const t = this.tokens[this.i++];
    return t !== undefined && shape.test(t) ? t : no();
  }

  query(): Query {
    while (this.take('PREFIX')) {
      const prefix = this.next(/^[\w-]+:$/).slice(0, -1);
      const iri = this.next(/^</).slice(1, -1);
      // Under another meaning, `obd:P1` would be another property.
      if (this.prefixes.find((p) => p.prefix === prefix)?.iri !== iri) no();
    }
    const q: Query = { count: false, selected: [], parts: [], order: '', descending: false, limit: 0 };
    this.need('SELECT');
    if (this.take('(', 'COUNT', '(', 'DISTINCT')) {
      q.count = true;
      q.selected.push(this.next(/^\?/));
      this.need(')', 'AS');
      this.next(/^\?/);
      this.need(')');
    } else {
      this.take('DISTINCT');
      do q.selected.push(this.next(/^\?/));
      while (isVar(this.tokens[this.i] ?? ''));
    }
    this.take('WHERE');
    q.parts = this.group();
    if (this.take('ORDER', 'BY')) {
      const way = this.is('DESC', '(') || this.is('ASC', '(');
      q.descending = this.is('DESC');
      if (way) this.i += 2;
      q.order = this.next(/^\?/);
      if (way) this.need(')');
    }
    if (this.take('LIMIT')) q.limit = Number(this.next(/^[1-9]\d*$/));
    if (this.i < this.tokens.length) no();
    return q;
  }

  private group(): Part[] {
    const parts: Part[] = [];
    this.need('{');
    while (!this.take('}')) {
      if (this.take('OPTIONAL')) {
        parts.push({ kind: 'optional', parts: this.group() });
        this.take('.');
      } else if (this.take('FILTER', 'NOT', 'EXISTS')) {
        parts.push({ kind: 'absent', parts: this.group() });
        this.take('.');
      } else if (this.take('FILTER')) {
        // `FILTER(…)` or `FILTER CONTAINS(…)`
        const test = this.primary();
        if (test.kind === 'term') no();
        for (const t of split(test, '&&')) parts.push({ kind: 'filter', test: t });
        this.take('.');
      } else if (this.take('VALUES')) {
        const variable = this.next(/^\?/);
        const items: string[] = [];
        this.need('{');
        while (!this.take('}')) items.push(this.next(/^obe:E\d+$/).slice(4));
        parts.push({ kind: 'values', variable, items });
        this.take('.');
      } else {
        this.triples(parts);
      }
    }
    return parts;
  }

  /** `s p o`, with `;` and `,`. */
  private triples(parts: Part[]): void {
    const s = this.next(/^\?/);
    do {
      let p = this.next(/^(a|rdf:type|rdfs:label|obd:P\d+)$/);
      // The one path the form writes: a type or its subtypes, `obd:P1/obd:P18*`.
      if (p.startsWith('obd:') && this.take('/')) {
        p += `/${this.next(/^obd:P\d+$/)}*`;
        this.need('*');
      }
      do {
        const o = this.next(/^(\?|["'<]|ob:Item$|obe:[EP]\d+$)/);
        parts.push({ kind: 'triple', s, p: p === 'rdf:type' ? 'a' : p, o });
      } while (this.take(','));
    } while (this.take(';') && !this.is('.') && !this.is('}'));
    if (!this.take('.') && !this.is('}') && !this.is('FILTER') && !this.is('OPTIONAL') && !this.is('VALUES')) no();
  }

  private or(): Expr {
    let left = this.and();
    while (this.take('||')) left = { kind: 'op', op: '||', left, right: this.and() };
    return left;
  }

  private and(): Expr {
    let left = this.comparison();
    while (this.take('&&')) left = { kind: 'op', op: '&&', left, right: this.comparison() };
    return left;
  }

  private comparison(): Expr {
    const left = this.primary();
    const op = this.tokens[this.i];
    if (!['=', '<', '>', '<=', '>='].includes(op)) return left;
    this.i++;
    return { kind: 'op', op, left, right: this.primary() };
  }

  private primary(): Expr {
    if (this.take('(')) {
      const e = this.or();
      this.need(')');
      return e;
    }
    const text = this.next(/^(\?|["']|[+-]?\d|[A-Za-z_]\w*$)/);
    if (!/^[A-Za-z_]/.test(text)) return { kind: 'term', text };
    this.need('(');
    const args: Expr[] = [];
    do args.push(this.or());
    while (this.take(','));
    this.need(')');
    return { kind: 'call', name: text.toUpperCase(), args };
  }
}

function split(e: Expr, op: '&&' | '||'): Expr[] {
  return e.kind === 'op' && e.op === op ? [...split(e.left, op), ...split(e.right, op)] : [e];
}

/** The text of a plain string literal. */
function stringOf(term: string): string {
  if (!/^(".*"|'.*')$/s.test(term)) no();
  return term.slice(1, -1).replace(/\\(u[0-9A-Fa-f]{4}|.)/g, (_, c: string) => {
    if (c.length === 5) return String.fromCharCode(parseInt(c.slice(1), 16));
    return ({ n: '\n', r: '\r', t: '\t', '"': '"', "'": "'", '\\': '\\' } as Record<string, string>)[c] ?? no();
  });
}

// ---- Parts → form ----

type Test =
  | { kind: 'langs'; langs: string[] }
  | { kind: 'bound' }
  | { kind: 'date'; part: 'YEAR' | 'MONTH' | 'DAY'; value: number }
  | { kind: 'value'; op: Op; value: string; literal: 'text' | 'folded' | 'number' | 'date' };

/** A variable with a value of the item. */
interface Value {
  property: string;
  tests: Test[];
}

const call = (e: Expr, name: string, n: number): Expr[] | null => (e.kind === 'call' && e.name === name && e.args.length === n ? e.args : null);
const termOf = (e: Expr | undefined): string => (e?.kind === 'term' ? e.text : no());
const varOf = (e: Expr | undefined): string => {
  const t = termOf(e);
  return isVar(t) ? t : no();
};

/** What a FILTER says, and about which variable. */
function testOf(e: Expr): { variable: string; test: Test } {
  // Languages: LANG(?x) = "tr", LANGMATCHES(LANG(?x), "tr"), or several with ||
  const langs = split(e, '||').map((part) => {
    const args = call(part, 'LANGMATCHES', 2) ?? (part.kind === 'op' && part.op === '=' ? [part.left, part.right] : null);
    const of = args && call(args[0], 'LANG', 1);
    return of ? { variable: varOf(of[0]), lang: stringOf(termOf(args[1])) } : null;
  });
  if (langs[0]) {
    const variable = langs[0].variable;
    return { variable, test: { kind: 'langs', langs: langs.map((l) => (l && l.variable === variable && isLang(l.lang) ? l.lang : no())) } };
  }
  const bound = call(e, 'BOUND', 1);
  if (bound) return { variable: varOf(bound[0]), test: { kind: 'bound' } };

  for (const [name, op] of [['CONTAINS', 'contains'], ['STRSTARTS', 'starts']] as const) {
    const args = call(e, name, 2);
    if (!args) continue;
    let text = args[0];
    const replaced = call(text, 'REPLACE', 3);
    if (replaced) {
      if (stringOf(termOf(replaced[1])) !== 'i\u0307|ı' || stringOf(termOf(replaced[2])) !== 'i') no();
      text = replaced[0];
    }
    // The form ignores case, so a test that does not is another one.
    const lower = call(text, 'LCASE', 1) ?? no();
    const value = stringOf(termOf(args[1]));
    return { variable: varOf((call(lower[0], 'STR', 1) ?? lower)[0]), test: { kind: 'value', op, value, literal: 'folded' } };
  }

  if (e.kind !== 'op') no();
  let { op, left, right } = e;
  if (left.kind === 'term' && !isVar(left.text)) {
    [left, right] = [right, left];
    op = ({ '<': '>', '>': '<', '<=': '>=', '>=': '<=' } as Record<string, string>)[op] ?? op;
  }
  const value = termOf(right);
  if (left.kind === 'call') {
    const variable = varOf(left.args[0]);
    if (op !== '=' || left.args.length !== 1) no();
    if (left.name === 'STR') return { variable, test: { kind: 'value', op: 'is', value: stringOf(value), literal: 'text' } };
    if (left.name !== 'YEAR' && left.name !== 'MONTH' && left.name !== 'DAY') no();
    return { variable, test: { kind: 'date', part: left.name, value: /^-?\d+$/.test(value) ? Number(value) : no() } };
  }
  const variable = varOf(left);
  if (/^[+-]?\d/.test(value)) {
    const ops: Record<string, Op> = { '=': 'eq', '>': 'gt', '>=': 'ge', '<': 'lt', '<=': 'le' };
    return { variable, test: { kind: 'value', op: ops[op] ?? no(), value, literal: 'number' } };
  }
  const date = /^["'](-?\d{4,}(-\d\d)?(-\d\d)?)["']\^\^xsd:(\w+)$/.exec(value) ?? no();
  if (date[4] !== (date[3] ? 'date' : date[2] ? 'gYearMonth' : 'gYear')) no();
  return { variable, test: { kind: 'value', op: op === '>=' ? 'from' : op === '<' ? 'before' : no(), value: date[1], literal: 'date' } };
}

class Reader {
  private readonly spec: BuilderSpec = { ...emptySpec(), limit: 0 };
  private main = '';
  /** Variables with a value the item must have, in order. */
  private readonly values = new Map<string, Value>();
  /** Variables of optional columns, and the languages they are looked for in. */
  private readonly optional = new Map<string, { property: string; langs: string[] }>();
  /** Name columns: variable → whose name. */
  private readonly names = new Map<string, { of: string; langs: string[]; required: boolean }>();
  private readonly langs: Record<string, string[]> = {};

  constructor(private readonly model: Model) {}

  read(q: Query): BuilderSpec {
    const { spec } = this;
    this.main = this.findMain(q.parts);
    this.checkOrder(q.parts);
    const values = q.parts.filter((p) => p.kind === 'values');
    if (values.length > 1) no();
    let all = false;
    for (const p of q.parts) {
      if (p.kind !== 'triple') continue;
      if (p.p === 'a') {
        if (p.s !== this.main || p.o !== 'ob:Item' || all) no();
        all = true;
      } else {
        this.triple(p.s, p.p, p.o, values[0]);
      }
    }
    if (values.length && !this.schemaIs(values[0].items)) no();

    const bound: string[] = [];
    for (const p of q.parts) {
      if (p.kind === 'optional') this.optionalPart(p.parts);
      else if (p.kind === 'absent') this.absentPart(p.parts);
      else if (p.kind === 'filter') {
        const { variable, test } = testOf(p.test);
        const name = this.names.get(variable);
        if (test.kind === 'bound') bound.push(variable);
        else if (this.values.has(variable)) this.values.get(variable)!.tests.push(test);
        // The name of a value, required in one language.
        else if (name?.required && !name.langs.length && test.kind === 'langs' && test.langs.length === 1) name.langs = test.langs;
        else no();
      }
    }
    this.output(q, bound);
    const typed = !!spec.schema || spec.conditions.some((c) => c.op === 'is');
    if (!q.count) this.preferBoxes(typed || all);
    // The form asks for the kind of entity exactly when no type or value is required.
    if (all === (typed || this.values.size > 0)) no();
    this.conditions();
    if (spec.conditions.some((c) => valueProblem(c, this.model) || c.value !== c.value.trim())) no();
    if (Object.keys(this.langs).length) spec.columnLangs = this.langs;
    return spec;
  }

  /** The variable everything is about: used as a subject, never as a value. */
  private findMain(parts: Part[]): string {
    const subjects = new Set<string>();
    const objects = new Set<string>();
    const walk = (list: Part[]) => {
      for (const p of list) {
        if (p.kind === 'triple') subjects.add(p.s), objects.add(p.o);
        else if (p.kind === 'optional' || p.kind === 'absent') walk(p.parts);
      }
    };
    walk(parts);
    const main = [...subjects].filter((s) => !objects.has(s));
    return main.length === 1 ? main[0] : no();
  }

  /**
   * OPTIONAL depends on what comes before it: its subject must be known by
   * then, and what it fills may not be required later.
   */
  private checkOrder(parts: Part[]): void {
    const known = new Set<string>();
    const filled = new Set<string>();
    for (const p of parts) {
      if (p.kind === 'triple') {
        if (filled.has(p.s) || filled.has(p.o)) no();
        known.add(p.s).add(p.o);
      } else if (p.kind === 'optional') {
        const first = p.parts[0];
        if (first?.kind !== 'triple' || !known.has(first.s) || known.has(first.o)) no();
        for (const x of p.parts) if (x.kind === 'triple') filled.add(x.o);
      }
    }
  }

  private datatype(property: string): Datatype | typeof NAME {
    return property === NAME ? NAME : (this.model.property(property)?.datatype ?? no());
  }

  private triple(s: string, p: string, o: string, values: { variable: string; items: string[] } | undefined): void {
    if (s !== this.main) {
      // The name of a value: ?place rdfs:label ?placeLabel
      if (p !== 'rdfs:label' || !isVar(o)) no();
      this.addName(o, s, true);
      return;
    }
    const property = p === 'rdfs:label' ? NAME : p.slice(4).split('/')[0];
    const type = this.datatype(property);
    if (p.includes('/')) {
      // Only as a schema's "Items of type".
      const items = values && o === values.variable ? values.items : [/^obe:(E\d+)$/.exec(o)?.[1] ?? no()];
      if (this.spec.schema) no();
      this.spec.schema = this.schemaFor(p, items) ?? no();
    } else if (values && o === values.variable) {
      if (this.spec.schema) no();
      this.spec.schema = this.schemaFor(p, values.items) ?? no();
    } else if (isVar(o)) {
      if (this.values.has(o) || o === this.main) no();
      this.values.set(o, { property, tests: [] });
    } else {
      const item = /^obe:([EP]\d+)$/.exec(o)?.[1];
      const schema = item && !this.spec.schema && !values ? this.schemaFor(p, [item]) : undefined;
      if (schema) this.spec.schema = schema;
      else this.add(property, 'is', this.constant(o, type));
    }
  }

  /** The value of `is` / `is not`, as the form has it. */
  private constant(o: string, type: Datatype | typeof NAME): string {
    if (type === 'item' || type === 'property') return /^obe:([EP]\d+)$/.exec(o)?.[1] ?? no();
    if (type === 'url') return /^<(.+)>$/.exec(o)?.[1] ?? no();
    return type === 'string' || type === 'external_id' ? stringOf(o) : no();
  }

  /** The schema whose items `path` leads to these types for. */
  private schemaFor(path: string, items: string[]): string | undefined {
    const wanted = [...new Set(items)].sort().join();
    return this.model.data.schemas.find((s) => {
      const types = Object.entries(s.applies_to ?? {}).filter(([, list]) => list.length);
      return types.length === 1 && this.model.typePath(s, types[0][0]) === path && [...types[0][1]].sort().join() === wanted;
    })?.id;
  }

  private schemaIs(items: string[]): boolean {
    const s = this.model.data.schemas.find((x) => x.id === this.spec.schema);
    return !!s && Object.values(s.applies_to ?? {}).some((list) => [...list].sort().join() === [...new Set(items)].sort().join());
  }

  private add(property: string, op: Op, value: string, langs?: string[]): void {
    const c: Condition = { key: this.spec.conditions.length + 1, property, op, value };
    this.spec.conditions.push(langs?.length ? { ...c, langs } : c);
  }

  private addName(variable: string, of: string, required: boolean, langs: string[] = []): void {
    const known = this.names.get(variable);
    if (this.values.has(variable) || this.optional.has(variable)) no();
    // The next language fills the gaps of the ones before it.
    if (known && !required && !known.required && known.of === of) known.langs.push(...langs);
    else if (known || [...this.names.values()].some((n) => n.of === of)) no();
    else this.names.set(variable, { of, langs, required });
  }

  private optionalPart(parts: Part[]): void {
    const [first, ...rest] = parts;
    if (first?.kind !== 'triple') no();
    if (!isVar(first.o)) no();
    const langs: string[] = [];
    for (const p of rest) {
      if (p.kind !== 'filter') continue;
      const { variable, test } = testOf(p.test);
      if (variable !== first.o || test.kind !== 'langs' || test.langs.length !== 1 || langs.length) no();
      langs.push(...test.langs);
    }
    const inner = rest.filter((p) => p.kind !== 'filter');
    if (first.p === 'rdfs:label') {
      if (inner.length || (first.s !== this.main && !this.values.has(first.s))) no();
      this.addName(first.o, first.s, false, langs);
      return;
    }
    if (first.s !== this.main || first.p === 'a') no();
    const property = first.p.slice(4);
    if (langs.length && this.datatype(property) !== 'text') no();
    const known = this.optional.get(first.o);
    if (known) {
      if (known.property !== property || !known.langs.length || !langs.length || inner.length) no();
      known.langs.push(...langs);
    } else {
      this.datatype(property);
      if (this.names.has(first.o) || [...this.optional.values(), ...this.values.values()].some((v) => v.property === property)) no();
      this.optional.set(first.o, { property, langs });
    }
    // The name of the optional value has to be looked for inside.
    for (const p of inner) {
      if (p.kind !== 'optional' || langs.length) no();
      const [label, filter, ...more] = p.parts;
      if (label?.kind !== 'triple' || label.p !== 'rdfs:label' || label.s !== first.o || !isVar(label.o) || filter?.kind !== 'filter' || more.length) no();
      const { variable, test } = testOf(filter.test);
      if (variable !== label.o || test.kind !== 'langs' || test.langs.length !== 1) no();
      this.addName(label.o, first.o, false, test.langs);
    }
  }

  private absentPart(parts: Part[]): void {
    const [first, filter, ...more] = parts;
    if (first?.kind !== 'triple' || first.s !== this.main || first.p === 'a' || more.length) no();
    const property = first.p === 'rdfs:label' ? NAME : first.p.slice(4);
    const type = this.datatype(property);
    if (!isVar(first.o)) {
      if (filter || (type !== 'item' && type !== 'property')) no();
      this.add(property, 'is_not', this.constant(first.o, type));
      return;
    }
    // A variable that is used elsewhere means "not this value".
    if (this.values.has(first.o) || this.names.has(first.o)) no();
    let langs: string[] = [];
    if (filter) {
      if (filter.kind !== 'filter' || !hasLang(type)) no();
      const { variable, test } = testOf(filter.test);
      if (variable !== first.o || test.kind !== 'langs') no();
      langs = test.langs;
    }
    this.add(property, 'none', '', langs);
  }

  /** Columns, their languages, and the order. */
  private output(q: Query, bound: string[]): void {
    const { spec } = this;
    spec.count = q.count;
    spec.limit = q.limit;
    if (q.count) {
      if (q.selected[0] !== this.main || this.optional.size || this.names.size || q.order || q.limit || bound.length) no();
      return;
    }
    // A label the item must have, shown in one language, is the item's name column.
    for (const [variable, v] of this.values) {
      const [test, ...more] = v.tests;
      if (v.property !== NAME || !q.selected.includes(variable) || test?.kind !== 'langs' || test.langs.length !== 1 || more.length) continue;
      this.values.delete(variable);
      this.addName(variable, this.main, true, test.langs);
    }

    const used = new Set<string>();
    const column = (variable: string) => {
      const property = this.values.get(variable)?.property ?? this.optional.get(variable)?.property ?? no();
      used.add(variable);
      if (!spec.columns.includes(property)) spec.columns.push(property);
      return property;
    };
    const require = (property: string) => (spec.required = [...(spec.required ?? []), property]);
    for (const variable of q.selected) {
      const name = this.names.get(variable);
      if (variable === this.main) continue;
      if (name) {
        if (!name.langs.length) {
          // A name in any language can only be shown to sort by it.
          if (q.order !== variable || name.of !== this.main || name.required) no();
          continue;
        }
        const property = name.of === this.main ? NAME : column(name.of);
        if (property !== NAME && !['item', 'property'].includes(this.datatype(property))) no();
        this.langs[property] = name.langs;
        used.add(variable);
        if (name.required || bound.includes(variable)) require(property);
      } else if (this.values.get(variable)?.property === NAME) {
        if (q.order !== variable) no();
      } else if (!(variable === q.order && variable === q.selected.at(-1) && this.optional.get(variable)?.langs.length === 0)) {
        const property = column(variable);
        const langs = this.optional.get(variable)?.langs ?? [];
        if (langs.length) this.langs[property] = langs;
        if (bound.includes(variable)) require(property);
      }
    }
    if (bound.some((v) => !used.has(v) || !(this.names.get(v) ?? this.optional.get(v))?.langs.length || this.names.get(v)?.required)) no();

    if (q.order) {
      const name = this.names.get(q.order);
      if (name) spec.sort = name.of === this.main ? NAME : no();
      else spec.sort = this.values.get(q.order)?.property ?? this.optional.get(q.order)?.property ?? no();
      // With a name column, the form sorts by that one.
      if (spec.sort === NAME && !name && this.langs[NAME]) no();
      spec.descending = q.descending;
      used.add(q.order);
    }
    // An unused OPTIONAL only repeats rows; the form has no place for it.
    if ([...this.names.keys(), ...this.optional.keys()].some((v) => !used.has(v))) no();
  }

  /**
   * "Only items with …" at a column and the condition "has a value" write the
   * same query. The box is what people tick, so it is preferred, as long as
   * something else (`started`) says which items the query is about.
   */
  private preferBoxes(started: boolean): void {
    const { spec, langs } = this;
    const boxes = [...this.values].filter(([variable, v]) => {
      if ([...this.values.values()].filter((x) => x.property === v.property).length > 1) return false;
      if (!v.tests.length) return [...this.names.values()].some((n) => n.of === variable) && !!spec.required?.includes(v.property);
      const [test] = v.tests;
      return this.datatype(v.property) === 'text' && spec.columns.includes(v.property) && v.tests.length === 1 && test.kind === 'langs' && test.langs.length === 1;
    });
    if (!started && boxes.length === this.values.size) return;
    for (const [variable, v] of boxes) {
      this.values.delete(variable);
      const [test] = v.tests;
      if (test?.kind !== 'langs') continue;
      langs[v.property] = test.langs;
      spec.required = [...(spec.required ?? []), v.property];
    }
  }

  /** The conditions on the values the item must have. */
  private conditions(): void {
    const groups = new Map<string, string>();
    const absent = this.spec.conditions.splice(0);
    for (const [variable, v] of this.values) {
      const type = this.datatype(v.property);
      const [langTest, ...others] = v.tests.filter((t) => t.kind === 'langs');
      const langs = langTest?.langs ?? [];
      if (others.length || (langs.length && !hasLang(type))) no();
      // Tests in the form are about one value, unless their languages differ.
      const group = `${v.property} ${[...langs].sort()}`;
      if (groups.has(group) || (groups.has(v.property) && !hasLang(type))) no();
      const shown = this.spec.sort === v.property || this.spec.columns.includes(v.property);
      // A column shows the first of them.
      if (shown && groups.has(v.property)) no();
      groups.set(group, variable).set(v.property, variable);

      const before = this.spec.conditions.length;
      const date: Partial<Record<'YEAR' | 'MONTH' | 'DAY', number>> = {};
      for (const t of v.tests) {
        if (t.kind === 'bound') no();
        if (t.kind === 'date') {
          if (type !== 'time' || date[t.part] !== undefined) no();
          date[t.part] = t.value;
        } else if (t.kind === 'value') {
          const fits =
            t.literal === 'number' ? type === 'quantity'
            : t.literal === 'date' ? type === 'time'
            : t.literal === 'text' ? type === 'text' || type === NAME
            : ['text', 'string', 'external_id', 'url', NAME].includes(type) && foldText(t.value) === t.value;
          if (!fits) no();
          this.add(v.property, t.op, t.value, langs);
        }
      }
      if (Object.keys(date).length) {
        const { YEAR: y, MONTH: m, DAY: d } = date;
        if (y === undefined || (d !== undefined && m === undefined)) no();
        const two = (n: number | undefined) => (n === undefined ? '' : `-${String(n).padStart(2, '0')}`);
        this.add(v.property, 'in', `${y < 0 ? '-' : ''}${String(Math.abs(y)).padStart(4, '0')}${two(m)}${two(d)}`);
      }
      if (this.spec.conditions.length === before) this.add(v.property, 'any', '', langs);
    }
    for (const c of absent) this.add(c.property, c.op, c.value, c.langs);
  }
}
