import { Component, ElementRef, OnDestroy, afterNextRender, inject, input, output } from '@angular/core';
import {
  Completion,
  CompletionContext,
  CompletionResult,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, bracketMatching, syntaxHighlighting } from '@codemirror/language';
import { sparql } from '@codemirror/legacy-modes/mode/sparql';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';

import { Api } from '../core/api';
import { EntityKind } from '../core/models';

/** SPARQL 1.1 keywords and built-in functions offered while typing. */
const KEYWORDS = [
  'SELECT', 'DISTINCT', 'REDUCED', 'WHERE', 'FILTER', 'OPTIONAL', 'UNION', 'MINUS', 'GRAPH',
  'BIND', 'VALUES', 'AS', 'ORDER BY', 'GROUP BY', 'HAVING', 'LIMIT', 'OFFSET', 'ASC', 'DESC',
  'ASK', 'CONSTRUCT', 'DESCRIBE', 'NOT EXISTS', 'EXISTS', 'IN', 'NOT IN', 'PREFIX', 'BASE', 'a',
  'COUNT', 'SUM', 'MIN', 'MAX', 'AVG', 'SAMPLE', 'GROUP_CONCAT', 'SEPARATOR',
  'LANG', 'LANGMATCHES', 'DATATYPE', 'STR', 'IRI', 'BOUND', 'COALESCE', 'IF', 'REGEX', 'CONTAINS',
  'STRSTARTS', 'STRENDS', 'STRLEN', 'LCASE', 'UCASE', 'YEAR', 'MONTH', 'DAY', 'NOW', 'isIRI', 'isLiteral',
];

/** What follows each installation prefix: an entity, or a property. */
const ENTITY_PREFIXES = new Set(['obe']);
const PROPERTY_PREFIXES = new Set(['obd', 'obp', 'obv', 'obq', 'obr', 'obno']);

const PREFIX_INFO: Record<string, string> = {
  obe: 'entities (obe:E5)',
  obd: 'direct value, best rank (obd:P1)',
  obp: 'property → statement node (obp:P1)',
  obv: 'statement → main value (obv:P1)',
  obq: 'statement → qualifier value (obq:P1)',
  obr: 'reference → value (obr:P1)',
  obs: 'statement nodes',
  obno: 'class of entities with “no value” (obno:P1)',
  ob: 'Olobase vocabulary (ob:rank, ob:Item …)',
};

/** Terms of the `ob:` vocabulary. */
const OB_TERMS = [
  'Item', 'Property', 'Schema', 'Statement', 'PreferredRank', 'NormalRank', 'DeprecatedRank',
  'rank', 'reference', 'qualifier', 'property', 'datatype', 'key', 'appliesTo', 'field', 'required',
  'multiple', 'order', 'target',
  'String', 'Text', 'ExternalId', 'Url', 'Quantity', 'Time', 'GlobeCoordinate',
];

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--q-keyword)', fontWeight: '600' },
  { tag: [tags.variableName], color: 'var(--q-var)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--q-string)' },
  { tag: [tags.atom, tags.url], color: 'var(--q-iri)' },
  { tag: [tags.meta, tags.typeName], color: 'var(--q-iri)' },
  { tag: tags.number, color: 'var(--q-number)' },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.operator, color: 'var(--ink-soft)' },
]);

const theme = EditorView.theme({
  '&': { fontSize: '0.92rem', background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--line-strong)', borderRadius: '6px' },
  '&.cm-focused': { outline: '2px solid var(--accent)', outlineOffset: '-1px' },
  '.cm-content': { fontFamily: 'var(--font-mono)', minHeight: '12rem', caretColor: 'var(--ink)' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)' },
  '.cm-gutters': { background: 'var(--surface-2)', color: 'var(--muted)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { background: 'transparent' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { background: 'var(--accent-soft) !important' },
  '.cm-tooltip': { background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--ink)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--accent-soft)', color: 'var(--ink)' },
  '.cm-completionDetail': { color: 'var(--muted)', fontStyle: 'normal', marginLeft: '0.6em' },
  '.cm-completionInfo': { background: 'var(--surface)', border: '1px solid var(--line-strong)' },
});

/** A SPARQL editor (CodeMirror 6) that completes Olobase terms. */
@Component({
  selector: 'ob-sparql-editor',
  template: '',
  styles: ':host { display: block; }',
})
export class SparqlEditor implements OnDestroy {
  private readonly api = inject(Api);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private view?: EditorView;

