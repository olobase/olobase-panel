import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { langChain, pick } from '../core/format';
import { Entity } from '../core/models';
import { PageContext } from '../core/page-context';
import { Properties } from '../core/properties';
import { Settings } from '../core/settings';
import { EntityView } from '../view/entity-view';
import { SchemaReportView } from '../view/schema-report';
import { EntityTabs } from './entity-tabs';

const ID = /^[EPS][1-9]\d*$/;

/**
 * `/entity/:id`: the reading page. `:id` may also be a property key
 * (`/entity/instance_of`), which redirects to the property.
 */
@Component({
  selector: 'ob-entity-page',
  imports: [RouterLink, EntityView, EntityTabs, SchemaReportView],
  template: `
    @if (page.isLoading() && !page.hasValue()) {
      <p class="muted">Loading…</p>
    } @else if (gone(); as g) {
      <h1>{{ id() }}</h1>
      <ob-entity-tabs [id]="id()" current="read" />
      <div class="notice warn">
        This {{ kindOf(id()) }} was deleted in revision {{ g.rev }}
        @if (g.deleted_by) { by {{ g.deleted_by }} }.
        Its <a [routerLink]="['/entity', id(), 'history']">history</a> can still be read.
      </div>
      @if (settings.canWrite()) {
        <button (click)="restore(g.rev)" [disabled]="busy()">Restore</button>
      }
      @if (error()) { <div class="notice error">{{ error() }}</div> }
    } @else if (page.error(); as err) {
      <h1>{{ id() }}</h1>
      <div class="notice error">{{ message(err) }}</div>
    } @else if (page.value(); as e) {
      <h1>{{ title(e) }} <span class="id">({{ e.id }})</span></h1>
      <ob-entity-tabs [id]="e.id" current="read" />
      @if (e.warnings?.length) {
        <div class="notice warn">
          <strong>Schema suggestions</strong>
          <ul class="warnings">
            @for (w of e.warnings; track $index) { <li [title]="w.path">{{ properties.named(w.message) }}</li> }
          </ul>
        </div>
      }
      <ob-entity-view [entity]="e" />
      @if (e.kind === 'schema') { @defer { <ob-schema-report [id]="e.id" [rev]="e.rev" /> } }
      <p class="meta muted">
        Revision {{ e.rev }} · Download as
        @for (f of formats; track f.ext; let last = $last) {<a [href]="rdfUrl(e.id, f.ext)" target="_blank">{{ f.name }}</a>@if (!last) {<span class="sep">·</span>}}
      </p>
    }
  `,
  styles: `
    .warnings { margin: 0.3rem 0 0; padding-left: 1.2rem; }
    .meta { margin-top: 2rem; font-size: 0.85rem; }
    .meta a { margin-left: 0.3em; }
    .sep { margin-left: 0.3em; }
  `,
})
export class EntityPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly settings = inject(Settings);
  protected readonly properties = inject(Properties);

  readonly id = input.required<string>();
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly page = resource({
    params: () => ({ id: this.id(), lang: this.settings.lang() }),
    loader: async ({ params }) => {
      if (!ID.test(params.id)) {
        // A key: find the property or schema it names.
        const found = await this.api.search(params.id, { limit: 1 });
        const hit = found.results.find((r) => r.match.type === 'key' && r.match.text === params.id);
        if (hit) {
          this.router.navigate(['/entity', hit.id], { replaceUrl: true });
        }
        throw new ApiError(404, { code: 'not_found', message: `Nothing has the ID or key “${params.id}”.` });
      }
      // All terms (for "In other languages"), plus referenced labels in the
      // reader's language (`lang` would also reduce the terms to one).
      const [entity, labelled] = await Promise.all([
        this.api.entity(params.id, { check: true }),
        this.api.entity(params.id, { resolve_labels: true, lang: params.lang }),
      ]);
      // Their names, for the warnings.
      if (entity.warnings?.length) await this.properties.ensure().catch(() => undefined);
      return { ...entity, referenced_labels: labelled.referenced_labels };
    },
  });

  constructor() {
    inject(PageContext).provide(() => {
      if (!this.page.hasValue()) return {};
      const { warnings, referenced_labels: _, ...document } = this.page.value();
      return { document, notes: warnings?.map((w) => this.properties.named(w.message)) };
    });
  }

  protected readonly gone = computed(() => {
    const err = this.page.error();
    if (err instanceof ApiError && err.status === 410) {
      return { rev: Number(err.body["rev"]), deleted_by: err.body["deleted_by"] as string | undefined };
    }
    return null;
  });

  protected title(e: Entity): string {
    return pick(e.labels, langChain(this.settings.lang()))?.value ?? e.key ?? e.id;
  }

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }

  protected kindOf(id: string): string {
    return id.startsWith('P') ? 'property' : id.startsWith('S') ? 'schema' : 'item';
  }

  /** The server's formats; an empty extension is the JSON document. */
  protected readonly formats = [
    { name: 'JSON', ext: '' },
    { name: 'Turtle', ext: 'ttl' },
    { name: 'N-Triples', ext: 'nt' },
    { name: 'RDF/XML', ext: 'rdf' },
    { name: 'JSON-LD', ext: 'jsonld' },
  ];

  protected rdfUrl(id: string, ext: string): string {
    return `${this.settings.server()}/entities/${id}${ext ? '.' + ext : ''}`;
  }

  protected async restore(rev: number): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.restore(this.id(), rev);
      this.page.reload();
    } catch (e) {
      let text = this.message(e);
      if (e instanceof ApiError && e.body.violations) {
        text += ': ' + e.body.violations.map((v) => v.message).join('; ');
      }
      this.error.set(text);
    } finally {
      this.busy.set(false);
    }
  }
}
