import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime, langChain, pick } from '../core/format';
import { Entity, EntityDiff } from '../core/models';
import { Settings } from '../core/settings';
import { DiffTable } from '../view/diff-table';
import { EntityView } from '../view/entity-view';
import { EntityTabs } from './entity-tabs';

/** `/entity/:id/rev/:rev`: the entity as it was at a revision, and what that revision changed. */
@Component({
  selector: 'ob-revision-page',
  imports: [RouterLink, EntityView, EntityTabs, DiffTable],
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
        }
      </div>
      @if (p.diff; as d) {
        <h2 class="diff-title">
          @if (d.from) {
            Changes from
            <a [routerLink]="['/entity', id(), 'rev', d.from.rev]">revision {{ d.from.rev }}</a>
            to revision {{ d.to.rev }}
          } @else {
            Content of the first revision
          }
        </h2>
        <ob-diff-table [changes]="d.changes" [labels]="d.referenced_labels" />
      }
      @if (canRevert()) {
        <section class="revert">
          @if (!preview()) {
            <button (click)="showPreview()" [disabled]="busy()">Revert to this revision…</button>
            <span class="muted">Brings this content back as a new revision. Nothing in the history is lost.</span>
          } @else {
            <h2>Revert to revision {{ rev() }}</h2>
            <p class="muted">These changes will be made to the current version (revision {{ p.current?.rev }}):</p>
            <ob-diff-table [changes]="preview()!.changes" [labels]="preview()!.referenced_labels" />
            <label>Comment <input [value]="comment()" (input)="comment.set($any($event.target).value)"
              [placeholder]="'Revert to revision ' + rev()" maxlength="500" /></label>
            <div class="actions">
              <button class="primary" (click)="revert()" [disabled]="busy() || !preview()!.changes.length">Revert</button>
              <button (click)="preview.set(undefined)" [disabled]="busy()">Cancel</button>
            </div>
          }
          @if (revertError(); as e) { <div class="notice error">{{ e }}</div> }
        </section>
      }
      <ob-entity-view [entity]="p.entity" />
    }
  `,
  styles: `
    .steps { display: flex; justify-content: space-between; gap: 1rem; margin: 0 0 0.75rem; font-size: 0.9rem; }
    .revert { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin: 1rem 0; padding: 0.75rem; border: 1px solid var(--line); border-radius: 4px; }
    .revert h2 { font-size: 1rem; margin: 0; width: 100%; }
    .revert p, .revert ob-diff-table, .revert label, .revert .notice { width: 100%; margin: 0; }
    .revert label input { width: 100%; margin-top: 0.25rem; }
    .revert .actions { display: flex; gap: 0.5rem; }
    .diff-title { font-size: 1rem; margin: 1rem 0 0; }
  `,
})
export class RevisionPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  readonly id = input.required<string>();
  readonly rev = input.required<string>();
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly preview = signal<EntityDiff | undefined>(undefined);
  protected readonly comment = signal('');
  protected readonly revertError = signal('');

  /** Signed in, the entity exists, and this is not its current revision. */
  protected readonly canRevert = computed(() => {
    const p = this.page.value();
    return this.settings.canWrite() && !!p?.current && p.current.rev !== Number(this.rev());
  });

  protected async showPreview(): Promise<void> {
    const current = this.page.value()?.current;
    if (!current) return;
    this.busy.set(true);
    this.revertError.set('');
    try {
      this.preview.set(await this.api.diff(this.id(), Number(this.rev()), current.rev, this.settings.lang()));
    } catch (e) {
      this.revertError.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async revert(): Promise<void> {
    const current = this.page.value()?.current;
    if (!current) return;
    this.busy.set(true);
    this.revertError.set('');
    try {
      await this.api.revert(this.id(), Number(this.rev()), current.rev, this.comment().trim());
      await this.router.navigate(['/entity', this.id()]);
    } catch (e) {
      this.revertError.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** `?from=3`: compare with that revision instead of the one before. */
  readonly from = input<string>();

  /**
   * The revision, the one before it (for the change summary), and the current
   * version: revisions carry no labels, so the current version's
   * `referenced_labels` name what they point to. A deleted entity has no current
   * version (410); then IDs and keys are shown. The history says whether a newer
   * revision exists.
   */
  protected readonly page = resource({
    params: () => ({
      id: this.id(),
      rev: Number(this.rev()),
      from: this.from() ? Number(this.from()) : undefined,
      lang: this.settings.lang(),
    }),
    loader: async ({ params }) => {
      const [entity, diff, current, history] = await Promise.all([
        this.api.revision(params.id, params.rev),
        this.api.diff(params.id, params.rev, params.rev === 1 ? 0 : params.from, params.lang).catch(() => undefined),
        this.api.entity(params.id, { resolve_labels: true, lang: params.lang }).catch(() => undefined),
        this.api.history(params.id).catch(() => undefined),
      ]);
      const labels = { ...diff?.referenced_labels, ...current?.referenced_labels };
      const shown = { ...entity, referenced_labels: labels } as Entity & typeof entity;
      const newer = (history?.revisions[0]?.rev ?? params.rev) > params.rev;
      return { entity: shown, diff, newer, current };
    },
  });

  protected readonly title = computed(() => {
    const e = this.page.value()?.entity;
    return e && (pick(e.labels, langChain(this.settings.lang()))?.value ?? e.key);
  });

  protected when = formatDateTime;


  protected message(err: unknown): string {
    if (!(err instanceof ApiError)) return String(err);
    const v = err.body.violations?.map((x) => `${x.path}: ${x.message}`) ?? [];
    return [err.message, ...v].join(' · ');
  }
}
