import { Injectable, computed, effect, inject, untracked } from '@angular/core';

import { Api } from './api';
import { Settings, Theme } from './settings';

const isTheme = (v: unknown): v is Theme => v === 'auto' || v === 'light' || v === 'dark';

/**
 * The theme follows the person: it is kept on the server for those who are
 * signed in, and in this browser for the time before that is known.
 */
@Injectable({ providedIn: 'root' })
export class Preferences {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  /** Counts choices made here: an answer from before one is out of date. */
  private choices = 0;
  /** One request after the other, so that the last choice is the one kept. */
  private saving: Promise<unknown> = Promise.resolve();

  constructor() {
    // Not on every token: some are renewed each hour.
    const signedIn = computed(() => (this.settings.canWrite() ? `${this.settings.server()} ${this.settings.who()}` : ''));
    effect(() => {
      if (signedIn()) untracked(() => void this.load());
    });
  }

  setTheme(theme: Theme): void {
    this.choices++;
    this.settings.setTheme(theme);
    if (!this.settings.canWrite()) return;
    // If this fails, the choice still counts in this browser.
    this.saving = this.saving.then(() => this.api.putPreference('theme', theme)).catch(() => undefined);
  }

  private async load(): Promise<void> {
    const before = this.choices;
    try {
      const { theme } = (await this.api.preferences()).preferences;
      if (before === this.choices && isTheme(theme) && theme !== this.settings.theme()) this.settings.setTheme(theme);
    } catch {
      // An older server, or none at the moment: this browser's choice stays.
    }
  }
}
