import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { EntityKind, ListEntry } from '../core/models';
import { Settings } from '../core/settings';

const TITLES: Record<EntityKind, string> = { item: 'Items', property: 'Properties', schema: 'Schemas' };

/** `/items`, `/properties`, `/schemas`: entities in ID order, page by page. */
@Component({
  selector: 'ob-list-page',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="head">
      <h1>{{ title() }}</h1>
      @if (settings.canWrite()) { <a class="button" [routerLink]="['/new', kind()]">Create {{ kind() }}</a> }
    </div>
    @if (kind() === 'item') {
      <form class="filter" (submit)="$event.preventDefault(); load(true)">
        <label for="type">Of type</label>
        <input id="type" [(ngModel)]="typeFilter" name="type" placeholder="Label or ID, e.g. human" />
        <button type="submit">Filter</button>
        @if (typeFilter) { <button type="button" (click)="typeFilter = ''; load(true)">Clear</button> }
      </form>
      @if (typeShown(); as t) {
        <p class="muted">Items of type <a [routerLink]="['/entity', t.id]">{{ t.label }}</a>@if (t.label !== t.id) {<span class="id after">({{ t.id }})</span>}</p>
      }
    }
    @if (error()) { <div class="notice error">{{ error() }}</div> }
    <table class="plain">
      <thead>
        <tr>
          <th>Label</th>
          @if (kind() !== 'item') { <th>Key</th> }
          @if (kind() === 'property') { <th>Datatype</th> }
          <th>Description</th>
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
    @if (next()) { <p><button (click)="load(false)" [disabled]="loading()">Show more</button></p> }
  `,
  styles: `
    .head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
    .filter { display: flex; align-items: center; gap: 0.5rem; margin: 0.5rem 0 1rem; }
    .filter label { margin: 0; }
  `,
})
export class ListPage {
  private readonly api = inject(Api);
  protected readonly settings = inject(Settings);
  readonly kind = input.required<EntityKind>();

  protected readonly entries = signal<ListEntry[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected typeFilter = '';
  /** The type the filter resolved to, shown above the list. */
  protected readonly typeShown = signal<{ id: string; label: string } | null>(null);

  constructor() {
    effect(() => {
      this.kind();
      this.settings.lang();
      this.typeFilter = '';
      this.load(true);
    });
  }

  protected title(): string {
    return TITLES[this.kind()];
  }

  protected async load(fresh: boolean): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const type = fresh ? await this.resolveType() : this.typeShown()?.id;
      if (type === null) return;
      const page = await this.api.list({
        kind: this.kind(),
        type,
        after: fresh ? undefined : (this.next() ?? undefined),
        limit: 50,
      });
      this.entries.update((old) => (fresh ? page.entities : [...old, ...page.entities]));
      this.next.set(page.next);
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : String(e));
      if (fresh) this.entries.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Turns the filter text into an item ID: an ID is used as it is, anything else
   * is searched for and the best match is taken. `undefined` means no filter;
   * `null` means nothing matched (the error is already set).
   */
  private async resolveType(): Promise<string | undefined | null> {
    const text = this.typeFilter.trim();
    this.typeShown.set(null);
    if (!text) return undefined;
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
