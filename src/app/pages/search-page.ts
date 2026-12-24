import { Component, inject, input, resource } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { Settings } from '../core/settings';

/** `/search?q=`: all results of a search. */
@Component({
  selector: 'ob-search-page',
  imports: [RouterLink],
  template: `
    <h1>Search: “{{ q() }}”</h1>
    @if (results.error(); as err) { <div class="notice error">{{ message(err) }}</div> }
    <ul class="results">
      @for (r of results.value()?.results ?? []; track r.id) {
        <li>
          <a [routerLink]="['/entity', r.id]">{{ r.label?.value ?? r.id }}</a>
          <span class="id">({{ r.id }} · {{ r.kind }})</span>
          @if (r.match.type !== 'label') { <span class="muted"> — {{ r.match.type }}: {{ r.match.text }}</span> }
          @if (r.description) { <div class="muted">{{ r.description.value }}</div> }
        </li>
      } @empty {
        @if (!results.isLoading()) { <li class="muted">No results.</li> }
      }
    </ul>
  `,
  styles: `
    .results { list-style: none; padding: 0; }
    .results li { padding: 0.45rem 0; border-bottom: 1px solid var(--line); }
    .results .id { margin-left: 0.3rem; }
  `,
})
export class SearchPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  readonly q = input('');

  protected readonly results = resource({
    params: () => ({ q: this.q(), lang: this.settings.lang() }),
    loader: ({ params }) => this.api.search(params.q, { limit: 100 }),
  });

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }
}
