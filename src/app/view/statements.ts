import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Statement, Term } from '../core/models';
import { ValueView } from './value';

/**
 * Statements grouped by property, Wikidata-like: the property on the left,
 * its values on the right, qualifiers under each value, references folded.
 */
@Component({
  selector: 'ob-statements',
  imports: [RouterLink, ValueView],
  template: `
    @for (group of groups(); track group.property) {
      <section class="group">
        <div class="property">
          <a [routerLink]="['/entity', group.property]">{{ labelOf(group.property) }}</a>
          @if (labelOf(group.property) !== group.property) {
            <span class="key">{{ group.property }}</span>
          }
        </div>
        <div class="values">
          @for (st of group.statements; track $index) {
            <div class="statement" [class.deprecated]="st.rank === 'deprecated'">
              <div class="main">
                @if (st.rank === 'preferred') {
                  <span class="rank" title="Preferred rank">▲</span>
                } @else if (st.rank === 'deprecated') {
                  <span class="rank" title="Deprecated rank">▼</span>
                }
                <ob-value [snak]="st.value" [labels]="labels()" />
              </div>
              @for (q of entries(st.qualifiers); track q[0]) {
                <div class="qualifier">
                  <a [routerLink]="['/entity', q[0]]">{{ labelOf(q[0]) }}</a>:
                  @for (v of q[1]; track $index; let last = $last) {
                    <ob-value [snak]="v" [labels]="labels()" />@if (!last) {, }
                  }
                </div>
              }
              @if (st.references?.length) {
                <details class="references">
                  <summary>{{ st.references!.length }} {{ st.references!.length === 1 ? 'reference' : 'references' }}</summary>
                  @for (ref of st.references; track $index) {
                    <div class="reference">
                      @for (r of entries(ref); track r[0]) {
                        <div>
                          <a [routerLink]="['/entity', r[0]]">{{ labelOf(r[0]) }}</a>:
                          @for (v of r[1]; track $index; let last = $last) {
                            <ob-value [snak]="v" [labels]="labels()" />@if (!last) {, }
                          }
                        </div>
                      }
                    </div>
                  }
                </details>
              }
            </div>
          }
        </div>
      </section>
    } @empty {
      <p class="muted">No statements.</p>
    }
  `,
  styles: `
    .group {
      display: grid; grid-template-columns: minmax(9rem, 14rem) 1fr;
      border-top: 1px solid var(--line);
    }
    .group:last-child { border-bottom: 1px solid var(--line); }
    .property { padding: 0.55rem 0.75rem 0.55rem 0; background: var(--surface-2); padding-left: 0.6rem; }
    .property a { font-weight: 500; }
    .key { display: block; color: var(--muted); font-size: 0.8rem; font-family: var(--font-mono); }
    .values { padding: 0 0.75rem; }
    .statement { padding: 0.5rem 0; }
    .statement + .statement { border-top: 1px dashed var(--line); }
    .statement.deprecated .main { text-decoration: line-through; color: var(--muted); }
    .rank { color: var(--accent); font-size: 0.75rem; margin-right: 0.3rem; }
    .statement.deprecated .rank { color: var(--muted); }
    .qualifier { margin-left: 1.25rem; font-size: 0.9rem; }
    .qualifier a:first-child, .reference a:first-child { color: var(--muted); }
    .references { margin: 0.25rem 0 0 1.25rem; font-size: 0.85rem; }
    .references summary { color: var(--muted); cursor: pointer; }
    .reference { padding: 0.25rem 0.5rem; margin-top: 0.25rem; border-left: 2px solid var(--line); }
    @media (max-width: 760px) { .group { grid-template-columns: 1fr; } .property { padding-left: 0.6rem; } }
  `,
})
export class StatementsView {
  readonly statements = input<Record<string, Statement[]>>({});
  readonly labels = input<Record<string, Term>>({});

  protected readonly groups = computed(() =>
    Object.entries(this.statements()).map(([property, statements]) => ({ property, statements })),
  );

  protected labelOf(property: string): string {
    return this.labels()[property]?.value ?? property;
  }

  protected entries<V>(map: Record<string, V> | undefined): [string, V][] {
    return map ? Object.entries(map) : [];
  }
}
