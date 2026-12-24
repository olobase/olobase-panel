import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { Change } from '../core/models';
import { Settings } from '../core/settings';
import { Pager, pageSize, trailOf } from '../shell/pager';

/** `/`: recent changes, grouped by day, like a wiki. */
@Component({
  selector: 'ob-recent-changes-page',
  imports: [RouterLink, Pager],
  template: `
    <h1>Recent changes</h1>
    @if (error()) { <div class="notice error">{{ error() }}</div> }
    @for (day of days(); track day.date) {
      <h3>{{ day.date }}</h3>
      <ul class="changes">
        @for (c of day.changes; track c.seq) {
          <li>
            <span class="time">{{ time(c.created_at) }}</span>
            <span class="action" [class]="c.action">{{ c.action }}</span>
            <a [routerLink]="['/entity', c.id]">{{ c.label?.value ?? c.id }}</a>
            <span class="id">({{ c.id }})</span>
            <a class="muted" [routerLink]="['/entity', c.id, 'rev', c.rev]">rev {{ c.rev }}</a>
            <span class="muted">·</span> {{ c.author_name ?? c.author }}
            @if (c.comment) { <span class="comment">({{ c.comment }})</span> }
          </li>
        }
      </ul>
    } @empty {
      @if (!loading() && !error()) { <p class="muted">No changes yet.</p> }
    }
    <ob-pager [page]="trail().length + 1" [hasNext]="next() !== null" [size]="size()" [busy]="loading()"
      (first)="go({ trail: null })" (previous)="go({ trail: trail().slice(0, -1).join(',') || null })"
      (next)="go({ trail: [...trail(), next()].join(',') })" (sizeChange)="go({ size: $event, trail: null })" />
  `,
  styles: `
    .changes { list-style: none; padding: 0; margin: 0 0 0.5rem; }
    .changes li { padding: 0.2rem 0; font-size: 0.93rem; display: flex; flex-wrap: wrap; gap: 0 0.4rem; align-items: baseline; }
    .time { font-family: var(--font-mono); font-size: 0.85rem; color: var(--muted); }
    .action {
      display: inline-block; min-width: 3.6rem; font-size: 0.75rem; text-transform: uppercase;
      letter-spacing: 0.03em; color: var(--muted);
    }
    .action.create { color: var(--ok); }
    .action.delete { color: var(--danger); }
    .action.restore { color: var(--info); }
    .comment { color: var(--muted); font-style: italic; }
  `,
})
export class RecentChangesPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private readonly router = inject(Router);
  readonly trailParam = input<string>(undefined, { alias: 'trail' });
  readonly sizeParam = input<string>(undefined, { alias: 'size' });
  protected readonly trail = computed(() => trailOf(this.trailParam()));
  protected readonly size = computed(() => pageSize(this.sizeParam()));

  protected readonly changes = signal<Change[]>([]);
  protected readonly next = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');

  protected readonly days = computed(() => {
    const out: { date: string; changes: Change[] }[] = [];
    for (const c of this.changes()) {
      const date = new Date(c.created_at).toLocaleDateString(undefined, { dateStyle: 'long' });
      if (out.at(-1)?.date !== date) out.push({ date, changes: [] });
      out.at(-1)!.changes.push(c);
    }
    return out;
  });

  constructor() {
    effect(() => {
      this.settings.lang();
      this.settings.server();
      this.trail();
      this.size();
      untracked(() => this.load());
    });
  }

  protected time(iso: string): string {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  protected go(params: Record<string, string | number | null>): void {
    this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const before = this.trail().at(-1);
      const page = await this.api.recentChanges({
        before: before === undefined ? undefined : Number(before),
        limit: this.size(),
      });
      this.changes.set(page.changes);
      this.next.set(page.next);
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : String(e));
      this.changes.set([]);
      this.next.set(null);
    } finally {
      this.loading.set(false);
    }
  }
}
