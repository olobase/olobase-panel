import { Component, inject } from '@angular/core';

import { Preferences } from '../core/preferences';
import { Settings, Theme } from '../core/settings';

/** Light, dark, or as the operating system; also in the header as an icon. */
@Component({
  selector: 'ob-theme-choice',
  template: `
    <h2>Appearance</h2>
    <div class="themes" role="radiogroup" aria-label="Theme">
      @for (t of themes; track t.value) {
        <button type="button" role="radio" [attr.aria-checked]="settings.theme() === t.value"
          [class.on]="settings.theme() === t.value" (click)="preferences.setTheme(t.value)">{{ t.label }}</button>
      }
    </div>
    <p class="hint muted">Light by default; Auto follows your operating system. Also the icon at the top right. {{ settings.canWrite() ? 'Saved with your account.' : 'Kept in this browser until you sign in.' }}</p>
  `,
  styles: `
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    .themes { display: inline-flex; }
    .themes button { border-radius: 0; }
    .themes button:first-child { border-radius: 4px 0 0 4px; }
    .themes button:last-child { border-radius: 0 4px 4px 0; }
    .themes button + button { margin-left: -1px; }
    .themes button.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand); }
  `,
})
export class ThemeChoice {
  protected readonly settings = inject(Settings);
  protected readonly preferences = inject(Preferences);
  protected readonly themes: { value: Theme; label: string }[] = [
    { value: 'auto', label: 'Auto' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
}
