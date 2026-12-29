import { Component, computed, inject, input, output, signal } from '@angular/core';

import { Datatype, ListEntry } from '../core/models';
import { Properties } from '../core/properties';

const DATATYPES: Datatype[] = [
  'item', 'property', 'string', 'text', 'external_id', 'url', 'quantity', 'time', 'globe_coordinate',
];
const KEY = /^[a-z][a-z0-9_]{0,63}$/;
const ID_LIKE = /^[pes]\d+$/;

/** Turns typed text into a key suggestion: "Birth place" → "birth_place". */
function toKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'p_$1')
    .slice(0, 64);
}

/**
 * "Add a statement" row: search a property, or name a new one and choose its
 * datatype; then Add. A property that exists brings its own datatype.
 */
@Component({
  selector: 'ob-property-add',
  template: `
    <div class="row">
      <div class="picker">
        <input
          type="text"
          [placeholder]="hint()"
          aria-label="Property"
          role="combobox"
          aria-autocomplete="list"
          [attr.aria-expanded]="open()"
          [value]="text()"
          (input)="onInput($any($event.target).value)"
          (focus)="open.set(true)"
          (blur)="onBlur()"
          (keydown)="onKey($event)"
        />
        @if (open() && options().length) {
          <ul class="suggestions" role="listbox">
            @for (o of options(); track o.id; let i = $index) {
              <li role="option" [class.active]="i === active()" [attr.aria-selected]="i === active()" (mousedown)="$event.preventDefault(); choose(o)">
                @if (o.entry; as p) {
                  <span class="label">{{ p.label?.value ?? p.id }}</span>
                  <span class="type">{{ p.datatype }}</span>
                  <span class="key">{{ p.key ?? p.id }}</span>
                } @else {
                  <span class="label new">Create property “{{ o.key }}”</span>
                  <span class="type">new</span>
                }
              </li>
            }
          </ul>
        }
      </div>
      <select aria-label="Datatype" [disabled]="!!chosen()" (change)="datatype.set($any($event.target).value)">
        @for (d of datatypes; track d) {
          <option [value]="d" [selected]="d === (chosen()?.datatype ?? datatype())">{{ d.replace('_', ' ') }}</option>
        }
      </select>
      <button type="button" (click)="add()" [disabled]="!text().trim()">Add</button>
    </div>
    @if (message()) {
      <p class="hint" [class.error]="isError()">{{ message() }}</p>
    }
  `,
  styles: `
    .row { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; }
    .picker { position: relative; flex: 1 1 18rem; max-width: 28rem; }
    .picker input { width: 100%; box-sizing: border-box; }
    select { width: 10rem; }
    .suggestions {
      position: absolute; top: calc(100% + 2px); left: 0; right: 0; z-index: 20;
      margin: 0; padding: 0; list-style: none; max-height: 20rem; overflow: auto;
      background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px;
      box-shadow: 0 4px 12px var(--shadow-color);
    }
    li { display: grid; grid-template-columns: 1fr auto; gap: 0 0.75rem; padding: 0.35rem 0.6rem; cursor: pointer; font-size: 0.92rem; }
    li.active, li:hover { background: var(--accent-soft); }
    .label { font-weight: 500; }
    .label.new { font-weight: 500; color: var(--link); }
    .type { color: var(--muted); font-size: 0.82rem; }
    .key { grid-column: 1 / -1; color: var(--muted); font-family: var(--font-mono); font-size: 0.8rem; }
    .hint { font-size: 0.84rem; color: var(--muted); margin: 0.35rem 0 0; }
    .hint.error { color: var(--danger); }
  `,
})
export class PropertyAdd {
  private readonly properties = inject(Properties);

  /** The text in the empty search field. */
  readonly hint = input('Property: search, or type a new name');
  readonly added = output<{ property: string; datatype: Datatype }>();

  protected readonly datatypes = DATATYPES;
  protected readonly text = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(0);
  protected readonly datatype = signal<Datatype>('string');
  /** The existing property picked from the list. */
  protected readonly chosen = signal<ListEntry | null>(null);
  protected readonly problem = signal('');

  /** Matching properties, then "Create property …" if the text names none. */
  protected readonly options = computed(() => {
    const q = this.text().trim().toLowerCase();
    const all = this.properties.all();
    const hits = (q
      ? all.filter((p) =>
          // Label, key, ID, and the datatype ("external" finds external_id properties).
          [p.label?.value, p.key, p.id, p.datatype, p.datatype?.replace('_', ' ')].some((s) =>
            s?.toLowerCase().includes(q),
          ),
        )
      : all
    )
      .map((p) => ({ p, rank: q && (p.label?.value.toLowerCase().startsWith(q) || p.key?.startsWith(q)) ? 0 : 1 }))
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.p)
      .slice(0, 12);
    const out: { id: string; entry?: ListEntry; key?: string }[] = hits.map((p) => ({ id: p.id, entry: p }));
    const key = toKey(this.text());
    if (q && key && !all.some((p) => p.key === key || p.label?.value.toLowerCase() === q)) {
      out.push({ id: 'new:' + key, key });
    }
    return out;
  });

  protected readonly message = computed(() => {
    if (this.problem()) return this.problem();
    const c = this.chosen();
    if (c) return '';
    const key = toKey(this.text());
    return this.text().trim() && key
      ? `A new property “${key}” (${this.datatype().replace('_', ' ')}) is created when you save.`
      : '';
  });
  protected readonly isError = computed(() => !!this.problem());

  protected onInput(text: string): void {
    this.text.set(text);
    this.chosen.set(null);
    this.problem.set('');
    this.active.set(0);
    this.open.set(true);
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.options().length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      this.open.set(true);
      this.active.update((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      this.active.update((i) => (i <= 0 ? n - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = this.options()[this.active()];
      if (this.open() && o) this.choose(o);
      else this.add();
    } else if (e.key === 'Escape') {
      this.open.set(false);
    }
  }

  protected choose(o: { entry?: ListEntry; key?: string }): void {
    if (o.entry) {
      this.chosen.set(o.entry);
      this.text.set(`${o.entry.label?.value ?? o.entry.id} (${o.entry.key ?? o.entry.id})`);
    } else {
      this.chosen.set(null);
      this.text.set(o.key!);
    }
    this.open.set(false);
  }

  protected onBlur(): void {
    setTimeout(() => this.open.set(false), 120);
  }

  protected add(): void {
    const c = this.chosen();
    if (c) {
      this.added.emit({ property: c.key ?? c.id, datatype: c.datatype ?? 'string' });
    } else {
      // A typed name that matches an existing property exactly counts as that one.
      const q = this.text().trim().toLowerCase();
      const same = this.properties.all().find((p) => p.key === q || p.id === this.text().trim() || p.label?.value.toLowerCase() === q);
      if (same) {
        this.added.emit({ property: same.key ?? same.id, datatype: same.datatype ?? 'string' });
      } else {
        const key = toKey(this.text());
        if (!KEY.test(key) || ID_LIKE.test(key)) {
          this.problem.set('Use a name with letters, e.g. “birth place”: it becomes the key birth_place.');
          return;
        }
        this.added.emit({ property: key, datatype: this.datatype() });
      }
    }
    this.text.set('');
    this.chosen.set(null);
    this.problem.set('');
  }
}
