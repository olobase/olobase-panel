import { Component, DestroyRef, computed, inject, resource, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { version } from '../../package.json';
import { Chat } from './chat/chat';
import { ChatPanel } from './chat/chat-panel';
import { Api } from './core/api';
import { docsUrl } from './core/docs-url';
import { Feedback } from './core/feedback';
import { MemberEvents } from './core/member-events';
import { Oidc } from './core/oidc';
import { Preferences } from './core/preferences';
import { Settings, effectiveTheme } from './core/settings';
import { FeedbackForm } from './shell/feedback-form';
import { SearchBox } from './shell/search-box';
import { UserMenu } from './shell/user-menu';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, SearchBox, UserMenu, FeedbackForm, ChatPanel],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly settings = inject(Settings);
  private readonly preferences = inject(Preferences);

  /** The page brings its own frame: no header and side menu (`data.full`). */
  protected readonly full = signal(false);
  protected readonly feedback = inject(Feedback);
  protected readonly chat = inject(Chat);
  protected readonly version = version;
  /** The section “0.4.3” of the release notes; its address has no dots. */
  protected readonly releaseNotes = docsUrl('guide/release-notes#' + version.replaceAll('.', ''));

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
    this.preferences.setTheme(this.dark() ? 'light' : 'dark');
  }

  constructor() {
    const poller = setInterval(() => this.poll.update((n) => n + 1), 60_000);
    const router = inject(Router);
    const nav = router.events.subscribe((e) => {
      if (!(e instanceof NavigationEnd)) return;
      this.poll.update((n) => n + 1);
      this.full.set(router.routerState.snapshot.root.firstChild?.data['full'] === true);
    });
    inject(DestroyRef).onDestroy(() => {
      clearInterval(poller);
      nav.unsubscribe();
    });
    // Provider tokens live in memory: after a reload, sign in again quietly.
    if (!location.pathname.endsWith('/auth/callback')) void inject(Oidc).resume();
  }
}
