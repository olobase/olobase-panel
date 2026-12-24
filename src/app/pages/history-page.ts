import { Component, inject, input, resource } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime } from '../core/format';
import { EntityTabs } from './entity-tabs';

/** `/entity/:id/history`: every revision, newest first. */
@Component({
  selector: 'ob-history-page',
  imports: [RouterLink, EntityTabs],
  template: `
    <h1>History <span class="id">({{ id() }})</span></h1>
    <ob-entity-tabs [id]="id()" current="history" />
    @if (history.error(); as err) {
      <div class="notice error">{{ message(err) }}</div>
    }
    <ul class="revisions">
      @for (r of history.value()?.revisions ?? []; track r.rev) {
        <li>
          <a [routerLink]="['/entity', id(), 'rev', r.rev]">{{ when(r.created_at) }}</a>
          <span class="muted">· rev {{ r.rev }} ·</span>
          {{ r.author_name ?? r.author }}
          @if (r.deleted) { <strong class="deleted">deleted</strong> }
          @if (r.comment) { <span class="comment">({{ r.comment }})</span> }
        </li>
      }
    </ul>
  `,
  styles: `
    .revisions { list-style: none; padding: 0; margin: 0; }
    .revisions li { padding: 0.3rem 0; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 0 0.4rem; }
    .comment { color: var(--muted); font-style: italic; }
    .deleted { color: var(--danger); font-weight: 500; }
  `,
})
export class HistoryPage {
  private readonly api = inject(Api);
  readonly id = input.required<string>();

  protected readonly history = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.history(params),
  });

  protected when = formatDateTime;

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }
}
