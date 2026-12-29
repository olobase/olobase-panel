import { Entity, Revision, Statement } from './models';

export type Action = 'create' | 'edit' | 'delete' | 'restore';

/** One line of a revision's summary, e.g. `+ label (de)` or `~ population`. */
export interface Difference {
  type: 'added' | 'removed' | 'changed';
  /** What changed: `label`, `description`, `aliases`, a property key, or a field. */
  what: string;
  /** Language, or how many statements of a property changed. */
  detail?: string;
  /** Set when `what` is a property whose statements changed. */
  statement?: true;
}

export function isStatement(d: Difference): boolean {
  return !!d.statement;
}

/**
 * What a revision did. The history API does not say, so it is worked out from
 * the list: the first revision creates, a revision marked `deleted` deletes, and
 * the one after a deletion restores. `revisions` is newest first, as served.
 */
export function actions(revisions: Revision[]): Map<number, Action> {
  const out = new Map<number, Action>();
  const oldestFirst = [...revisions].sort((a, b) => a.rev - b.rev);
  let wasDeleted = false;
  for (const r of oldestFirst) {
    if (r.deleted) out.set(r.rev, 'delete');
    else if (r.rev === 1) out.set(r.rev, 'create');
    else if (wasDeleted) out.set(r.rev, 'restore');
    else out.set(r.rev, 'edit');
    wasDeleted = !!r.deleted;
  }
  return out;
}

/** Fields compared as a whole (property and schema settings). */
const PLAIN_FIELDS = ['datatype', 'key', 'formatter_url', 'equivalent_iri', 'applies_to', 'include_subtypes', 'languages', 'fields'] as const;

/** The differences between two versions of an entity; `before` is absent for a new entity. */
export function changes(before: Entity | undefined, after: Entity): Difference[] {
  const out: Difference[] = [];

  terms(out, 'label', before?.labels, after.labels);
  terms(out, 'description', before?.descriptions, after.descriptions);
  terms(out, 'aliases', before?.aliases, after.aliases);

  for (const f of PLAIN_FIELDS) {
    const a = before?.[f];
    const b = after[f];
    if (same(a, b)) continue;
    out.push({ type: a === undefined ? 'added' : b === undefined ? 'removed' : 'changed', what: f });
  }

  const props = new Set([...Object.keys(before?.statements ?? {}), ...Object.keys(after.statements ?? {})]);
  for (const p of [...props].sort()) {
    statements(out, p, before?.statements?.[p] ?? [], after.statements?.[p] ?? []);
  }
  return out;
}

function terms<T>(out: Difference[], what: string, a: Record<string, T> = {}, b: Record<string, T> = {}): void {
  const langs = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const lang of [...langs].sort()) {
    if (same(a[lang], b[lang])) continue;
    const type = a[lang] === undefined ? 'added' : b[lang] === undefined ? 'removed' : 'changed';
    out.push({ type, what, detail: lang });
  }
}

/** Statements are matched by their ID; one entry per property, counting each kind of change. */
function statements(out: Difference[], property: string, a: Statement[], b: Statement[]): void {
  const old = new Map(a.map((s) => [s.id, s]));
  const now = new Map(b.map((s) => [s.id, s]));
  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const [id, s] of now) {
    const o = old.get(id);
    if (!o) added++;
    else if (!same(o, s)) changed++;
  }
  for (const id of old.keys()) if (!now.has(id)) removed++;

  if (added && !removed && !changed && !a.length) {
    out.push({ type: 'added', what: property, detail: count(added), statement: true });
  } else if (removed && !added && !changed && !b.length) {
    out.push({ type: 'removed', what: property, detail: count(removed), statement: true });
  } else if (changed === 1 && !added && !removed) {
    out.push({ type: 'changed', what: property, statement: true });
  } else if (added || removed || changed) {
    const parts = [added && `${added} added`, changed && `${changed} changed`, removed && `${removed} removed`];
    out.push({ type: 'changed', what: property, detail: parts.filter(Boolean).join(', '), statement: true });
  }
}

function count(n: number): string | undefined {
  return n > 1 ? `${n} values` : undefined;
}

/** Deep equality of JSON values; object key order does not matter. */
function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)))
      : x,
  );
}
