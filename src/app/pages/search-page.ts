import { Component, computed, inject, input, resource } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { Settings } from '../core/settings';
import { Pager, pageSize } from '../shell/pager';

/** `/search?q=`: all results of a search. */
@Component({
  selector: 'ob-search-page',
  imports: [RouterLink, Pager],
  template: `
    <h1>Search: “{{ q() }}”</h1>
    @if (results.error(); as err) { <div class="notice error">{{ message(err) }}</div> }
    <ul class="results">
      @for (r of results.value()?.results ?? []; track r.id) {
        <li>
          <a [routerLink]="['/entity', r.id]">{{ r.label?.value ?? r.id }}</a>
          <span class="id">({{ r.id }} · {{ r.kind }})</span>
          @if (r.match.type === 'value') { <span class="muted"> — {{ r.match.property_label?.value ?? r.match.property }}: {{ r.match.text }}</span> } @else if (r.match.type !== 'label') { <span class="muted"> — {{ r.match.type }}: {{ r.match.text }}</span> }
          @if (r.description) { <div class="muted">{{ r.description.value }}</div> }
        </li>
      } @empty {
        @if (!results.isLoading()) {
          <li class="muted">
            No results.
            @if (results.value()?.suggestion; as text) {
              Did you mean <a [routerLink]="['/search']" [queryParams]="{ q: text }">{{ text }}</a>?
            }
          </li>
        }
      }
    </ul>
    <ob-pager [page]="page()" [hasNext]="results.value()?.next_offset != null" [size]="size()"
      [busy]="results.isLoading()" (first)="go({ page: null })" (previous)="go({ page: page() > 2 ? page() - 1 : null })"
      (next)="go({ page: page() + 1 })" (sizeChange)="go({ size: $event, page: null })" />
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
  private readonly router = inject(Router);
  readonly q = input('');
  /** Query parameters: page number (search pages by offset) and page size. */
  readonly pageParam = input<string>(undefined, { alias: 'page' });
  readonly sizeParam = input<string>(undefined, { alias: 'size' });
  protected readonly page = computed(() => Math.max(1, Math.floor(Number(this.pageParam())) || 1));
  protected readonly size = computed(() => pageSize(this.sizeParam()));

  protected readonly results = resource({
    params: () => ({ q: this.q(), lang: this.settings.lang(), page: this.page(), size: this.size() }),
    loader: ({ params }) =>
      this.api.search(params.q, { limit: params.size, offset: (params.page - 1) * params.size }),
  });

  protected go(params: Record<string, number | null>): void {
    this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }
}
