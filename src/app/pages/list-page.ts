import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError, SortColumn } from '../core/api';
import { EntityKind, ListEntry } from '../core/models';
import { Settings } from '../core/settings';
import { Pager, pageSize, trailOf } from '../shell/pager';
import { columnsOf, nextSort, sortOf } from './list-sort';

const TITLES: Record<EntityKind, string> = { item: 'Items', property: 'Properties', schema: 'Schemas' };

/** `/items`, `/properties`, `/schemas`: entities in ID order or sorted by a column, page by page. */
@Component({
  selector: 'ob-list-page',
  imports: [FormsModule, RouterLink, Pager],
  template: `
    <div class="head">
      <h1>{{ title() }}</h1>
      @if (settings.canWrite()) { <a class="button" [routerLink]="['/new', kind()]">Create {{ kind() }}</a> }
    </div>
    @if (kind() === 'item') {
      <form class="filter" (submit)="$event.preventDefault(); applyFilter(typeFilter)">
        <label for="type">Of type</label>
        <input id="type" [(ngModel)]="typeFilter" name="type" placeholder="Label or ID, e.g. human" />
        <button type="submit">Filter</button>
        @if (typeFilter) { <button type="button" (click)="applyFilter('')">Clear</button> }
      </form>
      @if (typeShown(); as t) {
        <p class="muted">Items of type <a [routerLink]="['/entity', t.id]">{{ t.label }}</a>@if (t.label !== t.id) {<span class="id after">({{ t.id }})</span>}</p>
      }
    }
    @if (error()) { <div class="notice error">{{ error() }}</div> }
    <table class="plain">
      <thead>
        <tr>
          @for (c of columns(); track c.by) {
            <th [attr.aria-sort]="ariaSort(c.by)">
              <button type="button" class="sort" [class.on]="sort()?.by === c.by" (click)="sortBy(c.by)" [title]="sortHint(c.by)">
                {{ c.title }}<span class="arrow" aria-hidden="true">{{ sort()?.by === c.by ? (sort()?.order === 'desc' ? '▼' : '▲') : '↕' }}</span>
              </button>
            </th>
          }
        </tr>
      </thead>
      <tbody>
        @for (e of entries(); track e.id) {
          <tr>
            <td><a [routerLink]="['/entity', e.id]">{{ e.label?.value ?? e.id }}</a>@if (e.label) {<span class="id after">({{ e.id }})</span>}</td>
            @if (kind() !== 'item') { <td><code>{{ e.key }}</code></td> }
            @if (kind() === 'property') { <td><code>{{ e.datatype }}</code></td> }
            <td class="muted">{{ e.description?.value }}</td>
          </tr>
        } @empty {
          @if (!loading()) { <tr><td colspan="4" class="muted">Nothing here yet.</td></tr> }
        }
      </tbody>
    </table>
    <ob-pager [page]="trail().length + 1" [hasNext]="!!next()" [size]="size()" [busy]="loading()"
      (first)="go({ trail: null })" (previous)="go({ trail: trail().slice(0, -1).join(',') || null })"
      (next)="go({ trail: [...trail(), next()].join(',') })" (sizeChange)="go({ size: $event, trail: null })" />
    @if (settings.canWrite() && entries().length) {
      <details class="delete-zone" (toggle)="phrase.set(''); wipeError.set('')">
        <summary>Delete all {{ plural() }}…</summary>
        <p>
          Every {{ kind() }} is deleted at once. Each one keeps its history and can be restored
          one by one from its page, but there is no undo for all of them together.
        </p>
        <label for="phrase">Type <code class="phrase">{{ confirmText() }}</code> to confirm</label>
        <div class="confirm">
          <input id="phrase" [value]="phrase()" (input)="phrase.set($any($event.target).value)" autocomplete="off" />
          <button class="danger" (click)="wipe()" [disabled]="phrase() !== confirmText() || wiping()">
            Delete all {{ plural() }}
          </button>
        </div>
        @if (wipeError()) { <div class="notice error">{{ wipeError() }}</div> }
      </details>
    }
    @if (wiped()) { <div class="notice">{{ wiped() }}</div> }
  `,
  styles: `
    .head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
    .sort { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem; }
    .sort:hover, .sort.on { color: var(--ink); }
    .sort:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
    .arrow { font-size: 0.75em; opacity: 0.45; }
    .sort.on .arrow { opacity: 1; }
    .filter { display: flex; align-items: center; gap: 0.5rem; margin: 0.5rem 0 1rem; }
    .filter label { margin: 0; }
    .delete-zone { margin-top: 2.5rem; border-top: 1px solid var(--line); padding-top: 0.75rem; }
    .delete-zone summary { color: var(--danger); cursor: pointer; font-size: 0.92rem; }
    .phrase { background: var(--chip); border: 1px solid var(--line-strong); border-radius: 4px; padding: 0.1em 0.45em; font-weight: 600; user-select: all; }
    .confirm { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
    .confirm input { max-width: 20rem; }
  `,
})
export class ListPage {
  private readonly api = inject(Api);
  protected readonly settings = inject(Settings);
  private readonly router = inject(Router);
  readonly kind = input.required<EntityKind>();
  /** Query parameters: the type filter text, the order, page cursors, page size. */
  readonly type = input<string>();
  readonly sortParam = input<string>(undefined, { alias: 'sort' });
  readonly orderParam = input<string>(undefined, { alias: 'order' });
  readonly trailParam = input<string>(undefined, { alias: 'trail' });
  readonly sizeParam = input<string>(undefined, { alias: 'size' });
  protected readonly columns = computed(() => columnsOf(this.kind()));
  /** `null`: in ID order. */
  protected readonly sort = computed(() => sortOf(this.kind(), this.sortParam(), this.orderParam()));
  protected readonly trail = computed(() => trailOf(this.trailParam()));
  protected readonly size = computed(() => pageSize(this.sizeParam()));

