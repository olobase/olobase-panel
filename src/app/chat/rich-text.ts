/** A piece of a line. */
export interface Part {
  kind: 'text' | 'bold' | 'code';
  text: string;
}

export interface Block {
  kind: 'text' | 'bullets' | 'numbers' | 'code';
  /** Lines of a paragraph, or list items; for `code` one part each. */
  lines: Part[][];
  /** The first number of a numbered list. */
  start: number;
}

/**
 * The little Markdown that models are asked to use: paragraphs, lists, bold
 * and code. Everything else stays text, links too: what a model writes is
 * never HTML and never something to click.
 */
export function richText(text: string): Block[] {
  const blocks: Block[] = [];
  let fence = false;
  let fresh = true;
  const add = (kind: Block['kind'], line: Part[], start = 1) => {
    const last = blocks.at(-1);
    if (!fresh && last?.kind === kind) last.lines.push(line);
    else blocks.push({ kind, lines: [line], start });
    fresh = false;
  };
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      fence = !fence;
      fresh = true;
    } else if (fence) {
      add('code', [{ kind: 'code', text: line }]);
    } else if (!line.trim()) {
      // A blank line between the items of a list does not end it.
      const last = blocks.at(-1)?.kind;
      fresh = last !== 'bullets' && last !== 'numbers';
    } else {
      const item = /^\s*(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/.exec(line);
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      if (item) add(item[1] ? 'bullets' : 'numbers', parts(item[3]), Number(item[2] ?? 1));
      else if (heading) add('text', [{ kind: 'bold', text: heading[1].replaceAll('**', '') }]);
      else add('text', parts(line));
    }
  }
  return blocks;
}

function parts(line: string): Part[] {
  return line
    .split(/(`[^`]+`|\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((t) => {
      if (/^`[^`]+`$/.test(t)) return { kind: 'code', text: t.slice(1, -1) };
      if (/^\*\*[^*]+\*\*$/.test(t)) return { kind: 'bold', text: t.slice(2, -2) };
      return { kind: 'text', text: t };
    });
}