  readonly value = input('');
  /** Prefixes available without declaring them. */
  readonly prefixes = input<string[]>([]);
  readonly changed = output<string>();
  readonly run = output<void>();

  constructor() {
    afterNextRender(() => {
      this.view = new EditorView({
        parent: this.host.nativeElement,
        state: EditorState.create({
          doc: this.value(),
          extensions: [
            lineNumbers(),
            history(),
            bracketMatching(),
            closeBrackets(),
            highlightSelectionMatches(),
            StreamLanguage.define(sparql),
            syntaxHighlighting(highlight),
            placeholder('SELECT ?item ?label WHERE { ?item rdfs:label ?label } LIMIT 10'),
            autocompletion({ override: [(c) => this.complete(c)], activateOnTyping: true }),
            keymap.of([
              { key: 'Mod-Enter', run: () => (this.run.emit(), true) },
              ...closeBracketsKeymap,
              ...completionKeymap,
              ...searchKeymap,
              ...historyKeymap,
              ...defaultKeymap,
              indentWithTab,
            ]),
            EditorView.lineWrapping,
            EditorView.contentAttributes.of({ 'aria-label': 'SPARQL query' }),
            EditorView.updateListener.of((u) => {
              if (u.docChanged) this.changed.emit(u.state.doc.toString());
            }),
            theme,
          ],
        }),
      });
    });
  }

  /** Replaces the text (e.g. an example query). */
  set(text: string): void {
    this.view?.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
    this.view?.focus();
  }

  ngOnDestroy(): void {
    this.view?.destroy();
  }

  private async complete(ctx: CompletionContext): Promise<CompletionResult | null> {
    // prefix:local — a prefixed name being typed.
    const pname = ctx.matchBefore(/[A-Za-z][\w-]*:[\w-]*/);
    if (pname) {
      const colon = pname.text.indexOf(':');
      const prefix = pname.text.slice(0, colon);
      const local = pname.text.slice(colon + 1);
      const from = pname.from + colon + 1;
      if (ENTITY_PREFIXES.has(prefix) || PROPERTY_PREFIXES.has(prefix)) {
        const kind: EntityKind | undefined = PROPERTY_PREFIXES.has(prefix) ? 'property' : undefined;
        if (!local) {
          return ctx.explicit ? { from, options: [], filter: false } : null;
        }
        const options = await this.search(local, kind);
        if (ctx.aborted) return null;
        return { from, options, filter: false };
      }
      if (prefix === 'ob') {
        return { from, options: OB_TERMS.map((t) => ({ label: t, type: /^[A-Z]/.test(t) ? 'class' : 'property' })), validFor: /^[\w-]*$/ };
      }
      return null;
    }
    // ?variable — the variables already used in the query.
    const variable = ctx.matchBefore(/[?$][\w]*/);
    if (variable) {
      const seen = new Set(ctx.state.doc.toString().match(/[?$][A-Za-z_]\w*/g) ?? []);
      seen.delete(variable.text);
      return { from: variable.from, options: [...seen].map((v) => ({ label: v, type: 'variable' })), validFor: /^[?$]\w*$/ };
    }
    const word = ctx.matchBefore(/[A-Za-z_]\w*/);
    if (!word && !ctx.explicit) return null;
    const options: Completion[] = [
      ...this.prefixes().map((p) => ({
        label: `${p}:`,
        type: 'namespace',
        detail: PREFIX_INFO[p] ?? '',
        boost: p.startsWith('ob') ? 2 : 1,
      })),
      ...KEYWORDS.map((k) => ({ label: k, type: 'keyword' })),
    ];
    return { from: word?.from ?? ctx.pos, options, validFor: /^\w*$/ };
  }

  /** Entities (or properties) by label, alias, key or ID. */
  private async search(text: string, kind?: EntityKind): Promise<Completion[]> {
    try {
      const page = await this.api.search(text, { kind, limit: 15 });
      return page.results.map((r) => ({
        label: r.id,
        displayLabel: r.label ? `${r.label.value}` : r.id,
        detail: r.match.type === 'key' ? `${r.id} · ${r.match.text}` : r.id,
        info: r.description?.value,
        type: r.kind === 'property' ? 'property' : 'class',
        apply: r.id,
      }));
    } catch {
      return [];
    }
  }
}
