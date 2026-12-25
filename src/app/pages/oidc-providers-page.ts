import { Component, inject, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { OidcProvider, OidcProviderInput } from '../core/models';
import { Oidc } from '../core/oidc';
import { Settings } from '../core/settings';

const BLANK: OidcProviderInput = {
  name: '',
  issuer: '',
  audience: '',
  client_id: '',
  scopes: 'openid profile email',
  id_claim: 'sub',
  name_claim: 'name',
  enabled: true,
};

/** `/settings/sign-in-providers`: OpenID Connect providers (built-in admin only). */
@Component({
  selector: 'ob-oidc-providers-page',
  imports: [FormsModule, RouterLink],
  template: `
    <p class="crumbs"><a routerLink="/settings">Settings</a> ›</p>
    <h1>Sign-in providers</h1>
    <p class="muted">
      People sign in with their account at an OpenID Connect provider; Olobase keeps no user accounts.
      Register the panel at the provider as a <strong>public client</strong> (no secret) with the
      authorization code flow and PKCE, and this redirect URI:
    </p>
    <p class="redirect"><code>{{ redirectUri }}</code>
      <button type="button" (click)="copy()">{{ copied() ? 'Copied' : 'Copy' }}</button></p>

    @if (list.error(); as e) {
      <div class="notice error" role="alert">{{ text(e) }}</div>
    } @else if (list.value(); as providers) {
      @if (providers.length) {
        <table class="providers">
          <thead><tr><th>Name</th><th>Issuer</th><th>Keys</th><th></th></tr></thead>
          <tbody>
            @for (p of providers; track p.id) {
              <tr [class.off]="!p.enabled">
                <td>{{ p.name }}</td>
                <td><code>{{ p.issuer }}</code></td>
                <td>
                  @if (!p.enabled) { <span class="muted">disabled</span> }
                  @else if (p.keys?.error) { <span class="bad" [title]="p.keys!.error!">error</span> }
                  @else if (p.keys) { {{ p.keys.keys }} }
                  @else { <span class="muted">not fetched</span> }
                </td>
                <td class="row-actions">
                  <button type="button" (click)="edit(p)">Edit</button>
                  <button type="button" (click)="remove(p)">Delete</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="muted">No sign-in providers yet: only the admin account and tokens can edit.</p>
      }
    }

    @if (form(); as f) {
      <h2>{{ editing() ? 'Edit ' + f.name : 'New sign-in provider' }}</h2>
      <form class="provider" (submit)="$event.preventDefault(); save()">
        <label for="name">Name</label>
        <input id="name" name="name" [(ngModel)]="f.name" placeholder="Company account" required />
        <p class="hint muted">On the button: “Sign in with …”.</p>

        <label for="issuer">Issuer</label>
        <input id="issuer" name="issuer" [(ngModel)]="f.issuer" placeholder="https://id.example.org/realms/main" required />
        <p class="hint muted">Exactly as in the provider's tokens (<code>iss</code>); https.</p>

        <label for="client_id">Client ID</label>
        <input id="client_id" name="client_id" [(ngModel)]="f.client_id" required />

        <label for="audience">Audience</label>
        <input id="audience" name="audience" [(ngModel)]="f.audience" required />
        <p class="hint muted">What access tokens carry in <code>aud</code>; often the client ID.</p>

        <details>
          <summary>More</summary>
          <label for="scopes">Scopes</label>
          <input id="scopes" name="scopes" [(ngModel)]="f.scopes" />
          <label for="id_claim">ID claim</label>
          <input id="id_claim" name="id_claim" [(ngModel)]="f.id_claim" />
          <p class="hint muted">Identifies a person in revisions; must never change (<code>sub</code>).</p>
          <label for="name_claim">Name claim</label>
          <input id="name_claim" name="name_claim" [(ngModel)]="f.name_claim" />
        </details>

        <label class="check"><input type="checkbox" name="enabled" [(ngModel)]="f.enabled" /> Enabled</label>

        <p class="actions">
          <button class="primary" type="submit" [disabled]="busy()">Save</button>
          <button type="button" [disabled]="busy() || !f.issuer" (click)="test()">Test</button>
          <button type="button" (click)="cancel()">Cancel</button>
        </p>
      </form>
    } @else {
      <p><button type="button" class="primary" (click)="add()">Add a provider</button></p>
    }

    @if (message(); as m) {
      <div class="notice" [class.info]="m.ok" [class.error]="!m.ok" role="status">
        {{ m.text }}
        @if (m.details.length) { <ul>@for (d of m.details; track $index) { <li>{{ d }}</li> }</ul> }
      </div>
    }
  `,
  styles: `
    .crumbs { margin: 0; font-size: 0.85rem; }
    .redirect { display: flex; gap: 0.5rem; align-items: center; }
    .providers { border-collapse: collapse; width: 100%; margin: 1rem 0; }
    .providers th, .providers td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--border); }
    .providers tr.off td:not(.row-actions) { opacity: 0.6; }
    .row-actions { text-align: right; white-space: nowrap; }
    .bad { color: var(--danger, #b00020); cursor: help; }
    .provider { max-width: 32rem; }
    .provider input:not([type='checkbox']) { width: 100%; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    details { margin-top: 1rem; }
    .check { display: block; margin-top: 1rem; }
    .actions { margin-top: 1.25rem; display: flex; gap: 0.5rem; }
  `,
})
export class OidcProvidersPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  protected readonly redirectUri = inject(Oidc).callbackUri();

  protected readonly list = resource({
    params: () => this.settings.token() || undefined,
    loader: async () => (await this.api.oidcProviders()).providers,
  });
  protected readonly form = signal<OidcProviderInput | null>(null);
  protected readonly editing = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected readonly message = signal<{ ok: boolean; text: string; details: string[] } | null>(null);

  protected add(): void {
    this.editing.set(null);
    this.form.set({ ...BLANK });
    this.message.set(null);
  }

  protected edit(p: OidcProvider): void {
    const { id, created_at: _c, updated_at: _u, keys: _k, ...input } = p;
    this.editing.set(id);
    this.form.set(input);
    this.message.set(null);
  }

  protected cancel(): void {
    this.form.set(null);
    this.editing.set(null);
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      const id = this.editing();
      const saved = id ? await this.api.updateOidcProvider(id, f) : await this.api.createOidcProvider(f);
      this.cancel();
      this.list.reload();
      this.message.set({ ok: true, text: `Saved ${saved.name}.`, details: [] });
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected async test(): Promise<void> {
    const f = this.form();
    if (!f) return;
    this.busy.set(true);
    try {
      const r = await this.api.testOidcProvider(f.issuer.trim());
      this.message.set(
        r.ok
          ? { ok: true, text: `The server reached ${f.issuer.trim()}: ${r.keys} signing key(s).`, details: [] }
          : { ok: false, text: `The server cannot use this issuer: ${r.error}`, details: [] },
      );
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(p: OidcProvider): Promise<void> {
    if (!confirm(`Delete ${p.name}? People can no longer sign in with it; their past edits stay.`)) return;
    try {
      await this.api.deleteOidcProvider(p.id);
      if (this.editing() === p.id) this.cancel();
      this.list.reload();
      this.message.set({ ok: true, text: `Deleted ${p.name}.`, details: [] });
    } catch (e) {
      this.fail(e);
    }
  }

  protected async copy(): Promise<void> {
    await navigator.clipboard.writeText(this.redirectUri);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  protected text(e: unknown): string {
    if (e instanceof ApiError && e.code === 'admin_only') return 'Only the built-in admin account manages sign-in providers.';
    if (e instanceof ApiError && e.status === 401) return 'Sign in with the admin account to manage sign-in providers.';
    return e instanceof Error ? e.message : String(e);
  }

  private fail(e: unknown): void {
    const details = e instanceof ApiError ? (e.body.violations ?? []).map((v) => `${v.path}: ${v.message}`) : [];
    this.message.set({ ok: false, text: this.text(e), details });
  }
}
