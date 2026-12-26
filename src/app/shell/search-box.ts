import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { Api } from '../core/api';
import { SearchResult } from '../core/models';

/**
 * The search box in the header: suggestions while typing (labels, aliases,
 * IDs, keys), arrow keys to choose, Enter to open; Enter without a choice
 * opens the full results.
 */
@Component({
  selector: 'ob-search-box',
  template: `
    <div class="search" role="combobox" [attr.aria-expanded]="open()" aria-haspopup="listbox" aria-owns="ob-suggestions">
      <input
        #input
        type="search"
        placeholder="Search items, properties, schemas"
        aria-label="Search"
        aria-autocomplete="list"
        aria-controls="ob-suggestions"
        [attr.aria-activedescendant]="active() >= 0 ? 'ob-s-' + active() : null"
        [value]="query()"
        (input)="onInput(input.value)"
        (keydown)="onKey($event)"
        (focus)="open.set(results().length > 0)"
        (blur)="close()"
      />
      @if (open()) {
        <ul id="ob-suggestions" role="listbox" class="suggestions">
          @for (r of results(); track r.id; let i = $index) {
            <li
              [id]="'ob-s-' + i"
              role="option"
              [class.active]="i === active()"
              [attr.aria-selected]="i === active()"
              (mousedown)="$event.preventDefault(); go(r)"
            >
              <span class="label">{{ r.label?.value ?? r.id }}</span>
              <span class="id">{{ r.id }}</span>
              @if (r.match.type === 'alias' || r.match.type === 'key') {
                <span class="matched">{{ r.match.text }}</span>
              } @else if (r.match.type === 'value') {
                <span class="matched">{{ r.match.property_label?.value ?? r.match.property }}: {{ r.match.text }}</span>
              }
              @if (r.description) {
                <span class="desc">{{ r.description.value }}</span>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
  styleUrl: './search-box.css',
})
export class SearchBox {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  protected readonly query = signal('');
  protected readonly results = signal<SearchResult[]>([]);
  protected readonly active = signal(-1);
  protected readonly open = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private requestNo = 0;

  protected onInput(text: string): void {
    this.query.set(text);
    clearTimeout(this.timer);
    if (!text.trim()) {
      this.results.set([]);
      this.open.set(false);
      return;
    }
    this.timer = setTimeout(() => this.suggest(text), 150);
  }

  private async suggest(text: string): Promise<void> {
    const no = ++this.requestNo;
    try {
      const page = await this.api.search(text, { limit: 8 });
      if (no !== this.requestNo) return; // a newer request is on its way
      this.results.set(page.results);
      this.active.set(-1);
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
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = this.results()[this.active()];
      if (chosen) {
        this.go(chosen);
      } else if (this.query().trim()) {
        this.router.navigate(['/search'], { queryParams: { q: this.query().trim() } });
        this.reset();
      }
    } else if (e.key === 'Escape') {
      this.open.set(false);
    }
  }

  protected go(r: SearchResult): void {
    this.router.navigate(['/entity', r.id]);
    this.reset();
  }

  protected close(): void {
    setTimeout(() => this.open.set(false), 100);
  }

  private reset(): void {
    this.query.set('');
    this.results.set([]);
    this.open.set(false);
    this.input().nativeElement.blur();
  }
}
