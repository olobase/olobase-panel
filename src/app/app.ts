import { Component, DestroyRef, computed, inject, resource, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { Api } from './core/api';
import { MemberEvents } from './core/member-events';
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

  /** The page brings its own frame: no header and side menu (`data.full`). */
  protected readonly full = signal(false);

  private readonly now = signal(Date.now());
  private readonly api = inject(Api);
  /** Bumped every minute and on every navigation, to look for new sign-ups. */
  private readonly poll = signal(0);
  private readonly memberEvents = inject(MemberEvents);

  /** Members waiting for approval, for admins; null for everyone else (no bell). */
  private readonly waiting = resource({
    params: () => (this.settings.token() ? { token: this.settings.token(), poll: this.poll(), members: this.memberEvents.version() } : undefined),
    loader: async ({ params }) => {
      const me = await this.api.whoami(params.token);
      return me.admin ? (await this.api.members('pending')).members.length : null;
    },
  });
  protected readonly pending = computed(() => (this.waiting.hasValue() ? this.waiting.value() : null));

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
    const poller = setInterval(() => this.poll.update((n) => n + 1), 60_000);
    const router = inject(Router);
    const nav = router.events.subscribe((e) => {
      if (!(e instanceof NavigationEnd)) return;
      this.poll.update((n) => n + 1);
      this.full.set(router.routerState.snapshot.root.firstChild?.data['full'] === true);
    });
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      clearInterval(poller);
      nav.unsubscribe();
    });
    // Provider tokens live in memory: after a reload, sign in again quietly.
    if (!location.pathname.endsWith('/auth/callback')) void inject(Oidc).resume();
  }
}
