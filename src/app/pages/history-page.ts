import { Component, computed, inject, input, linkedSignal, resource } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { Action, Difference, actions, changes, isStatement } from '../core/changes';
import { langChain, pick } from '../core/format';
import { Entity, Revision } from '../core/models';
import { Settings } from '../core/settings';
import { EntityTabs } from './entity-tabs';

/** How many revisions get a change summary (each needs the revision's content). */
const SUMMARISED = 50;

interface Row {
  revision: Revision;
  action: Action;
  latest: boolean;
  /** `undefined` while the content is not loaded, or past {@link SUMMARISED}. */
  changes?: Difference[];
}

/** `/entity/:id/history`: every revision, newest first, grouped by day, with what changed. */
@Component({
  selector: 'ob-history-page',
  imports: [RouterLink, EntityTabs],
  template: `
    <h1>{{ title() ?? id() }} <span class="id">· history</span></h1>
    <ob-entity-tabs [id]="id()" current="history" />
    @if (history.error(); as err) {
      <div class="notice error">{{ message(err) }}</div>
    }
    @if (total() > 1) {
      <div class="compare">
        <span class="muted">Choose two revisions with the circles, then</span>
        <a class="button" [routerLink]="['/entity', id(), 'rev', pair().to]" [queryParams]="{ from: pair().from }">
          Compare revision {{ pair().from }} with {{ pair().to }}
        </a>
      </div>
    }
    @for (day of days(); track day.date) {
      <h3>{{ day.date }}</h3>
      <ol class="revisions">
        @for (row of day.rows; track row.revision.rev) {
          <li [class]="row.action">
            <div class="line">
              @if (total() > 1) {
                <span class="pick">
                  <input type="radio" name="from" [attr.aria-label]="'Compare from revision ' + row.revision.rev"
                    [checked]="fromRev() === row.revision.rev" [disabled]="row.revision.rev >= toRev()"
                    (change)="fromRev.set(row.revision.rev)" />
                  <input type="radio" name="to" [attr.aria-label]="'Compare to revision ' + row.revision.rev"
                    [checked]="toRev() === row.revision.rev" [disabled]="row.revision.rev <= fromRev()"
                    (change)="toRev.set(row.revision.rev)" />
                </span>
              }
              <span class="time">{{ time(row.revision.created_at) }}</span>
              <span class="action">{{ row.action }}</span>
              <a [routerLink]="['/entity', id(), 'rev', row.revision.rev]">rev {{ row.revision.rev }}</a>
              @if (row.latest) { <span class="latest">current</span> }
              <span class="muted">·</span>
              <span class="author">{{ row.revision.author_name ?? row.revision.author }}</span>
              @if (row.revision.comment) { <span class="comment">“{{ row.revision.comment }}”</span> }
            </div>
            @if (row.changes; as list) {
              @if (row.action === 'restore') {
                <p class="summary muted">Brought back as it was before the deletion.</p>
              } @else if (row.action === 'edit') {
                <ul class="diff">
                  @for (c of list; track $index) {
                    <li [class]="c.type">
                      <span class="sign">{{ sign(c) }}</span>{{ c.what }}@if (c.detail) {<span class="detail">{{ c.detail }}</span>}
                    </li>
                  } @empty {
                    <li class="none">no visible changes</li>
                  }
                </ul>
              } @else if (row.action === 'create') {
                <p class="summary muted">{{ created(list) }}</p>
              }
            }
          </li>
        }
      </ol>
    }
  `,
  styles: `
    .revisions { list-style: none; padding: 0; margin: 0 0 1rem 0.3rem; border-left: 2px solid var(--line); }
    .revisions > li { position: relative; padding: 0.45rem 0 0.55rem 1.1rem; }
    .revisions > li::before {
      content: ''; position: absolute; left: -7px; top: 0.85rem;
      width: 8px; height: 8px; border-radius: 50%;
      background: var(--surface); border: 2px solid var(--line-strong);
    }
    .revisions > li.create::before { border-color: var(--ok); background: var(--ok); }
    .revisions > li.delete::before { border-color: var(--danger); background: var(--danger); }
    .revisions > li.restore::before { border-color: var(--info); background: var(--info); }
    .compare { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin: 0 0 0.75rem; font-size: 0.9rem; }
    .pick { display: inline-flex; gap: 0.15rem; }
    .pick input { margin: 0; }
    .line { display: flex; flex-wrap: wrap; gap: 0 0.45rem; align-items: baseline; }
    .time { font-family: var(--font-mono); font-size: 0.85rem; color: var(--muted); }
    .action { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); min-width: 3.6rem; }
    li.create .action { color: var(--ok); }
    li.delete .action { color: var(--danger); }
    li.restore .action { color: var(--info); }
    .latest { font-size: 0.72rem; padding: 0 0.4rem; border-radius: 3px; background: var(--accent-soft); color: var(--ink); }
    .author { font-weight: 500; }
    .comment { color: var(--muted); font-style: italic; }
    .summary { margin: 0.2rem 0 0; font-size: 0.88rem; }
    .diff { list-style: none; display: flex; flex-wrap: wrap; gap: 0.3rem; padding: 0; margin: 0.35rem 0 0; }
    .diff li { font-size: 0.82rem; padding: 0.05rem 0.45rem; border-radius: 3px; border: 1px solid var(--line); background: var(--surface-2); }
    .diff .sign { font-family: var(--font-mono); font-weight: 600; margin-right: 0.3em; }
    .diff .detail { color: var(--muted); margin-left: 0.35em; }
    .diff .added { border-color: var(--add-line); background: var(--add-bg); }
    .diff .added .sign { color: var(--ok); }
    .diff .removed { border-color: var(--rem-line); background: var(--rem-bg); }
    .diff .removed .sign { color: var(--danger); }
    .diff .changed { border-color: var(--chg-line); background: var(--chg-bg); }
    .diff .changed .sign { color: var(--warn-ink); }
    .diff .none { color: var(--muted); font-style: italic; border-style: dashed; }
  `,
})
export class HistoryPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  readonly id = input.required<string>();

  protected readonly history = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.history(params),
  });

  private readonly revs = computed(() => this.history.value()?.revisions.map((r) => r.rev) ?? []);
  protected readonly total = computed(() => this.revs().length);
  /** The revisions to compare: by default the two newest. */
  protected readonly toRev = linkedSignal(() => this.revs()[0] ?? 0);
  protected readonly fromRev = linkedSignal(() => this.revs()[1] ?? 0);
  protected readonly pair = computed(() => ({ from: this.fromRev(), to: this.toRev() }));

  /** The content of the newest revisions, to work out what each one changed. */
  private readonly contents = resource({
    params: () => this.history.value(),
    loader: async ({ params }) => {
      const wanted = params.revisions.slice(0, SUMMARISED + 1);
      const loaded = await Promise.all(wanted.map((r) => this.api.revision(params.id, r.rev).catch(() => undefined)));
      const byRev = new Map<number, Entity>();
      loaded.forEach((e, i) => e && byRev.set(wanted[i].rev, e));
      return byRev;
    },
  });

  /** For the heading; a deleted entity answers 410, then the ID is shown. */
  private readonly current = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.entity(params).catch(() => undefined),
  });

  protected readonly title = computed(() => {
    const e = this.current.value();
    return e && (pick(e.labels, langChain(this.settings.lang()))?.value ?? e.key);
  });

  protected readonly days = computed(() => {
    const revisions = this.history.value()?.revisions ?? [];
    const acts = actions(revisions);
    const content = this.contents.value();
    const out: { date: string; rows: Row[] }[] = [];
    revisions.forEach((r, i) => {
      let diff: Difference[] | undefined;
      const after = content?.get(r.rev);
      if (after && i < SUMMARISED) {
        const prior = revisions[i + 1];
        const before = prior ? content?.get(prior.rev) : undefined;
        if (!prior || before) diff = changes(before, after);
      }
      const date = new Date(r.created_at).toLocaleDateString(undefined, { dateStyle: 'long' });
      if (out.at(-1)?.date !== date) out.push({ date, rows: [] });
      out.at(-1)!.rows.push({ revision: r, action: acts.get(r.rev) ?? 'edit', latest: i === 0 && !r.deleted, changes: diff });
    });
    return out;
  });

  protected time(iso: string): string {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  protected sign(c: Difference): string {
    return c.type === 'added' ? '+' : c.type === 'removed' ? '−' : '~';
  }

  /** One line for a first revision: what the entity started with. */
  protected created(list: Difference[]): string {
    const plural = (n: number, one: string, many: string) => (n ? `${n} ${n > 1 ? many : one}` : '');
    const parts = [
      plural(list.filter((c) => c.what === 'label').length, 'label', 'labels'),
      plural(list.filter((c) => c.what === 'description').length, 'description', 'descriptions'),
      plural(list.filter(isStatement).length, 'property', 'properties'),
    ].filter(Boolean);
    return parts.length ? `Created with ${parts.join(', ')}.` : 'Created.';
  }

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }
}
