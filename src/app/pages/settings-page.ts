import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Api, ApiError } from '../core/api';
import { Health } from '../core/models';
import { Settings } from '../core/settings';

/** `/settings`: which server to use, the write token, the language. */
@Component({
  selector: 'ob-settings-page',
  imports: [FormsModule],
  template: `
    <h1>Settings</h1>
    <form class="settings" (submit)="$event.preventDefault(); save()">
      <label for="server">Server</label>
      <input id="server" name="server" [(ngModel)]="server" placeholder="http://localhost:8080" required />

      <label for="token">Write token</label>
      <input id="token" name="token" type="password" [(ngModel)]="token" autocomplete="off" placeholder="Empty: read only" />
      <p class="hint muted">
        A token from the server's <code>OLOBASE_TOKENS</code>. Without one the panel only reads.
        It is kept in this browser only.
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
  `,
  styles: `
    .settings { max-width: 32rem; }
    .settings input { width: 100%; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    .actions { margin-top: 1.25rem; }
  `,
})
export class SettingsPage {
  private readonly settings = inject(Settings);
  private readonly api = inject(Api);

  protected server = this.settings.server();
  protected token = this.settings.token();
  protected lang = this.settings.lang();
  protected readonly status = signal<{ ok: boolean; text: string } | null>(null);

  protected async save(): Promise<void> {
    this.settings.save({ server: this.server, token: this.token, lang: this.lang });
    this.status.set(null);
    try {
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
