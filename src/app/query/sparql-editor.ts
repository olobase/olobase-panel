import { Component, ElementRef, OnDestroy, afterNextRender, effect, inject, input, output, signal, untracked } from '@angular/core';
import {
  Completion,
  CompletionContext,
  CompletionResult,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  startCompletion,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, bracketMatching, syntaxHighlighting } from '@codemirror/language';
import { sparql } from '@codemirror/legacy-modes/mode/sparql';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, StateEffect } from '@codemirror/state';
import { forceLinting, linter } from '@codemirror/lint';
import { Decoration, EditorView, ViewPlugin, ViewUpdate, WidgetType, hoverTooltip, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';

import { Api } from '../core/api';
import { EntityKind, SparqlTerm, Term } from '../core/models';
import { Context, contextAt, tokenize } from './context';
import { Model, PROPERTY_PREFIXES, keyHints, pname, problems } from './model';

export interface Prefix {
  prefix: string;
  iri: string;
}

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

const PREFIX_INFO: Record<string, string> = {
  obe: 'entities (obe:E5)',
  obd: 'direct value, best rank (obd:P1)',
  obp: 'property → statement node (obp:P1)',
  obv: 'statement → main value (obv:P1)',
  obq: 'statement → qualifier value (obq:P1)',
  obr: 'reference → value (obr:P1)',
  obs: 'statement nodes',
  obno: 'class of entities with “no value” (obno:P1)',
  obvn: 'statement → quantity value node: amount, unit, bounds (obvn:P1)',
  obqn: 'statement → qualifier quantity node (obqn:P1)',
  obrn: 'reference → quantity node (obrn:P1)',
  ob: 'Olobase vocabulary (ob:rank, ob:Item …)',
};

/** Terms of the `ob:` vocabulary. */
const OB_TERMS = [
  'Item', 'Property', 'Schema', 'Statement', 'PreferredRank', 'NormalRank', 'DeprecatedRank',
  'rank', 'reference', 'qualifier', 'property', 'datatype', 'key', 'appliesTo', 'field', 'required',
  'multiple', 'order', 'target', 'QuantityValue', 'amount', 'unit', 'lowerBound', 'upperBound',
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
  '&': { fontSize: '0.92rem', background: 'var(--surface)', color: 'var(--ink)', height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { fontFamily: 'var(--font-mono)', caretColor: 'var(--ink)' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', overflow: 'auto' },
  '.cm-gutters': { background: 'var(--surface-2)', color: 'var(--muted)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { background: 'transparent' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { background: 'var(--accent-soft) !important' },
  '.cm-tooltip': { background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--ink)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--accent-soft)', color: 'var(--ink)' },
  '.cm-completionDetail': { color: 'var(--muted)', fontStyle: 'normal', marginLeft: '0.6em' },
  '.ob-hover': { padding: '0.3rem 0.5rem', whiteSpace: 'pre-line', fontSize: '0.85rem' },
  '.ob-key': { margin: '0 0.15em 0 0.35em', padding: '0 0.35em', borderRadius: '3px', background: 'var(--chip)', color: 'var(--muted)', fontSize: '0.85em', userSelect: 'none' },
  '.cm-diagnostic': { fontSize: '0.85rem' },
  '.cm-completionInfo': { background: 'var(--surface)', border: '1px solid var(--line-strong)' },
});

/** Says that the hints have to be drawn again though the text is the same. */
const redrawKeys = StateEffect.define<null>();

/** A property's key after its ID: only shown, not part of the text. */
class KeyHint extends WidgetType {
  constructor(private readonly key: string) {
    super();
  }

  override eq(other: KeyHint): boolean {
    return other.key === this.key;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'ob-key';
    span.textContent = this.key;
    return span;
  }
}

/** A SPARQL editor (CodeMirror 6) that completes Olobase terms. */
@Component({
  selector: 'ob-sparql-editor',
  template: '',
  styles: ':host { display: block; min-height: 0; overflow: hidden; }',
})
export class SparqlEditor implements OnDestroy {
  private readonly api = inject(Api);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private view?: EditorView;

  /** The text; a change from outside replaces what the editor shows. */
  readonly value = input('');
  /** Which document the text belongs to: each keeps its own cursor and undo history. */
  readonly doc = input('');
  private shown = '';
  private readonly states = new Map<string, EditorState>();
  private readonly ready = signal(false);
  /** Prefixes available without declaring them. */
  readonly prefixes = input<Prefix[]>([]);
  /** Context queries already asked: query → rows. */
  private readonly asked = new Map<string, Promise<SparqlTerm[]>>();
  private readonly labels = new Map<string, Term | null>();
  /** The data model; suggestions, hover text and warnings use it. */
  readonly model = input<Model | null>(null);
  /** Shows the key of each property after its ID. */
  readonly keys = input(false);
  readonly changed = output<string>();
  readonly run = output<void>();

  private readonly extensions = [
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
      if (!u.docChanged) return;
      this.changed.emit(u.state.doc.toString());
      // A space after a subject or predicate: suggest what the data has there.
      const typed = u.transactions.some((t) => t.isUserEvent('input.type'));
      const pos = u.state.selection.main.head;
      if (typed && u.state.sliceDoc(pos - 1, pos) === ' ' && contextAt(u.state.doc.toString(), pos)) {
        queueMicrotask(() => startCompletion(u.view));
      }
    }),
    hoverTooltip((view, pos) => this.hover(view, pos), { hoverTime: 350 }),
    linter((view) => this.lint(view), { delay: 400 }),
    ViewPlugin.define(
      (view) => {
        const plugin = {
          hints: this.hints(view),
          update: (u: ViewUpdate) => {
            const asked = u.transactions.some((t) => t.effects.some((e) => e.is(redrawKeys)));
            if (u.docChanged || asked) plugin.hints = this.hints(u.view);
          },
        };
        return plugin;
      },
      { decorations: (p) => p.hints },
    ),
    theme,
  ];

  constructor() {
    effect(() => {
      if (this.model() && this.view) forceLinting(this.view);
    });
    effect(() => {
      this.keys();
      this.model();
      this.view?.dispatch({ effects: redrawKeys.of(null) });
    });
    effect(() => {
      const id = this.doc();
      const text = this.value();
      if (this.ready()) untracked(() => this.show(id, text));
    });
    afterNextRender(() => {
      this.shown = this.doc();
      this.view = new EditorView({ parent: this.host.nativeElement, state: this.state(this.value()) });
      this.view.focus();
      this.ready.set(true);
    });
  }

  private hints(view: EditorView) {
    const model = this.model();
    if (!this.keys() || !model) return Decoration.none;
    return Decoration.set(
      keyHints(view.state.doc.toString(), model).map((h) => Decoration.widget({ widget: new KeyHint(h.key), side: 1 }).range(h.at)),
    );
  }

  focus(): void {
    this.view?.focus();
  }

  private show(id: string, text: string): void {
    const view = this.view!;
    if (id !== this.shown) {
      this.states.set(this.shown, view.state);
      this.shown = id;
      const kept = this.states.get(id);
      view.setState(kept?.doc.toString() === text ? kept : this.state(text));
    } else if (view.state.doc.toString() !== text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    }
  }

  private state(doc: string): EditorState {
    return EditorState.create({ doc, extensions: this.extensions });
  }

  ngOnDestroy(): void {
    this.view?.destroy();
  }

  private async complete(ctx: CompletionContext): Promise<CompletionResult | null> {
    const doc = ctx.state.doc.toString();
    const context = contextAt(doc, ctx.pos);
    if (context) {
      const [fromModel, fromData] = await Promise.all([this.fromModel(context, doc), this.fromData(context)]);
      if (ctx.aborted) return null;
      const seen = new Set(fromModel.map((o) => o.label));
      const options = [...fromModel, ...fromData.filter((o) => !seen.has(o.label))];
      if (options.length) return { from: context.from, options, filter: false };
    }
    return this.fromVocabulary(ctx);
  }

  /**
   * What the data model says belongs here: a schema's fields for a subject
   * of its type, the parts of a statement node, entities of the expected
   * type for an item-valued property.
   */
  private async fromModel(c: Context, doc: string): Promise<Completion[]> {
    const model = this.model();
    if (!model) return [];
    const out: Completion[] = [];
    const add = (o: Completion) => out.push({ boost: 200 - out.length, ...o });
    if (c.slot.kind === 'predicate') {
      const node = model.nodeOf(doc, c.slot.subject);
      if (node && !node.reference) {
        const p = node.property;
        const section = `Statement of ${model.property(p)?.label?.value ?? p}`;
        add({ label: `obv:${p}`, detail: 'main value', type: 'property', section });
        if (model.property(p)?.datatype === 'quantity') {
          add({ label: `obvn:${p}`, detail: 'value node: amount, unit, bounds', type: 'property', section });
        }
        add({ label: 'ob:rank', detail: 'preferred / normal / deprecated', type: 'property', section });
        for (const q of model.fieldsOf(p).flatMap((f) => f.qualifiers ?? [])) {
          add({ label: `obq:${q.property}`, detail: `qualifier · ${model.describe(q.property)}`, type: 'property', section });
        }
        add({ label: 'ob:reference', detail: 'reference node (obr:… inside)', type: 'property', section });
      }
      if (model.isQuantityNode(doc, c.slot.subject)) {
        const section = 'Quantity value';
        add({ label: 'ob:amount', detail: 'xsd:decimal', type: 'property', section });
        add({ label: 'ob:unit', detail: 'an item (obe:…)', type: 'property', section });
        add({ label: 'ob:lowerBound', detail: 'xsd:decimal', type: 'property', section });
        add({ label: 'ob:upperBound', detail: 'xsd:decimal', type: 'property', section });
      }
      for (const schema of model.schemasFor(doc, c.slot.subject)) {
        const section = `Schema: ${schema.label?.value ?? schema.id}`;
        for (const f of schema.fields) {
          add({
            label: `obd:${f.property}`,
            displayLabel: model.property(f.property)?.label?.value ?? f.property,
            detail: `obd:${f.property} · ${f.type}${f.required ? ' · required' : ''}`,
            type: 'property',
            section,
          });
        }
      }
    } else {
      const n = pname(c.slot.predicate);
      if (c.slot.predicate === 'ob:rank') {
        for (const r of ['PreferredRank', 'NormalRank', 'DeprecatedRank']) add({ label: `ob:${r}`, type: 'constant', section: 'Ranks' });
      } else if (n && PROPERTY_PREFIXES.includes(n.prefix)) {
        const prop = model.property(n.local);
        if (prop) {
          const name = (prop.key ?? prop.id).replace(/\W+/g, '_');
          if (n.prefix === 'obp') {
            add({ label: `?${name}_statement`, detail: 'statement node', type: 'variable', section: 'Variables' });
          } else if (prop.datatype === 'item' && c.word && !/^[?$]/.test(c.word)) {
            const { targets, subtypes } = model.targetsOf(prop.id);
            const text = c.word.replace(/^obe:/, '');
            let found = targets.length ? await this.search(text, 'item', targets, subtypes) : [];
            const section = found.length ? 'Expected types' : 'Items';
            if (!found.length) found = await this.search(text, 'item');
            for (const o of found) add({ ...o, label: `obe:${o.label}`, apply: `obe:${o.label}`, section });
          } else {
            add({ label: `?${name}`, detail: prop.datatype, type: 'variable', section: 'Variables' });
          }
        }
      }
    }
    const word = c.word.toLocaleLowerCase();
    return out.filter(
      (o) => !c.word || o.section === 'Items' || o.section === 'Expected types' ||
        `${o.label} ${o.displayLabel ?? ''}`.toLocaleLowerCase().includes(word.replace(/^[\w-]*:/, '')),
    );
  }

  private async hover(view: EditorView, pos: number) {
    const model = this.model();
    const tok = tokenize(view.state.doc.toString()).find((t) => t.from <= pos && pos < t.to);
    const n = tok && pname(tok.text);
    if (!tok || !n) return null;
    let text = '';
    if (PROPERTY_PREFIXES.includes(n.prefix) && model?.property(n.local)) {
      text = model.describe(n.local);
      const schemas = model.data.schemas.filter((s) => s.fields.some((f) => f.property === n.local));
      if (schemas.length) text += `\nIn schemas: ${schemas.map((s) => s.label?.value ?? s.id).join(', ')}`;
    } else if (n.prefix === 'obe' && /^[EPS]\d+$/.test(n.local)) {
      if (!this.labels.has(n.local)) {
        try {
          const { labels } = await this.api.labels([n.local]);
          this.labels.set(n.local, labels[n.local] ?? null);
        } catch {
          return null;
        }
      }
      text = this.labels.get(n.local)?.value ?? `${n.local} (no label, or it does not exist)`;
    } else if (PREFIX_INFO[n.prefix]) {
      text = `${n.prefix}: ${PREFIX_INFO[n.prefix]}`;
    }
    if (!text) return null;
    return {
      pos: tok.from,
      end: tok.to,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'ob-hover';
        dom.textContent = text;
        return { dom };
      },
    };
  }

  private lint(view: EditorView) {
    const model = this.model();
    if (!model) return [];
    return problems(view.state.doc.toString(), model).map((p) => ({
      from: p.from,
      to: p.to,
      severity: p.severity,
      message: p.message,
      actions: p.fix
        ? [{ name: `Use ${p.fix}`, apply: (v: EditorView, from: number, to: number) => v.dispatch({ changes: { from, to, insert: p.fix! } }) }]
        : [],
    }));
  }

  /** What the data has at this place in the pattern, most frequent first. */
  private async fromData(c: Context): Promise<Completion[]> {
    let rows = this.asked.get(c.query);
    if (!rows) {
      rows = this.api
        .sparql(c.query)
        .then((r) => (r.results?.bindings ?? []).map((b) => b['ob_c_value']).filter((t): t is SparqlTerm => !!t))
        .catch(() => []);
      if (this.asked.size > 200) this.asked.clear();
      this.asked.set(c.query, rows);
    }
    const terms = await rows;
    const ids = terms.map((t) => this.entityId(t)).filter((id): id is string => !!id && !this.labels.has(id));
    if (ids.length) {
      try {
        const { labels } = await this.api.labels([...new Set(ids)].slice(0, 500));
        for (const id of ids) this.labels.set(id, labels[id] ?? null);
      } catch {
        // Without labels the IDs are shown.
      }
    }
    const word = c.word.replace(/^[\w-]*:/, '').toLocaleLowerCase();
    const options: Completion[] = [];
    terms.forEach((t, i) => {
      const text = this.serialize(t);
      const id = this.entityId(t);
      const label = id ? this.labels.get(id)?.value : undefined;
      const hay = `${text} ${label ?? ''}`.toLocaleLowerCase();
      if (c.word && !hay.includes(word) && !text.startsWith(c.word)) return;
      options.push({
        label: text,
        displayLabel: label ? `${label}` : text,
        detail: label ? text : undefined,
        type: c.slot.kind === 'predicate' ? 'property' : t.type === 'uri' ? 'class' : 'text',
        boost: 99 - Math.min(i, 99),
        section: c.slot.kind === 'predicate' ? 'Used here' : 'Values here',
      });
    });
    return options;
  }

  /** A result term as SPARQL source: prefixed name, IRI or literal. */
  private serialize(t: SparqlTerm): string {
    if (t.type === 'uri') {
      for (const p of this.sortedPrefixes()) {
        const local = t.value.slice(p.iri.length);
        if (t.value.startsWith(p.iri) && /^[\w-]*$/.test(local)) return `${p.prefix}:${local}`;
      }
      return `<${t.value}>`;
    }
    if (t.type === 'bnode') return `_:${t.value}`;
    const s = JSON.stringify(t.value);
    if (t['xml:lang']) return `${s}@${t['xml:lang']}`;
    if (t.datatype && !t.datatype.endsWith('#string')) return `${s}^^${this.serialize({ type: 'uri', value: t.datatype })}`;
    return s;
  }

  private entityId(t: SparqlTerm): string | undefined {
    if (t.type !== 'uri') return undefined;
    for (const p of this.sortedPrefixes()) {
      if (/^ob(e|d|p|v|q|r|no|vn|qn|rn)$/.test(p.prefix) && t.value.startsWith(p.iri)) {
        const local = t.value.slice(p.iri.length);
        return /^[EPS]\d+$/.test(local) ? local : undefined;
      }
    }
    return undefined;
  }

  private sortedPrefixes(): Prefix[] {
    return [...this.prefixes()].sort((a, b) => b.iri.length - a.iri.length);
  }

  /** Keywords, prefixes and searches by name (no data context needed). */
  private async fromVocabulary(ctx: CompletionContext): Promise<CompletionResult | null> {
    // prefix:local — a prefixed name being typed.
    const pname = ctx.matchBefore(/[A-Za-z][\w-]*:[\w-]*/);
    if (pname) {
      const colon = pname.text.indexOf(':');
      const prefix = pname.text.slice(0, colon);
      const local = pname.text.slice(colon + 1);
      const from = pname.from + colon + 1;
      if (ENTITY_PREFIXES.has(prefix) || PROPERTY_PREFIXES.includes(prefix)) {
        const kind: EntityKind | undefined = PROPERTY_PREFIXES.includes(prefix) ? 'property' : undefined;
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
      ...this.prefixes().map(({ prefix: p }) => ({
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
  private async search(text: string, kind?: EntityKind, types: string[] = [], subtypes = false): Promise<Completion[]> {
    try {
      const page = await this.api.search(text, { kind, limit: 15, type: types.length ? types.join(',') : undefined, subtypes: subtypes || undefined });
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
