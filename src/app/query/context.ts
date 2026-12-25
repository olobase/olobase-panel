/**
 * Context-sensitive completion for SPARQL: finds where the cursor is in a
 * triple pattern and builds a query that asks the data what can come there,
 * given everything the query already says before it.
 *
 * Pure functions, no I/O: the editor sends the built query to `/sparql`.
 */

export type Token = { text: string; from: number; to: number };

/**
 * Splits SPARQL into tokens, leaving out comments. IRIs, strings, prefixed
 * names, variables and punctuation are one token each. An unfinished string
 * or IRI runs to the end of the text.
 */
export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (from: number, to: number) => out.push({ text: src.slice(from, to), from, to });
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === '#') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '"' || c === "'") {
      const from = i;
      const long = src.startsWith(c.repeat(3), i);
      i += long ? 3 : 1;
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2;
        } else if (long ? src.startsWith(c.repeat(3), i) : src[i] === c) {
          i += long ? 3 : 1;
          break;
        } else if (!long && src[i] === '\n') {
          break;
        } else {
          i++;
        }
      }
      // A language tag or datatype belongs to the literal.
      const m = /^(@[A-Za-z][\w-]*|\^\^(<[^>\s]*>|[\w-]*:[\w.-]*))/.exec(src.slice(i));
      if (m) i += m[0].length;
      push(from, Math.min(i, src.length));
    } else if (c === '<' && /^<[^\s<>"{}|^`\\]*(>|$)/.test(src.slice(i))) {
      const from = i;
      i = src.indexOf('>', i);
      i = i < 0 ? src.length : i + 1;
      push(from, i);
    } else if ('{}().,;[]'.includes(c)) {
      push(i, i + 1);
      i++;
    } else {
      const from = i;
      while (i < src.length && !/[\s{}().,;[\]#"'<]/.test(src[i])) i++;
      if (i === from) i++;
      push(from, i);
    }
  }
  return out;
}

/** What the cursor is completing. */
export type Slot =
  | { kind: 'predicate'; subject: string }
  | { kind: 'object'; subject: string; predicate: string };

export interface Context {
  slot: Slot;
  /** The word being typed (may be empty). */
  word: string;
  /** Where that word starts in the text. */
  from: number;
  /** The query to run: `?ob_c_value` and `?ob_c_count` columns. */
  query: string;
}

const VALUE = '?ob_c_value';
const COUNT = '?ob_c_count';
const KEYWORD = /^(FILTER|OPTIONAL|BIND|VALUES|MINUS|UNION|GRAPH|SERVICE|SELECT|WHERE|ORDER|GROUP|HAVING|LIMIT|OFFSET|NOT|EXISTS)$/i;

/** A token that can be a subject, predicate or object. */
function isTerm(t: string): boolean {
  if (/^[?$][\w]+$/.test(t)) return true;
  if (/^<[^>]*>$/.test(t)) return true;
  if (t === 'a') return true;
  if (/^["']/.test(t)) return true;
  if (/^[+-]?\d/.test(t)) return true;
  if (/^(true|false)$/.test(t)) return true;
  return /^[A-Za-z][\w.-]*:[\w.-]*$|^:[\w.-]*$/.test(t);
}

/**
 * The completion context at `pos`, or `null` when the cursor is not in a
 * triple pattern (or the pattern is too complex to guess: property paths,
 * blank-node brackets, collections).
 */
export function contextAt(src: string, pos: number): Context | null {
  const before = src.slice(0, pos);
  const tokens = tokenize(before);
  // The word being typed: a token that touches the cursor.
  let word = '';
  let from = pos;
  const last = tokens.at(-1);
  if (last && last.to === pos && /^[\w?$:<-]/.test(last.text) && !/^["']/.test(last.text)) {
    word = last.text;
    from = last.from;
    tokens.pop();
  }

  // The query pattern: the first `{` opens it (the prologue has none).
  const open = tokens.findIndex((t) => t.text === '{');
  if (open < 0) return null;

  // The current statement: tokens after the last `.`, `{` or `}` at any depth.
  let start = tokens.length;
  while (start > open + 1 && !['.', '{', '}'].includes(tokens[start - 1].text)) start--;
  const stmt = tokens.slice(start).map((t) => t.text);
  if (stmt.some((t) => ['(', ')', '[', ']'].includes(t) || KEYWORD.test(t))) return null;
  if (stmt.some((t) => !isTerm(t) && t !== ';' && t !== ',')) return null;

  if (stmt.length === 0) return null; // Subject position: stage 1 completion.
  const subject = stmt[0];
  let slot: Slot;
  // Predicate-object pairs after the subject, split on `;`.
  const rest = stmt.slice(1);
  const parts: string[][] = [[]];
  for (const t of rest) {
    if (t === ';') parts.push([]);
    else parts.at(-1)!.push(t);
  }
  const cur = parts.at(-1)!;
  if (cur.length === 0) {
    slot = { kind: 'predicate', subject };
  } else if (cur.length === 1) {
    slot = { kind: 'object', subject, predicate: cur[0] };
  } else if (cur.at(-1) === ',') {
    slot = { kind: 'object', subject, predicate: cur[0] };
  } else {
    return null; // After a complete triple: the next thing is `.` or `;`.
  }
  if (!isTerm(subject)) return null;
  if (slot.kind === 'object' && /^["'\d]/.test(slot.predicate)) return null;

  // Context: the pattern before the current statement, with open groups
  // closed. The new triple goes after them, so it is not OPTIONAL itself.
  const ctxTokens = tokens.slice(open + 1, start);
  let depth = 0;
  for (const t of ctxTokens) {
    if (t.text === '{') depth++;
    if (t.text === '}') depth--;
  }
  const body = before.slice(tokens[open].to, start > open + 1 ? tokens[start - 1].to : tokens[open].to);
  let ctx = body.trim();
  // A trailing `{` (cursor right inside a group) leaves an empty group.
  ctx += ' }'.repeat(Math.max(depth, 0));
  if (ctx && !/[.{}]\s*$/.test(ctx)) ctx += ' .';
  const prologue = tokens
    .slice(0, open)
    .map((t) => t.text)
    .join(' ')
    .match(/(PREFIX\s+[\w-]*:\s*<[^>]*>|BASE\s+<[^>]*>)/gi) ?? [];

  const triple =
    slot.kind === 'predicate'
      ? `${subject} ${VALUE} ?ob_c_o .`
      : `${subject} ${slot.predicate} ${VALUE} .`;
  const query =
    `${prologue.join('\n')}\nSELECT ${VALUE} (COUNT(${VALUE}) AS ${COUNT}) WHERE {\n${ctx}\n${triple}\n}\n` +
    `GROUP BY ${VALUE} ORDER BY DESC(${COUNT}) LIMIT 100`;
  return { slot, word, from, query: query.trimStart() };
}
