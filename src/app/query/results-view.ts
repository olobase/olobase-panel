import { Component, computed, inject, input, linkedSignal, output, signal, effect } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api } from '../core/api';
import { SparqlResults, SparqlTerm, Term } from '../core/models';
import { Model } from './model';
import { Prefix } from './sparql-editor';

interface Cell {
  text: string;
  /** Entity ID, for a link to its page. */
  id?: string;
  /** Full IRI, as a tooltip. */
  title?: string;
  lang?: string;
}

/** Rows drawn at once; a table with every row of a large result freezes the page. */
const STEP = 500;

/** The answer of a query: a table with labels and links, or yes / no. */
@Component({
  selector: 'ob-results-view',
  imports: [RouterLink],
  template: `
    @let r = result();
    <div class="bar">
      @if (r.boolean === undefined) {
        <span class="muted">{{ rows().length.toLocaleString('en') }} {{ rows().length === 1 ? 'row' : 'rows' }} · {{ ms() }} ms</span>
      } @else {
        <span class="muted">{{ ms() }} ms</span>
      }
      <span class="spacer"></span>
      @if (rows().length) {
        <button type="button" (click)="download('csv')">CSV</button>
        <button type="button" (click)="download('json')">JSON</button>
      }
      <button type="button" (click)="closed.emit()">Close</button>
    </div>
    <div class="scroll" tabindex="0" role="region" aria-label="Results">
      @if (r.boolean !== undefined) {
        <p class="answer">Answer: <strong>{{ r.boolean ? 'yes' : 'no' }}</strong></p>
      } @else if (rows().length) {
        <table class="plain">
          <thead><tr>@for (v of vars(); track v) { <th>{{ v }}</th> }</tr></thead>
          <tbody>
            @for (row of drawn(); track $index) {
              <tr>
                @for (v of vars(); track v) {
                  @let c = cell(row[v]);
                  <td [title]="c.title ?? ''">
                    @if (c.id) {
                      <a [routerLink]="['/entity', c.id]">{{ labelOf(c.id) ?? c.id }}</a>
                      @if (labelOf(c.id)) { <span class="id"> {{ c.id }}</span> }
                      @if (keyOf(c.id); as key) { <span class="key" title="Property key">{{ key }}</span> }
                    } @else {
                      {{ c.text }}@if (c.lang) { <span class="id"> &#64;{{ c.lang }}</span> }
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
        @if (drawn().length < rows().length) {
          <p class="more">
            <span class="muted">The first {{ drawn().length.toLocaleString('en') }} rows are shown; the downloads have all of them.</span>
            <button type="button" (click)="limit.set(limit() + step)">Show more</button>
          </p>
        }
      } @else {
        <p class="answer muted">No results.</p>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 0; height: 100%; }
    .bar { display: flex; gap: 0.5rem; align-items: center; padding: 0.35rem 0.75rem; border-bottom: 1px solid var(--line); flex: none; }
    .bar button { height: 1.9rem; }
    .spacer { flex: 1; }
    .scroll { flex: 1; min-height: 0; overflow: auto; }
    .scroll:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    /* The sticky header needs its own line: collapsed borders scroll away. */
    table.plain { border-collapse: separate; border-spacing: 0; }
    th { position: sticky; top: 0; background: var(--surface-2); }
    table.plain th { text-transform: none; letter-spacing: 0; font-family: var(--font-mono); }
    th:first-child, td:first-child { padding-left: 0.75rem; }
    td { overflow-wrap: anywhere; min-width: 6rem; }
    .key { margin-left: 0.35em; padding: 0 0.35em; border-radius: 3px; background: var(--chip); color: var(--muted); font-family: var(--font-mono); font-size: 0.85em; }
    .answer, .more { padding: 0 0.75rem; }
    .answer { font-size: 1.1rem; }
    .more { display: flex; gap: 0.75rem; align-items: center; }
  `,
})
export class ResultsView {
  private readonly api = inject(Api);

  readonly result = input.required<SparqlResults>();
  readonly ms = input(0);
  readonly prefixes = input<Prefix[]>([]);
  readonly model = input<Model | null>(null);
  /** Show the keys of properties; items have none. */
  readonly keys = input(false);
  /** File name of downloads, without the extension. */
  readonly name = input('query-results');
  readonly closed = output<void>();

  protected readonly step = STEP;
  protected readonly limit = linkedSignal({ source: this.result, computation: () => STEP });
  protected readonly vars = computed(() => this.result().head.vars ?? []);
  protected readonly rows = computed(() => this.result().results?.bindings ?? []);
  protected readonly drawn = computed(() => this.rows().slice(0, this.limit()));
  private readonly labels = signal<Record<string, Term>>({});
  private readonly asked = new Set<string>();
  /** Namespace → prefix, longest namespace first. */
  private readonly namespaces = computed(() => [...this.prefixes()].sort((a, b) => b.iri.length - a.iri.length));

  constructor() {
    effect(() => {
      const ids = new Set<string>();
      if (!this.namespaces().length) return;
      for (const row of this.drawn()) {
        for (const t of Object.values(row)) {
          const id = t.type === 'uri' ? this.entityId(t.value) : undefined;
          if (id && !this.asked.has(id)) ids.add(id);
        }
      }
      void this.loadLabels([...ids]);
    });
  }

  protected labelOf(id: string): string | undefined {
    return this.labels()[id]?.value;
  }

  protected keyOf(id: string): string | undefined {
    return this.keys() ? this.model()?.property(id)?.key : undefined;
  }

  protected cell(t: SparqlTerm | undefined): Cell {
    if (!t) return { text: '' };
    if (t.type === 'uri') {
      const id = this.entityId(t.value);
      if (id) return { text: id, id, title: t.value };
      return { text: this.compact(t.value), title: t.value };
    }
    if (t.type === 'bnode') return { text: `_:${t.value}` };
    return { text: t.value, lang: t['xml:lang'], title: t.datatype ? this.compact(t.datatype) : undefined };
  }

  protected download(format: 'csv' | 'json'): void {
    let body: string;
    let type: string;
    if (format === 'json') {
      body = JSON.stringify(this.result(), null, 2);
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
    a.download = `${this.name().replace(/[\\/:*?"<>|\s]+/g, '-')}.${format}`;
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

  private async loadLabels(ids: string[]): Promise<void> {
    for (const id of ids) this.asked.add(id);
    for (let i = 0; i < ids.length; i += 500) {
      try {
        const { labels } = await this.api.labels(ids.slice(i, i + 500));
        this.labels.update((l) => ({ ...l, ...labels }));
      } catch {
        return; // Labels are a convenience; IDs are shown instead.
      }
    }
  }
}