  protected readonly entries = signal<ListEntry[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected typeFilter = '';
  /** The type the filter resolved to, shown above the list. */
  protected readonly typeShown = signal<{ id: string; label: string } | null>(null);

  protected readonly phrase = signal('');
  protected readonly wiping = signal(false);
  protected readonly wipeError = signal('');
  protected readonly wiped = signal('');

  protected plural(): string {
    return TITLES[this.kind()].toLowerCase();
  }

  protected confirmText(): string {
    return `delete all ${this.plural()}`;
  }

  protected async wipe(): Promise<void> {
    this.wiping.set(true);
    this.wipeError.set('');
    try {
      const r = await this.api.deleteAll(this.kind(), this.phrase());
      this.phrase.set('');
      this.wiped.set(`${r.deleted} ${r.deleted === 1 ? this.kind() : this.plural()} deleted.`);
      this.go({ trail: null });
      await this.load();
    } catch (e) {
      let text = e instanceof ApiError ? e.message : String(e);
      if (e instanceof ApiError && e.body.linked_from?.length) {
        text += ` Still linked from: ${e.body.linked_from.join(', ')}.`;
      }
      this.wipeError.set(text);
    } finally {
      this.wiping.set(false);
    }
  }

  constructor() {
    effect(() => {
      const kind = this.kind();
      if (kind !== this.shownKind) this.wiped.set('');
      this.shownKind = kind;
      this.settings.lang();
      this.sort();
      this.trail();
      this.size();
      this.typeFilter = this.type() ?? '';
      untracked(() => this.load());
    });
  }

  private shownKind?: EntityKind;

  /** Changes query parameters; the effect above loads the page. */
  protected go(params: Record<string, string | number | null>): void {
    this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }

  /** Ascending, descending, back to ID order. */
  protected sortBy(by: SortColumn): void {
    const next = nextSort(this.sort(), by);
    this.go({ sort: next?.by ?? null, order: next?.order === 'desc' ? 'desc' : null, trail: null });
  }

  protected ariaSort(by: SortColumn): string {
    const s = this.sort();
    return s?.by !== by ? 'none' : s.order === 'desc' ? 'descending' : 'ascending';
  }

  protected sortHint(by: SortColumn): string {
    const next = nextSort(this.sort(), by);
    return !next ? 'Back to ID order' : next.order === 'desc' ? 'Sort descending' : 'Sort ascending';
  }

  protected applyFilter(text: string): void {
    this.go({ type: text.trim() || null, trail: null });
  }

  protected title(): string {
    return TITLES[this.kind()];
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const type = await this.resolveType();
      if (type === null) return;
      const page = await this.api.list({
        kind: this.kind(),
        type,
        after: this.trail().at(-1),
        sort: this.sort()?.by,
        order: this.sort()?.order,
        limit: this.size(),
      });
      this.entries.set(page.entities);
      this.next.set(page.next);
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : String(e));
      this.entries.set([]);
      this.next.set(null);
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Turns the filter text into an item ID: an ID is used as it is, anything else
   * is searched for and the best match is taken. `undefined` means no filter;
   * `null` means nothing matched (the error is already set).
   */
  private resolvedFor = '';

  private async resolveType(): Promise<string | undefined | null> {
    const text = (this.type() ?? '').trim();
    if (this.kind() !== 'item' || !text) {
      this.typeShown.set(null);
      return undefined;
    }
    // Paging through one filter: no new search per page.
    if (this.resolvedFor === text && this.typeShown()) return this.typeShown()!.id;
    this.resolvedFor = text;
    this.typeShown.set(null);
    if (/^E[1-9]\d*$/.test(text)) {
      this.typeShown.set({ id: text, label: text });
      return text;
    }
    const found = (await this.api.search(text, { kind: 'item', limit: 1 })).results[0];
    if (!found) {
      this.error.set(`No item matches "${text}".`);
      this.entries.set([]);
      this.next.set(null);
      return null;
    }
    this.typeShown.set({ id: found.id, label: found.label?.value ?? found.match.text });
    return found.id;
  }
}
