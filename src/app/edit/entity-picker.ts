import { Component, booleanAttribute, computed, effect, inject, input, model, signal } from '@angular/core';

import { Api } from '../core/api';
import { EntityKind, SearchResult } from '../core/models';

/**
 * Chooses an entity by searching: type a label, alias, key or ID, pick a
 * suggestion. The value is the chosen ID; typing an ID and leaving the field
 * also takes it as it is.
 */
@Component({
  selector: 'ob-entity-picker',
  template: `
    <div class="picker">
      <input
        type="text"
        [placeholder]="placeholder()"
        [value]="text()"
        [attr.aria-label]="placeholder()"
        role="combobox"
        aria-autocomplete="list"
        [attr.aria-expanded]="open()"
        (input)="onInput($any($event.target).value)"
        (keydown)="onKey($event)"
        (blur)="onBlur()"
      />
      @if (open()) {
        <ul class="suggestions" role="listbox">
          @for (r of results(); track r.id; let i = $index) {
            <li role="option" [class.active]="i === active()" [attr.aria-selected]="i === active()" (mousedown)="$event.preventDefault(); choose(r)">
              <span class="label">{{ r.label?.value ?? r.id }}</span>
              <span class="id">{{ r.id }}</span>
              @if (r.description) { <span class="desc">{{ r.description.value }}</span> }
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .picker { position: relative; }
    input { width: 100%; box-sizing: border-box; }
    .suggestions {
      position: absolute; top: calc(100% + 2px); left: 0; right: 0; z-index: 20;
      margin: 0; padding: 0; list-style: none; max-height: 18rem; overflow: auto;
      background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px;
      box-shadow: 0 4px 12px var(--shadow-color);
    }
    li { display: grid; grid-template-columns: 1fr auto; gap: 0 0.5rem; padding: 0.35rem 0.6rem; cursor: pointer; font-size: 0.92rem; }
    li.active, li:hover { background: var(--accent-soft); }
    .label { font-weight: 500; }
    .id { color: var(--muted); font-size: 0.85em; }
    .desc { grid-column: 1 / -1; color: var(--muted); font-size: 0.85em; }
  `,
})
export class EntityPicker {
  private readonly api = inject(Api);

  /** The chosen ID, or `''`. */
  readonly value = model('');
  readonly kind = input<EntityKind>('item');
  /** A label for the current value, if the caller knows it. */
  readonly label = input<string | undefined>(undefined);
  /** Overrides the default "Search items" / "Search properties". */
  readonly hint = input<string | undefined>(undefined);
  /** Only items of these types (a schema field's `target`). */
  readonly types = input<string[]>([]);
  /** Items of subtypes of `types` too. */
  readonly subtypes = input(false);
  /** For adding to a list: empty again after each choice. */
  readonly adds = input(false, { transform: booleanAttribute });

  protected readonly placeholder = computed(() => this.hint() ?? (this.kind() === 'property' ? 'Search properties' : 'Search items'));
  protected readonly text = signal('');
  protected readonly results = signal<SearchResult[]>([]);
  protected readonly active = signal(-1);
  protected readonly open = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private requestNo = 0;
  /** The label of the last suggestion chosen here. */
  private readonly chosen = signal<{ id: string; label: string } | null>(null);
  private idPattern = computed(() => (this.kind() === 'property' ? /^P[1-9]\d*$/ : /^E[1-9]\d*$/));

  constructor() {
    // Show the current value: its label when known, else the ID.
    effect(() => {
      const v = this.value();
      const c = this.chosen();
      const l = this.label() ?? (c?.id === v ? c.label : undefined);
      this.text.set(v ? (l ? `${l} (${v})` : v) : '');
    });
  }

  protected onInput(text: string): void {
    this.text.set(text);
    clearTimeout(this.timer);
    if (!text.trim()) {
      this.value.set('');
      this.results.set([]);
      this.open.set(false);
      return;
    }
    this.timer = setTimeout(() => this.suggest(text.trim()), 150);
  }

  private async suggest(text: string): Promise<void> {
    const no = ++this.requestNo;
    try {
      const types = this.types();
      const page = await this.api.search(text, { kind: this.kind(), limit: 8, type: types.length ? types.join(',') : undefined, subtypes: (types.length && this.subtypes()) || undefined });
      if (no !== this.requestNo) return;
      this.results.set(page.results);
      this.active.set(page.results.length ? 0 : -1);
      this.open.set(page.results.length > 0);
    } catch {
      this.results.set([]);
      this.open.set(false);
    }
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.results().length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      this.open.set(true);
      this.active.update((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      this.active.update((i) => (i <= 0 ? n - 1 : i - 1));
    } else if (e.key === 'Enter' && this.open()) {
      e.preventDefault();
      const r = this.results()[this.active()];
      if (r) this.choose(r);
    } else if (e.key === 'Escape') {
      this.open.set(false);
    }
  }

  protected choose(r: SearchResult): void {
    this.chosen.set({ id: r.id, label: r.label?.value ?? r.id });
    this.take(r.id);
    this.open.set(false);
  }

  private take(id: string): void {
    this.value.set(id);
    if (!this.adds()) return;
    this.value.set('');
    this.text.set('');
    this.results.set([]);
  }

  /** Leaving the field: an ID typed as it is counts as chosen; anything else unchosen is undone. */
  protected onBlur(): void {
    setTimeout(() => {
      this.open.set(false);
      const t = this.text().trim();
      if (this.idPattern().test(t)) {
        this.take(t);
      } else if (t && !t.endsWith(`(${this.value()})`)) {
        this.text.set(this.value());
      }
    }, 120);
  }
}
