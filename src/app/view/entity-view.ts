import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { langChain, pick } from '../core/format';
import { Entity, SchemaField } from '../core/models';
import { Settings } from '../core/settings';
import { StatementsView } from './statements';

/** An entity as a reading page: terms, kind details, statements. */
@Component({
  selector: 'ob-entity-view',
  imports: [NgTemplateOutlet, RouterLink, StatementsView],
  template: `
    @let e = entity();
    @if (description(); as d) {
      <p class="description">{{ d.value }} @if (d.lang !== lang()) { <span class="lang">{{ d.lang }}</span> }</p>
    }
    @if (aliases().length) {
      <p class="aliases"><span class="muted">Also known as:</span> {{ aliases().join(' · ') }}</p>
    }

    @if (e.kind === 'property') {
      <table class="facts">
        <tr><th>Datatype</th><td><code>{{ e.datatype }}</code></td></tr>
        <tr><th>Key</th><td><code>{{ e.key }}</code></td></tr>
        @if (e.formatter_url) { <tr><th>Formatter URL</th><td class="mono">{{ e.formatter_url }}</td></tr> }
        @if (e.equivalent_iri) { <tr><th>Equivalent IRI</th><td class="mono">{{ e.equivalent_iri }}</td></tr> }
      </table>
    }

    @if (e.kind === 'schema') {
      <table class="facts">
        <tr><th>Key</th><td><code>{{ e.key }}</code></td></tr>
        <tr>
          <th>Applies to</th>
          <td>
            @for (t of appliesTo(); track t) {
              <a [routerLink]="['/entity', t]">{{ label(t) }}</a>&nbsp;
            }
            @if (e.include_subtypes) { <span class="muted">and their subtypes</span> }
          </td>
        </tr>
        @if (e.languages?.length) {
          <tr><th>Labels expected in</th><td>@for (l of e.languages; track l) { <code>{{ l }}</code>&nbsp; }</td></tr>
        }
      </table>
      <h2>Fields</h2>
      <table class="plain">
        <thead><tr><th>Property</th><th>Type</th><th>Expected</th><th>Target</th></tr></thead>
        <tbody>
          @for (f of e.fields ?? []; track f.property) {
            <ng-container *ngTemplateOutlet="row; context: { $implicit: f, sub: false }" />
            @for (q of f.qualifiers ?? []; track q.property) {
              <ng-container *ngTemplateOutlet="row; context: { $implicit: q, sub: true }" />
            }
          }
        </tbody>
      </table>
      <ng-template #row let-f let-sub="sub">
        <tr [class.sub]="sub">
          <td>
            @if (sub) { <span class="muted">qualifier · </span> }
            <a [routerLink]="['/entity', f.property]">{{ label(f.property) }}</a>
          </td>
          <td><code>{{ f.type }}</code></td>
          <td>{{ expected(f) }}</td>
          <td>
            @for (t of targets(f); track t) {
              <a [routerLink]="['/entity', t]">{{ label(t) }}</a>&nbsp;
            }
          </td>
        </tr>
      </ng-template>
    }

    @if (e.kind !== 'schema') {
      <h2>Statements</h2>
      <ob-statements [statements]="e.statements ?? {}" [labels]="e.referenced_labels ?? {}" />
    }

    @if (otherLabels().length) {
      <h2>In other languages</h2>
      <table class="plain">
        <thead><tr><th>Language</th><th>Label</th><th>Description</th></tr></thead>
        <tbody>
          @for (l of otherLabels(); track l.lang) {
            <tr><td><code>{{ l.lang }}</code></td><td>{{ l.label }}</td><td>{{ l.description }}</td></tr>
          }
        </tbody>
      </table>
    }
  `,
  styles: `
    .description { font-size: 1.05rem; color: var(--ink-soft); margin: 0 0 0.5rem; }
    .lang { font-size: 0.75rem; color: var(--muted); border: 1px solid var(--line); border-radius: 3px; padding: 0 0.25rem; }
    .aliases { margin: 0 0 0.5rem; }
    .facts { border-collapse: collapse; margin: 0.75rem 0; font-size: 0.93rem; }
    .facts th { text-align: left; font-weight: 500; color: var(--muted); padding: 0.2rem 1.25rem 0.2rem 0; }
    tr.sub td:first-child { padding-left: 1.5rem; }
  `,
})
export class EntityView {
  private readonly settings = inject(Settings);
  readonly entity = input.required<Entity>();

  protected readonly lang = this.settings.lang;
  private readonly chain = computed(() => langChain(this.settings.lang()));
  protected readonly description = computed(() => pick(this.entity().descriptions, this.chain()));
  protected readonly aliases = computed(() => pick(this.entity().aliases, this.chain())?.value ?? []);
  protected readonly appliesTo = computed(() => Object.values(this.entity().applies_to ?? {}).flat());
  protected readonly otherLabels = computed(() => {
    const e = this.entity();
    const langs = new Set([...Object.keys(e.labels ?? {}), ...Object.keys(e.descriptions ?? {})]);
    return [...langs].sort().map((lang) => ({
      lang,
      label: e.labels?.[lang] ?? '',
      description: e.descriptions?.[lang] ?? '',
    }));
  });

  protected label(id: string): string {
    return this.entity().referenced_labels?.[id]?.value ?? id;
  }

  protected expected(f: SchemaField): string {
    const parts = [f.required ? 'required' : 'optional'];
    if (f.multiple === false) parts.push(f.type === 'text' ? 'one per language' : 'one value');
    if (f.reference) parts.push('with a source');
    return parts.join(', ');
  }

  protected targets(f: SchemaField): string[] {
    return Object.values(f.target ?? {}).flat();
  }
}
