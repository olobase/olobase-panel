import { Component, computed, inject, resource, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { SparqlResults, SparqlTerm, Term } from '../core/models';
import { Model } from './model';
import { SparqlEditor } from './sparql-editor';

const EXAMPLES: { title: string; query: string }[] = [
  {
    title: 'Items with their labels',
    query: 'SELECT ?item ?label WHERE {\n  ?item a ob:Item ;\n        rdfs:label ?label .\n}\nLIMIT 20\n',
  },
  {
    title: 'Properties and their datatypes',
    query: 'SELECT ?property ?label ?datatype WHERE {\n  ?property a ob:Property ;\n            ob:datatype ?datatype .\n  OPTIONAL { ?property rdfs:label ?label }\n}\nORDER BY ?property\n',
  },
  {
    title: 'Statements with their rank',
    query: 'SELECT ?item ?property ?value ?rank WHERE {\n  ?item ?p ?statement .\n  ?statement a ob:Statement ;\n             ob:property ?property ;\n             ob:rank ?rank .\n  OPTIONAL { ?statement ?v ?value . FILTER(STRSTARTS(STR(?v), STR(obv:))) }\n}\nLIMIT 20\n',
  },
  {
    title: 'Count entities by kind',
    query: 'SELECT ?kind (COUNT(?e) AS ?count) WHERE {\n  ?e a ?kind .\n  VALUES ?kind { ob:Item ob:Property ob:Schema }\n}\nGROUP BY ?kind\n',
  },
];

interface Cell {
  text: string;
  /** Entity ID, for a link to its page. */
  id?: string;
  /** Full IRI, as a tooltip. */
  title?: string;
  lang?: string;
}

/** `/query?q=`: write and run SPARQL queries. */
@Component({
  selector: 'ob-query-page',
  imports: [RouterLink, SparqlEditor],
  template: `
    <h1>Query</h1>
    <p class="muted intro">
      SPARQL 1.1, read-only. The prefixes below need no <code>PREFIX</code> line. After a subject or a predicate, suggestions come from the data, given
      what the query already says; type <code>obd:</code> or <code>obe:</code> followed by a name to look up
      properties and entities; hover a name to see what it is; Ctrl+Space shows suggestions,
      Ctrl+Enter runs the query.
    </p>
    <ob-sparql-editor [value]="text()" [prefixes]="prefixes.value()?.prefixes ?? []" [model]="model()" (changed)="text.set($event)" (run)="runQuery()" />
    <div class="bar">
      <button type="button" class="primary" (click)="runQuery()" [disabled]="busy() || !text().trim()">
        {{ busy() ? 'Running…' : 'Run' }}
      </button>
      <select aria-label="Examples" (change)="example($any($event.target))">
        <option value="">Examples…</option>
        @for (e of examples; track e.title; let i = $index) { <option [value]="i">{{ e.title }}</option> }
      </select>
      <span class="spacer"></span>
      @if (rows().length) {
        <span class="muted">{{ rows().length }} {{ rows().length === 1 ? 'row' : 'rows' }} · {{ ms() }} ms</span>
        <button type="button" (click)="download('csv')">CSV</button>
        <button type="button" (click)="download('json')">JSON</button>
      }
    </div>

    @if (error(); as err) { <div class="notice error"><pre>{{ err }}</pre></div> }
    @if (result(); as r) {
      @if (r.boolean !== undefined) {
        <p class="answer">Answer: <strong>{{ r.boolean ? 'yes' : 'no' }}</strong></p>
      } @else if (rows().length) {
        <div class="table-wrap">
          <table class="plain">
            <thead><tr>@for (v of vars(); track v) { <th>{{ v }}</th> }</tr></thead>
            <tbody>
              @for (row of rows(); track $index) {
                <tr>
                  @for (v of vars(); track v) {
                    @let c = cell(row[v]);
                    <td [title]="c.title ?? ''">
                      @if (c.id) {
                        <a [routerLink]="['/entity', c.id]">{{ labelOf(c.id) ?? c.id }}</a>
                        @if (labelOf(c.id)) { <span class="id"> {{ c.id }}</span> }
                      } @else {
                        {{ c.text }}@if (c.lang) { <span class="id"> &#64;{{ c.lang }}</span> }
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="muted">No results.</p>
      }
    }

    <details class="prefixes">
      <summary>Prefixes</summary>
      <table class="plain">
        @for (p of prefixes.value()?.prefixes ?? []; track p.prefix) {
          <tr><td><code>{{ p.prefix }}:</code></td><td><code>{{ p.iri }}</code></td></tr>
        }
      </table>
    </details>
  `,
  styles: `
    :host {
      --q-keyword: #7b3fb0; --q-var: #1565c0; --q-string: #2e7d32; --q-iri: #8a5a00; --q-number: #b3261e;
    }
    :host-context(:root[data-theme='dark']) {
      --q-keyword: #c79bf2; --q-var: #82b4f5; --q-string: #8fd18f; --q-iri: #e8c26a; --q-number: #f29b94;
    }
    @media (prefers-color-scheme: dark) {
      :host-context(:root:not([data-theme='light'])) {
        --q-keyword: #c79bf2; --q-var: #82b4f5; --q-string: #8fd18f; --q-iri: #e8c26a; --q-number: #f29b94;
      }
    }
    .intro { margin-top: 0; }
    .bar { display: flex; gap: 0.5rem; align-items: center; margin: 0.6rem 0 1rem; flex-wrap: wrap; }
    .spacer { flex: 1; }
    .table-wrap { overflow-x: auto; }
    td .id { color: var(--muted); font-size: 0.82em; }
    pre { white-space: pre-wrap; margin: 0; font-family: var(--font-mono); font-size: 0.85rem; }
    .prefixes { margin-top: 1.5rem; }
    .prefixes summary { cursor: pointer; color: var(--muted); }
    .answer { font-size: 1.1rem; }
  `,
})
export class QueryPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly editor = viewChild.required(SparqlEditor);

  readonly text = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly result = signal<SparqlResults | null>(null);
  readonly ms = signal(0);
  readonly labels = signal<Record<string, Term>>({});
  readonly examples = EXAMPLES;

  readonly prefixes = resource({ loader: () => this.api.sparqlPrefixes() });
  private readonly modelData = resource({ loader: () => this.api.sparqlModel() });
  readonly model = computed(() => {
    const d = this.modelData.value();
    return d ? new Model(d) : null;
  });
  /** Namespace → prefix, longest namespace first. */
  private readonly namespaces = computed(() =>
    [...(this.prefixes.value()?.prefixes ?? [])].sort((a, b) => b.iri.length - a.iri.length),
  );
  readonly vars = computed(() => this.result()?.head.vars ?? []);
  readonly rows = computed(() => this.result()?.results?.bindings ?? []);

  constructor() {
    const q = new URLSearchParams(location.search).get('q');
    if (q) {
      this.text.set(q);
      queueMicrotask(() => this.runQuery());
    }
  }

  example(select: HTMLSelectElement): void {
    const e = EXAMPLES[Number(select.value)];
    select.value = '';
    if (e) {
      this.text.set(e.query);
      this.editor().set(e.query);
    }
  }

  async runQuery(): Promise<void> {
    const query = this.text();
    if (!query.trim() || this.busy()) return;
    this.router.navigate([], { queryParams: { q: query }, replaceUrl: true });
    this.busy.set(true);
    this.error.set('');
    const started = performance.now();
    try {
      const r = await this.api.sparql(query);
      this.ms.set(Math.round(performance.now() - started));
      this.result.set(r);
      await this.loadLabels(r);
    } catch (e) {
      this.result.set(null);
      this.error.set(e instanceof ApiError ? e.message : String(e));
    } finally {
      this.busy.set(false);
    }
  }

  labelOf(id: string): string | undefined {
    return this.labels()[id]?.value;
  }

  cell(t: SparqlTerm | undefined): Cell {
    if (!t) return { text: '' };
    if (t.type === 'uri') {
      const id = this.entityId(t.value);
      if (id) return { text: id, id, title: t.value };
      return { text: this.compact(t.value), title: t.value };
    }
    if (t.type === 'bnode') return { text: `_:${t.value}` };
    return { text: t.value, lang: t['xml:lang'], title: t.datatype ? this.compact(t.datatype) : undefined };
  }

  download(format: 'csv' | 'json'): void {
    const r = this.result();
    if (!r) return;
    let body: string;
    let type: string;
    if (format === 'json') {
      body = JSON.stringify(r, null, 2);
      type = 'application/sparql-results+json';
    } else {
      const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
      const lines = [this.vars().map(esc).join(',')];
      for (const row of this.rows()) lines.push(this.vars().map((v) => esc(row[v]?.value ?? '')).join(','));
      body = lines.join('\r\n') + '\r\n';
      type = 'text/csv';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type }));
    a.download = `query-results.${format}`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** `E5` for an entity or property IRI (obe:E5, obd:P1 …). */
  private entityId(iri: string): string | undefined {
    for (const p of this.namespaces()) {
      if (iri.startsWith(p.iri) && /^ob(e|d|p|v|q|r|no|vn|qn|rn)$/.test(p.prefix)) {
        const local = iri.slice(p.iri.length);
        return /^[EPS]\d+$/.test(local) ? local : undefined;
      }
    }
    return undefined;
  }

  private compact(iri: string): string {
    for (const p of this.namespaces()) {
      if (iri.startsWith(p.iri)) return `${p.prefix}:${iri.slice(p.iri.length)}`;
    }
    return iri;
  }

  private async loadLabels(r: SparqlResults): Promise<void> {
    const ids = new Set<string>();
    for (const row of r.results?.bindings ?? []) {
      for (const t of Object.values(row)) {
        const id = t.type === 'uri' ? this.entityId(t.value) : undefined;
        if (id && !(id in this.labels())) ids.add(id);
      }
    }
    const all = [...ids];
    for (let i = 0; i < all.length; i += 500) {
      try {
        const { labels } = await this.api.labels(all.slice(i, i + 500));
        this.labels.update((l) => ({ ...l, ...labels }));
      } catch {
        return; // Labels are a convenience; IDs are shown instead.
      }
    }
  }
}
