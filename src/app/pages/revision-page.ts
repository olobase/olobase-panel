import { Component, computed, inject, input, resource } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { Difference, changes } from '../core/changes';
import { formatDateTime, langChain, pick } from '../core/format';
import { Entity } from '../core/models';
import { Settings } from '../core/settings';
import { EntityView } from '../view/entity-view';
import { EntityTabs } from './entity-tabs';

/** `/entity/:id/rev/:rev`: the entity as it was at a revision, and what that revision changed. */
@Component({
  selector: 'ob-revision-page',
  imports: [RouterLink, EntityView, EntityTabs],
  template: `
    <h1>{{ title() ?? id() }} <span class="id">· revision {{ rev() }}</span></h1>
    <ob-entity-tabs [id]="id()" current="history" />
    @if (page.error(); as err) {
      <div class="notice error">{{ message(err) }}</div>
    } @else if (page.value(); as p) {
      <nav class="steps">
        @if (p.entity.rev > 1) {
          <a [routerLink]="['/entity', id(), 'rev', p.entity.rev - 1]">← Older revision</a>
        } @else { <span></span> }
        <a [routerLink]="['/entity', id(), 'history']">All revisions</a>
        @if (p.newer) {
          <a [routerLink]="['/entity', id(), 'rev', p.entity.rev + 1]">Newer revision →</a>
        } @else {
          <a [routerLink]="['/entity', id()]">Current version →</a>
        }
      </nav>
      <div class="notice info">
        <strong>Revision {{ p.entity.revision.rev }}</strong> by {{ p.entity.revision.author_name ?? p.entity.revision.author }},
        {{ when(p.entity.revision.created_at) }}
        @if (p.entity.revision.comment) { — <em>“{{ p.entity.revision.comment }}”</em> }
        @if (p.entity.revision.deleted) {
          <br />This revision deleted the {{ p.entity.kind }}; shown is the content it had before.
        } @else if (p.changes) {
          @if (p.entity.rev === 1) {
            <br />The first revision.
          } @else {
            <ul class="diff">
              @for (c of p.changes; track $index) {
                <li [class]="c.type"><span class="sign">{{ sign(c) }}</span>{{ c.what }}@if (c.detail) {<span class="detail">{{ c.detail }}</span>}</li>
              } @empty {
                <li class="none">no visible changes</li>
              }
            </ul>
          }
        }
      </div>
      <ob-entity-view [entity]="p.entity" />
    }
  `,
  styles: `
    .steps { display: flex; justify-content: space-between; gap: 1rem; margin: 0 0 0.75rem; font-size: 0.9rem; }
    .diff { list-style: none; display: flex; flex-wrap: wrap; gap: 0.3rem; padding: 0; margin: 0.45rem 0 0; }
    .diff li { font-size: 0.82rem; padding: 0.05rem 0.45rem; border-radius: 3px; border: 1px solid var(--line); background: var(--surface); }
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
export class RevisionPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  readonly id = input.required<string>();
  readonly rev = input.required<string>();

  /**
   * The revision, the one before it (for the change summary), and the current
   * version: revisions carry no labels, so the current version's
   * `referenced_labels` name what they point to. A deleted entity has no current
   * version (410); then IDs and keys are shown. The history says whether a newer
   * revision exists.
   */
  protected readonly page = resource({
    params: () => ({ id: this.id(), rev: Number(this.rev()), lang: this.settings.lang() }),
    loader: async ({ params }) => {
      const [entity, before, current, history] = await Promise.all([
        this.api.revision(params.id, params.rev),
        params.rev > 1 ? this.api.revision(params.id, params.rev - 1).catch(() => undefined) : undefined,
        this.api.entity(params.id, { resolve_labels: true, lang: params.lang }).catch(() => undefined),
        this.api.history(params.id).catch(() => undefined),
      ]);
      const shown = { ...entity, referenced_labels: current?.referenced_labels } as Entity & typeof entity;
      const diff: Difference[] | undefined =
        params.rev === 1 || before ? changes(before as Entity | undefined, entity) : undefined;
      const newer = (history?.revisions[0]?.rev ?? params.rev) > params.rev;
      return { entity: shown, changes: diff, newer, current };
    },
  });

  protected readonly title = computed(() => {
    const e = this.page.value()?.entity;
    return e && (pick(e.labels, langChain(this.settings.lang()))?.value ?? e.key);
  });

  protected when = formatDateTime;

  protected sign(c: Difference): string {
    return c.type === 'added' ? '+' : c.type === 'removed' ? '−' : '~';
  }

  protected message(err: unknown): string {
    return err instanceof ApiError ? err.message : String(err);
  }
}
