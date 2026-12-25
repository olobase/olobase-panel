import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { Oidc } from './core/oidc';
import { Settings, effectiveTheme } from './core/settings';
import { SearchBox } from './shell/search-box';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, SearchBox],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly settings = inject(Settings);

  private readonly now = signal(Date.now());

  protected readonly dark = computed(() => effectiveTheme(this.settings.theme()) === 'dark');

  protected toggleTheme(): void {
    this.settings.setTheme(this.dark() ? 'light' : 'dark');
  }

  /** Milliseconds left in an admin session; null for tokens that do not expire. */
  private readonly left = computed(() => {
    const expires = this.settings.expires();
    if (!expires || !this.settings.canWrite()) return null;
    return Math.max(0, Date.parse(expires) - this.now());
  });

  /** "1:42:05" or "4:59". */
  protected readonly countdown = computed(() => {
    const ms = this.left();
    if (ms === null) return '';
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  });

  /** When the session ends, as local time: "14:30". */
  protected readonly endsAt = computed(() => {
    const expires = this.settings.expires();
    return expires ? new Date(expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  });

  /** The last five minutes. */
  protected readonly ending = computed(() => (this.left() ?? Infinity) < 5 * 60_000);

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    // Provider tokens live in memory: after a reload, sign in again quietly.
    if (!location.pathname.endsWith('/auth/callback')) void inject(Oidc).resume();
  }
}
