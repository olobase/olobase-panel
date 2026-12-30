import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** What a page shows, for the AI chat. */
export interface PageContent {
  /** The entity, also with changes that are not saved yet. */
  document?: Record<string, unknown>;
  /** Errors and warnings on the page. */
  notes?: string[];
}

/** Lets the open page say what is on it, so that a question can be about it. */
@Injectable({ providedIn: 'root' })
export class PageContext {
  private readonly source = signal<(() => PageContent) | null>(null);
  /** Whether the open page has content of its own to send along. */
  readonly has = this.source.asReadonly();

  read(): PageContent {
    try {
      return this.source()?.() ?? {};
    } catch {
      // A half-typed form that is not a document yet.
      return {};
    }
  }

  /** To be called in the constructor of a page; ends with the page. */
  provide(read: () => PageContent): void {
    this.source.set(read);
    inject(DestroyRef).onDestroy(() => {
      if (this.source() === read) this.source.set(null);
    });
  }
}
