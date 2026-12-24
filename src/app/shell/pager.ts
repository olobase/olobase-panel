import { Component, input, output } from '@angular/core';

/** Page sizes offered under every paged list. */
export const PAGE_SIZES = [25, 50, 100];
export const DEFAULT_PAGE_SIZE = 50;

/** Reads a `size` query parameter, falling back to the default. */
export function pageSize(value: string | undefined): number {
  const n = Number(value);
  return PAGE_SIZES.includes(n) ? n : DEFAULT_PAGE_SIZE;
}

/** Cursors of the pages before the current one, from the `trail` query parameter. */
export function trailOf(value: string | undefined): string[] {
  return value ? value.split(',').filter(Boolean) : [];
}

/**
 * Previous · page number · next, plus a page-size choice. The lists page by
 * cursor (fast at any depth), so there is no "jump to page 40" and no total.
 */
@Component({
  selector: 'ob-pager',
  template: `
    @if (page() > 1 || hasNext()) {
      <nav class="pager" aria-label="Pages">
        <button (click)="first.emit()" [disabled]="page() === 1 || busy()" title="First page">«</button>
        <button (click)="previous.emit()" [disabled]="page() === 1 || busy()">← Previous</button>
        <span class="page">Page {{ page() }}</span>
        <button (click)="next.emit()" [disabled]="!hasNext() || busy()">Next →</button>
        <label class="size">
          Per page
          <select (change)="sizeChange.emit(+$any($event.target).value)">
            @for (s of sizes; track s) { <option [value]="s" [selected]="s === size()">{{ s }}</option> }
          </select>
        </label>
      </nav>
    }
  `,
  styles: `
    .pager { display: flex; align-items: center; gap: 0.5rem; margin: 1rem 0; flex-wrap: wrap; }
    .page { min-width: 5rem; text-align: center; font-variant-numeric: tabular-nums; color: var(--muted); }
    .size { display: flex; align-items: center; gap: 0.4rem; margin: 0 0 0 auto; font-size: 0.9rem; color: var(--muted); }
    .size select { width: auto; }
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly hasNext = input.required<boolean>();
  readonly size = input.required<number>();
  readonly busy = input(false);
  readonly first = output();
  readonly previous = output();
  readonly next = output();
  readonly sizeChange = output<number>();
  protected readonly sizes = PAGE_SIZES;
}
