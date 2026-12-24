import { Statement } from '../core/models';

/** One part both sides changed differently (`409 edit_conflict`). */
export interface Conflict {
  path: string;
  statement_id?: string;
  base?: unknown;
  theirs?: unknown;
  ours?: unknown;
}

export type Side = 'ours' | 'theirs';

type Doc = Record<string, unknown> & { statements?: Record<string, Statement[]> };

const STATEMENT = /^statements\.([^.[]+)\[\d+\](?:\.(value|rank|qualifiers|references))?$/;
const TERM = /^(labels|descriptions)\.(.+)$/;

/**
 * The document to send after a conflict: the server's `merged` document
 * (which holds our side in each conflict) with their side put in wherever
 * `choices` says so. Statements are found by ID, since their position in
 * `merged` can differ from the path's index.
 */
export function resolve(merged: Doc, conflicts: Conflict[], choices: Side[]): Doc {
  const doc = structuredClone(merged);
  conflicts.forEach((c, i) => {
    if (choices[i] !== 'theirs') return;
    const t = TERM.exec(c.path);
    if (t) {
      const map = { ...((doc[t[1]] as Record<string, unknown>) ?? {}) };
      if (c.theirs === undefined) delete map[t[2]];
      else map[t[2]] = c.theirs;
      doc[t[1]] = map;
      return;
    }
    const s = STATEMENT.exec(c.path);
    if (s) {
      const [, property, part] = s;
      const statements = { ...(doc.statements ?? {}) };
      const list = [...(statements[property] ?? [])];
      const at = list.findIndex((x) => x.id === c.statement_id);
      if (!part) {
        // A whole statement: one side removed it.
        if (c.theirs === undefined) {
          if (at >= 0) list.splice(at, 1);
        } else if (at >= 0) list[at] = c.theirs as Statement;
        else list.push(c.theirs as Statement);
      } else if (at >= 0) {
        list[at] = { ...list[at], [part]: c.theirs };
      }
      if (list.length) statements[property] = list;
      else delete statements[property];
      doc.statements = statements;
      return;
    }
    // A property or schema setting.
    if (c.theirs === undefined) delete doc[c.path];
    else doc[c.path] = c.theirs;
  });
  return doc;
}

/** "label (en)", "population (P4) · value", … for a conflict's path. */
export function describe(path: string, name: (id: string) => string): string {
  const t = TERM.exec(path);
  if (t) return `${t[1] === 'labels' ? 'label' : 'description'} (${t[2]})`;
  const s = STATEMENT.exec(path);
  if (s) return s[2] ? `${name(s[1])} · ${s[2]}` : `${name(s[1])} · statement`;
  return path;
}
