import { Component, inject, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { Health } from '../core/models';
import { Settings, Theme } from '../core/settings';

/** `/settings`: which server to use, the language, and a static token for those who use one. */
@Component({
  selector: 'ob-settings-page',
  imports: [FormsModule, RouterLink],
  template: `
    <h1>Settings</h1>
    <form class="settings" (submit)="$event.preventDefault(); save()">
      <label for="server">Server</label>
      <input id="server" name="server" [(ngModel)]="server" placeholder="http://localhost:8080" required />

      <label for="token">Token</label>
      <input id="token" name="token" type="password" [(ngModel)]="token" autocomplete="off" placeholder="Empty: read only" />
      <p class="hint muted">
        Usually you <a routerLink="/login">sign in</a> instead. Here you can enter an API key, or a token from the
        server's <code>OLOBASE_TOKENS</code>. It is kept in this browser only.
      </p>

      <label for="lang">Language</label>
      <input id="lang" name="lang" [(ngModel)]="lang" placeholder="en" />
      <p class="hint muted">Labels and descriptions in this language when there are any (BCP 47, e.g. <code>tr</code>, <code>de-AT</code>).</p>

      <p class="actions">
        <button class="primary" type="submit">Save and test</button>
      </p>
    </form>

    @if (status(); as s) {
      <div class="notice" [class.info]="s.ok" [class.error]="!s.ok">{{ s.text }}</div>
    }

    @if (me.value()?.admin) {
      <h2>Members</h2>
      <p>People who signed in with Google, ORCID, GitHub or your institution's account. Approve new ones,
        suspend, make admins. <a routerLink="/settings/members">Manage members</a></p>
      <h2>Sign-in providers</h2>
      <p>Let people sign in with an account at an OpenID Connect provider (Keycloak, Microsoft Entra ID, Google, …).
        <a routerLink="/settings/sign-in-providers">Manage sign-in providers</a></p>
      <h2>API keys</h2>
      <p>Keys for scripts, importers and bots; their edits show the key's name in the history.
        <a routerLink="/settings/api-keys">Manage API keys</a></p>
    }

    <h2>Appearance</h2>
    <div class="themes" role="radiogroup" aria-label="Theme">
      @for (t of themes; track t.value) {
        <button type="button" role="radio" [attr.aria-checked]="settings.theme() === t.value"
          [class.on]="settings.theme() === t.value" (click)="settings.setTheme(t.value)">{{ t.label }}</button>
      }
    </div>
    <p class="hint muted">Light by default; Auto follows your operating system. Also the icon at the top right. Kept in this browser.</p>
  `,
  styles: `
    .settings { max-width: 32rem; }
    .settings input { width: 100%; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    .actions { margin-top: 1.25rem; }
    .themes { display: inline-flex; }
    .themes button { border-radius: 0; }
    .themes button:first-child { border-radius: 4px 0 0 4px; }
    .themes button:last-child { border-radius: 0 4px 4px 0; }
    .themes button + button { margin-left: -1px; }
    .themes button.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand); }
  `,
})
export class SettingsPage {
  protected readonly settings = inject(Settings);
  protected readonly themes: { value: Theme; label: string }[] = [
    { value: 'auto', label: 'Auto' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
  private readonly api = inject(Api);

  protected server = this.settings.server();
  // A provider's token stays in memory and out of this field.
  protected token = this.settings.viaProvider() ? '' : this.settings.token();
  /** Whether the built-in admin is signed in (they manage sign-in providers). */
  protected readonly me = resource({
    params: () => this.settings.token() || undefined,
    loader: ({ params }) => this.api.whoami(params),
  });
  protected lang = this.settings.lang();
  protected readonly status = signal<{ ok: boolean; text: string } | null>(null);

  protected async save(): Promise<void> {
    const keepProvider = this.settings.viaProvider() && !this.token.trim();
    const tokenChanged = !keepProvider && this.token.trim() !== this.settings.token();
    this.settings.save({ server: this.server, lang: this.lang, ...(keepProvider ? {} : { token: this.token }) });
    this.status.set(null);
    try {
      if (tokenChanged && this.token.trim()) {
        // A static token does not expire; ask the server whose it is.
        try {
          const me = await this.api.whoami(this.token.trim());
          this.settings.save({ who: me.name, expires: '' });
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            this.settings.signOut();
            this.token = '';
            this.status.set({ ok: false, text: 'The server does not accept this token; it was not saved.' });
            return;
          }
          throw e;
        }
      }
      const h: Health = await this.api.health();
      const qlever = h.qlever === null ? 'not configured' : h.qlever ? 'reachable' : 'not reachable';
      const lag = h.sync_lag === null ? '' : `, sync lag ${h.sync_lag}`;
      this.status.set({
        ok: h.database,
        text: `Connected. Database ${h.database ? 'ok' : 'not reachable'}, SPARQL ${qlever}${lag}.`,
      });
    } catch (e) {
      this.status.set({ ok: false, text: e instanceof ApiError ? e.message : String(e) });
    }
  }
}
