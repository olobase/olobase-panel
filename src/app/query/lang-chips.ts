import { Component, computed, inject, input, output } from '@angular/core';

import { langChain } from '../core/format';
import { Settings } from '../core/settings';
import { isLang } from './builder';

let ids = 0;

/** A short list of languages: chips to remove, and a field to add one. */
@Component({
  selector: 'ob-lang-chips',
  template: `
    <span class="muted">{{ caption() }}</span>
    @for (l of langs(); track l) {
      <span class="lang">{{ l }}<button type="button" (click)="remove(l)" [attr.aria-label]="'Remove the language ' + l">×</button></span>
    }
    <input #box type="text" size="1" [attr.list]="id" [placeholder]="langs().length ? 'add' : empty()" [class.wide]="!langs().length"
      [attr.aria-label]="'Add a language for ' + about()" title="A language tag (BCP 47), e.g. tr or de-AT"
      (keydown.enter)="$event.preventDefault(); add(box)" (change)="add(box)" />
    <datalist [id]="id">@for (l of suggested(); track l) { <option [value]="l"></option> }</datalist>
  `,
  styles: `
    :host { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; margin-top: 0.4rem; font-size: 0.84rem; }
    .lang { display: inline-flex; align-items: center; height: 1.6rem; padding: 0 0.15rem 0 0.5rem; border-radius: 999px; background: var(--accent-soft); }
    button { border: 0; background: none; height: 1.3rem; width: 1.3rem; padding: 0; color: var(--muted); font-size: 1rem; }
    button:hover { color: var(--ink); }
    input { width: 4.2rem; height: 1.6rem; padding: 0 0.4rem; font-size: 0.84rem; }
    input.wide { width: 8rem; }
  `,
})
export class LangChips {
  private readonly settings = inject(Settings);

  readonly langs = input.required<string[]>();
  readonly caption = input('Languages');
  /** What an empty list means. */
  readonly empty = input('all; add one');
  /** What the languages are for, read by screen readers. */
  readonly about = input('');
  readonly changed = output<string[]>();

  protected readonly id = `langs-${++ids}`;
  protected readonly suggested = computed(() =>
    [...new Set([...langChain(this.settings.lang()), ...navigator.languages])].filter((l) => !this.has(l)),
  );

  private has(lang: string): boolean {
    return this.langs().some((l) => l.toLowerCase() === lang.toLowerCase());
  }

  protected add(box: HTMLInputElement): void {
    const lang = box.value.trim();
    if (!isLang(lang)) return;
    box.value = '';
    if (!this.has(lang)) this.changed.emit([...this.langs(), lang]);
  }

  protected remove(lang: string): void {
    this.changed.emit(this.langs().filter((l) => l !== lang));
  }
}
