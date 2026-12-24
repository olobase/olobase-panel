import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';

import { DiffChange, Snak, SnakMap, Statement, Term } from '../core/models';
import { ValueView } from './value';

/** How a change's old and new sides are shown. */
type Shape = 'text' | 'snak' | 'statement' | 'reference' | 'json';

interface Row {
  op: DiffChange['op'];
  /** Section heading: "Labels", or a property's label. */
  group: string;
  /** What changed within the group: "en", "rank", "qualifier · point in time". */
  part: string;
  shape: Shape;
  old?: unknown;
  new?: unknown;
}

const STATEMENT = /^statements\.(P\d+)\[\d+\](.*)$/;
const QUALIFIER = /^\.qualifiers\.(P\d+)\[\d+\]$/;
const REFERENCE = /^\.references\[\d+\]$/;
const TERM = /^(labels|descriptions|aliases)\.([^[]+)(\[\d+\])?$/;

const TERM_NAMES: Record<string, string> = { labels: 'Labels', descriptions: 'Descriptions', aliases: 'Aliases' };

/** The changes of a diff as a table: one row per change, old value left, new value right. */
@Component({
  selector: 'ob-diff-table',
  imports: [NgTemplateOutlet, ValueView],
  template: `
    @if (rows().length) {
      <table class="diff-table">
        <thead>
          <tr><th class="part"></th><th>Before</th><th>After</th></tr>
        </thead>
        @for (g of groups(); track g.name) {
          <tbody>
            <tr class="group"><th colspan="3">{{ g.name }}</th></tr>
            @for (r of g.rows; track $index) {
              <tr [class]="r.op">
                <th class="part" scope="row">{{ r.part }}</th>
                <td class="old">
                  @if (r.op !== 'added') {
                    <ng-container *ngTemplateOutlet="side; context: { $implicit: r.old, shape: r.shape }" />
                  }
                </td>
                <td class="new">
                  @if (r.op !== 'removed') {
                    <ng-container *ngTemplateOutlet="side; context: { $implicit: r.new, shape: r.shape }" />
                  }
                </td>
              </tr>
            }
          </tbody>
        }
      </table>
    } @else {
      <p class="muted none">No differences.</p>
    }

    <ng-template #side let-v let-shape="shape">
      @switch (shape) {
        @case ('snak') { <ob-value [snak]="asSnak(v)" [labels]="labels()" /> }
        @case ('statement') {
          <ob-value [snak]="asStatement(v).value" [labels]="labels()" />
          @if (asStatement(v).rank && asStatement(v).rank !== 'normal') {
            <span class="tag">{{ asStatement(v).rank }}</span>
          }
          @for (q of snakList(asStatement(v).qualifiers); track $index) {
            <div class="sub">{{ name(q.property) }}: <ob-value [snak]="q.snak" [labels]="labels()" /></div>
          }
          @if (asStatement(v).references?.length; as n) {
            <div class="sub muted">{{ n }} {{ n === 1 ? 'reference' : 'references' }}</div>
          }
        }
        @case ('reference') {
          @for (q of snakList(asMap(v)); track $index) {
            <div>{{ name(q.property) }}: <ob-value [snak]="q.snak" [labels]="labels()" /></div>
          }
        }
        @case ('json') { <pre>{{ pretty(v) }}</pre> }
        @default { {{ v }} }
      }
    </ng-template>
  `,
  styles: `
    .diff-table { width: 100%; border-collapse: collapse; margin: 0.75rem 0 1.25rem; font-size: 0.9rem; }
    .diff-table th, .diff-table td { text-align: left; vertical-align: top; padding: 0.35rem 0.55rem; border-bottom: 1px solid var(--line); }
    .diff-table thead th { font-size: 0.8rem; color: var(--muted); font-weight: 600; }
    .diff-table .part { width: 12rem; font-weight: normal; color: var(--ink-soft); }
    .diff-table td { width: calc(50% - 6rem); overflow-wrap: anywhere; }
    .group th { background: var(--chip); font-weight: 600; font-size: 0.85rem; }
    .removed .old, .changed .old { background: var(--rem-bg); }
    .added .new, .changed .new { background: var(--add-bg); }
    .sub { font-size: 0.85rem; margin-top: 0.15rem; }
    .tag { font-size: 0.75rem; margin-left: 0.4rem; padding: 0 0.35rem; border-radius: 3px; background: var(--chip); }
    pre { margin: 0; font-size: 0.8rem; white-space: pre-wrap; }
    .none { font-style: italic; }
  `,
})
export class DiffTable {
  readonly changes = input.required<DiffChange[]>();
  readonly labels = input<Record<string, Term>>({});

  protected readonly rows = computed(() => this.changes().map((c) => this.row(c)));

  /** Rows grouped by section, in the order the server sent them. */
  protected readonly groups = computed(() => {
    const out: { name: string; rows: Row[] }[] = [];
    for (const r of this.rows()) {
      const last = out[out.length - 1];
      if (last?.name === r.group) last.rows.push(r);
      else out.push({ name: r.group, rows: [r] });
    }
    return out;
  });

  private row(c: DiffChange): Row {
    const base = { op: c.op, old: c.old, new: c.new };
    const t = TERM.exec(c.path);
    if (t) return { ...base, group: TERM_NAMES[t[1]], part: t[2], shape: 'text' };

    const s = STATEMENT.exec(c.path);
    if (s) {
      const [, property, rest] = s;
      const group = this.name(property);
      if (!rest) return { ...base, group, part: 'statement', shape: 'statement' };
      if (rest === '.value') return { ...base, group, part: 'value', shape: 'snak' };
      if (rest === '.rank') return { ...base, group, part: 'rank', shape: 'text' };
      const q = QUALIFIER.exec(rest);
      if (q) return { ...base, group, part: `qualifier · ${this.name(q[1])}`, shape: 'snak' };
      if (REFERENCE.test(rest)) return { ...base, group, part: 'reference', shape: 'reference' };
    }
    const plain = typeof c.old !== 'object' && typeof c.new !== 'object';
    return { ...base, group: 'Settings', part: c.path, shape: plain ? 'text' : 'json' };
  }

  /** A property or entity ID with its label: "instance of (P1)". */
  protected name(id: string): string {
    const l = this.labels()[id]?.value;
    return l ? `${l} (${id})` : id;
  }

  protected snakList(map: SnakMap | undefined): { property: string; snak: Snak }[] {
    return Object.entries(map ?? {}).flatMap(([property, list]) => list.map((snak) => ({ property, snak })));
  }

  protected asSnak = (v: unknown) => v as Snak;
  protected asStatement = (v: unknown) => v as Statement;
  protected asMap = (v: unknown) => v as SnakMap;
  protected pretty = (v: unknown) => JSON.stringify(v, null, 2);
}
