import { Component, inject, input, resource } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime } from '../core/format';
import { EntityView } from '../view/entity-view';
import { EntityTabs } from './entity-tabs';

/** `/entity/:id/rev/:rev`: the entity as it was at a revision. */
@Component({
  selector: 'ob-revision-page',
  imports: [RouterLink, EntityView, EntityTabs],
  template: `
    <h1>{{ id() }} <span class="id">· revision {{ rev() }}</span></h1>
    <ob-entity-tabs [id]="id()" current="history" />
    @if (page.error(); as err) {
      <div class="notice error">{{ message(err) }}</div>
    } @else if (page.value(); as e) {
      <div class="notice info">
        Revision {{ e.revision.rev }} by {{ e.revision.author_name ?? e.revision.author }},
        {{ when(e.revision.created_at) }}
        @if (e.revision.comment) { — “{{ e.revision.comment }}” }
        @if (e.revision.deleted) { <strong>(this revision deleted the {{ e.kind }}; shown is the content before)</strong> }
        · <a [routerLink]="['/entity', id()]">current version</a>
      </div>
      <ob-entity-view [entity]="e" />
    }
  `,
})
export class RevisionPage {
  private readonly api = inject(Api);
  readonly id = input.required<string>();
  readonly rev = input.required<string>();

  protected readonly page = resource({
    params: () => ({ id: this.id(), rev: Number(this.rev()) }),
    loader: ({ params }) => this.api.revision(params.id, params.rev),
  });

  protected when = formatDateTime;

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }
}
