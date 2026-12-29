/**
 * What the query editor knows about the data model (`GET /sparql/model`), and
 * the pure rules that turn it into suggestions, hover text and warnings.
 */
import { DataModel, ModelProperty, ModelSchema, SchemaField } from '../core/models';
import { tokenize } from './context';

export type Triple = [string, string, string];

/** Prefixes whose local name is a property ID. */
export const PROPERTY_PREFIXES = ['obd', 'obp', 'obv', 'obq', 'obr', 'obno', 'obvn', 'obqn', 'obrn'];

const STRUCTURE = /^(FILTER|OPTIONAL|BIND|VALUES|MINUS|UNION|GRAPH|SERVICE|SELECT|WHERE|ORDER|GROUP|HAVING|LIMIT|OFFSET|NOT|EXISTS|PREFIX|BASE|DISTINCT|AS|BY)$/i;

/**
 * The plain triple patterns of a query (`s p o`, with `;` and `,`). Anything
 * inside parentheses or brackets is skipped; good enough to know what a
 * variable stands for.
 */
export function triples(src: string): Triple[] {
  const out: Triple[] = [];
  let parens = 0;
  let cur: string[] = [];
  let s = '';
  let p = '';
  const flush = () => {
    cur = [];
    s = p = '';
  };
  for (const { text: t } of tokenize(src)) {
    if (t === '(' || t === '[') parens++;
    else if (t === ')' || t === ']') parens = Math.max(0, parens - 1);
    if (parens || t === ')' || t === ']') continue;
    if (t === '.' || t === '{' || t === '}' || STRUCTURE.test(t)) {
      flush();
    } else if (t === ';') {
      cur = [s];
    } else if (t === ',') {
      cur = [s, p];
    } else {
      cur.push(t);
      if (cur.length === 1) s = t;
      if (cur.length === 2) p = t;
      if (cur.length === 3) {
        out.push([s, p, t]);
        cur = [s, p, t];
      }
    }
  }
  return out;
}

/** `obd:P1` → `{ prefix: 'obd', local: 'P1' }`. */
export function pname(t: string): { prefix: string; local: string } | null {
  const m = /^([A-Za-z][\w-]*):([\w-]*)$/.exec(t);
  return m ? { prefix: m[1], local: m[2] } : null;
}

export class Model {
  private readonly byId = new Map<string, ModelProperty>();
  private readonly byKey = new Map<string, ModelProperty>();

  constructor(readonly data: DataModel) {
    for (const p of data.properties) {
      this.byId.set(p.id, p);
      if (p.key) this.byKey.set(p.key, p);
    }
  }

  property(id: string): ModelProperty | undefined {
    return this.byId.get(id);
  }

  propertyByKey(key: string): ModelProperty | undefined {
    return this.byKey.get(key);
  }

  /** "instance of (instance_of) · item" */
  describe(id: string): string {
    const p = this.byId.get(id);
    if (!p) return '';
    const name = p.label?.value ?? id;
    return `${name}${p.key && p.key !== name ? ` (${p.key})` : ''} · ${p.datatype}`;
  }

  /** From an item to the types it counts as for the schema: `obd:P1`, with subtypes `obd:P1/obd:P18*`. */
  typePath(schema: ModelSchema, property: string): string {
    const sub = schema.include_subtypes && this.data.subtype_property;
    return `obd:${property}${sub ? `/obd:${sub}*` : ''}`;
  }

  /** The schemas whose `applies_to` the query states for `subject`. */
  schemasFor(src: string, subject: string): ModelSchema[] {
    const stated = new Set(
      triples(src)
        .filter(([s]) => s === subject)
        .map(([, p, o]) => `${p} ${o}`),
    );
    return this.data.schemas.filter((s) =>
      Object.entries(s.applies_to ?? {}).some(([p, items]) => items.some((e) => stated.has(`obd:${p} obe:${e}`) || stated.has(`${this.typePath(s, p)} obe:${e}`))),
    );
  }

  /**
   * The property whose statement node `subject` is: `?x obp:P5 subject`.
   * `reference` when `subject` is a reference node of such a statement.
   */
  nodeOf(src: string, subject: string): { property: string; reference: boolean } | null {
    const all = triples(src);
    const statementOf = (node: string) => {
      for (const [, p, o] of all) {
        const n = pname(p);
        if (o === node && n?.prefix === 'obp' && this.byId.has(n.local)) return n.local;
      }
      return null;
    };
    const direct = statementOf(subject);
    if (direct) return { property: direct, reference: false };
    for (const [s, p, o] of all) {
      if (o === subject && p === 'ob:reference') {
        const prop = statementOf(s);
        if (prop) return { property: prop, reference: true };
      }
    }
    return null;
  }

  /** `subject` is a quantity value node: `?x obvn:P5 subject` (or obqn:, obrn:). */
  isQuantityNode(src: string, subject: string): boolean {
    return triples(src).some(([, p, o]) => o === subject && /^ob(vn|qn|rn):P\d+$/.test(p));
  }

  /** The types the schemas expect as values of `property`; with their subtypes if one of those schemas includes them. */
  targetsOf(property: string): { targets: string[]; subtypes: boolean } {
    const expecting = this.data.schemas
      .map((s) => ({ s, targets: s.fields.filter((f) => f.property === property).flatMap((f) => Object.values(f.target ?? {}).flat()) }))
      .filter((x) => x.targets.length);
    return { targets: expecting.flatMap((x) => x.targets), subtypes: expecting.some((x) => x.s.include_subtypes) };
  }

  /** The schema fields for `property`, across all schemas. */
  fieldsOf(property: string): SchemaField[] {
    return this.data.schemas.flatMap((s) => s.fields.filter((f) => f.property === property));
  }
}

export interface Problem {
  from: number;
  to: number;
  severity: 'error' | 'warning';
  message: string;
  /** A replacement that fixes it. */
  fix?: string;
}

/** Where the query names properties by ID, and their keys. */
export function keyHints(src: string, model: Model): { at: number; key: string }[] {
  return tokenize(src).flatMap((t) => {
    if (/^["'<#?$]/.test(t.text)) return [];
    // A path such as `obd:P1/obd:P3*` is one token with several names.
    return [...t.text.matchAll(/([A-Za-z][\w-]*):(P\d+)(?![\w-])/g)].flatMap((m) => {
      const key = PROPERTY_PREFIXES.includes(m[1]) ? model.property(m[2])?.key : undefined;
      return key ? [{ at: t.from + m.index + m[0].length, key }] : [];
    });
  });
}

/** IDs and keys used in the wrong place. */
export function problems(src: string, model: Model): Problem[] {
  const out: Problem[] = [];
  for (const t of tokenize(src)) {
    const n = pname(t.text);
    if (!n || !PROPERTY_PREFIXES.includes(n.prefix) || !n.local) continue;
    if (/^P\d+$/.test(n.local)) {
      if (!model.property(n.local)) {
        out.push({ ...t, severity: 'warning', message: `There is no property ${n.local}.` });
      }
      continue;
    }
    const byKey = model.propertyByKey(n.local);
    if (byKey) {
      out.push({
        ...t,
        severity: 'error',
        message: `In RDF, properties are named by ID: ${n.prefix}:${byKey.id} (${n.local}).`,
        fix: `${n.prefix}:${byKey.id}`,
      });
    } else if (/^[ES]\d+$/.test(n.local)) {
      out.push({ ...t, severity: 'error', message: `${n.prefix}: takes a property ID; ${n.local} is not a property (obe:${n.local}).` });
    }
  }
  return out;
}
