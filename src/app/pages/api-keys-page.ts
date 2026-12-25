import { Component, inject, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime } from '../core/format';
import { ApiKey } from '../core/models';
import { Settings } from '../core/settings';

/** `/settings/api-keys`: keys for scripts and bots (built-in admin only). */
@Component({
  selector: 'ob-api-keys-page',
  imports: [FormsModule, RouterLink],
  template: `
    <p class="crumbs"><a routerLink="/settings">Settings</a> ›</p>
    <h1>API keys</h1>
    <p class="muted">
      For scripts, importers and bots. Give each its own key: the history shows the key's name as the author
      (<code>token:&lt;name&gt;</code>), and you can revoke one without touching the others.
      Send it as <code>Authorization: Bearer …</code>.
    </p>

    @if (created(); as c) {
      <div class="notice info created" role="status">
        <p><strong>New key “{{ c.name }}”.</strong> Copy it now: it is not shown again.</p>
        <p class="key"><code>{{ c.token }}</code>
          <button type="button" (click)="copy(c.token!)">{{ copied() ? 'Copied' : 'Copy' }}</button></p>
        <p><button type="button" (click)="created.set(null)">Done</button></p>
      </div>
    }

    @if (list.error(); as e) {
      <div class="notice error" role="alert">{{ text(e) }}</div>
    } @else if (list.value(); as keys) {
      @if (keys.length) {
        <table class="keys">
          <thead><tr><th>Name</th><th>Key</th><th>Created</th><th>Last used</th><th>Expires</th><th></th></tr></thead>
          <tbody>
            @for (k of keys; track k.id) {
              <tr [class.expired]="expired(k)">
                <td>{{ k.name }}</td>
                <td><code>{{ k.prefix }}…</code></td>
                <td>{{ when(k.created_at) }}</td>
                <td>{{ k.last_used_at ? when(k.last_used_at) : 'never' }}</td>
                <td>{{ k.expires_at ? (expired(k) ? 'expired ' : '') + when(k.expires_at) : 'never' }}</td>
                <td class="row-actions"><button type="button" (click)="revoke(k)">Revoke</button></td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="muted">No API keys yet.</p>
      }
    }

    <h2>New key</h2>
    <form class="new" (submit)="$event.preventDefault(); create()">
      <label for="name">Name</label>
      <input id="name" name="name" [(ngModel)]="name" placeholder="import-bot" required />
      <p class="hint muted">Letters, digits, <code>-</code>, <code>_</code>, <code>.</code>; shown in the history.</p>
      <label for="expires">Expires</label>
      <select id="expires" name="expires" [(ngModel)]="expires">
        <option value="">Never</option>
        <option value="30">In 30 days</option>
        <option value="90">In 90 days</option>
        <option value="365">In a year</option>
      </select>
      <p class="actions"><button class="primary" type="submit" [disabled]="busy() || !name.trim()">Create key</button></p>
    </form>

    @if (message(); as m) {
      <div class="notice" [class.info]="m.ok" [class.error]="!m.ok" role="alert">{{ m.text }}</div>
    }
  `,
  styles: `
    .crumbs { margin: 0; font-size: 0.85rem; }
    .keys { border-collapse: collapse; width: 100%; margin: 1rem 0; }
    .keys th, .keys td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--border); }
    .keys tr.expired td:not(.row-actions) { opacity: 0.55; }
    .row-actions { text-align: right; }
    .new { max-width: 24rem; }
    .new input, .new select { width: 100%; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    .actions { margin-top: 1.25rem; }
    .created .key { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .created code { word-break: break-all; }
  `,
})
export class ApiKeysPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);

  protected readonly list = resource({
    params: () => this.settings.token() || undefined,
    loader: async () => (await this.api.apiKeys()).tokens,
  });
  protected name = '';
  protected expires = '';
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected readonly created = signal<ApiKey | null>(null);
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  protected when = formatDateTime;

  protected expired(k: ApiKey): boolean {
    return !!k.expires_at && Date.parse(k.expires_at) <= Date.now();
  }

  protected async create(): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      const days = Number(this.expires);
      const expiresAt = days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
      this.created.set(await this.api.createApiKey(this.name.trim(), expiresAt));
      this.name = '';
      this.expires = '';
      this.list.reload();
    } catch (e) {
      this.message.set({ ok: false, text: this.text(e) });
    } finally {
      this.busy.set(false);
    }
  }

  protected async revoke(k: ApiKey): Promise<void> {
    if (!confirm(`Revoke “${k.name}”? Scripts using it can no longer write; their past edits stay.`)) return;
    try {
      await this.api.deleteApiKey(k.id);
      this.list.reload();
      this.message.set({ ok: true, text: `Revoked ${k.name}.` });
    } catch (e) {
      this.message.set({ ok: false, text: this.text(e) });
    }
  }

  protected async copy(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  protected text(e: unknown): string {
    if (e instanceof ApiError && e.code === 'admin_only') return 'Only an admin manages API keys.';
    if (e instanceof ApiError && e.status === 401) return 'Sign in with the admin account to manage API keys.';
    if (e instanceof ApiError && e.body.violations?.length) return e.body.violations.map((v) => v.message).join('; ');
    return e instanceof Error ? e.message : String(e);
  }
}
