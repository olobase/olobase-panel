import { Component, inject, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Api, ApiError } from '../core/api';
import { OidcProvider, OidcProviderInput, OidcProviderList } from '../core/models';
import { Oidc } from '../core/oidc';
import { Settings } from '../core/settings';
import { PRESETS, ProviderChoice, ProviderPreset } from './provider-presets';
import { SettingsTabs } from './settings-tabs';

const BLANK: OidcProviderInput = {
  name: '',
  issuer: '',
  audience: '',
  client_id: '',
  scopes: 'openid profile email',
  id_claim: 'sub',
  name_claim: 'name',
  enabled: true,
  kind: 'oidc',
  flow: 'browser',
  signup: 'approval',
};

/** What the form holds; the secret is sent only when typed or removed. */
type Form = OidcProviderInput & { secret: string; removeSecret: boolean; hasSecret: boolean };

/** `/settings/sign-in-providers`: OpenID Connect providers (built-in admin only). */
@Component({
  selector: 'ob-oidc-providers-page',
  imports: [FormsModule, SettingsTabs],
  template: `
    <ob-settings-tabs current="providers" />
    <p class="muted">
      People sign in with their account at an OpenID Connect provider (an institution's single sign-on,
      Google, ORCID, Keycloak, …) or at GitHub. Olobase keeps no passwords; those who sign in become
      members, whom you approve under Members.
    </p>

    @if (list.error(); as e) {
      <div class="notice error" role="alert">{{ text(e) }}</div>
    } @else if (list.value(); as l) {
      @let providers = l.providers;
      @if (providers.length) {
        <table class="providers">
          <thead><tr><th>Name</th><th>Issuer</th><th>Sign-in</th><th>Keys</th><th></th></tr></thead>
          <tbody>
            @for (p of providers; track p.id) {
              <tr [class.off]="!p.enabled">
                <td>{{ p.name }}</td>
                <td><code>{{ p.issuer }}</code></td>
                <td>{{ p.flow === 'server' ? 'through the server' : 'in the browser' }}</td>
                <td>
                  @if (!p.enabled) { <span class="muted">disabled</span> }
                  @else if (p.kind === 'github') { <span class="muted">—</span> }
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

    @let l = list.hasValue() ? list.value() : noList;
    @if (form(); as f) {
      <h2>{{ editing() ? 'Edit ' + f.name : 'New sign-in provider' }}</h2>
      <form class="provider" (submit)="$event.preventDefault(); save()">
        @if (!editing()) {
          <label for="preset">Template</label>
          <select id="preset" name="preset" [ngModel]="preset()?.id ?? ''" (ngModelChange)="usePreset(f, $event)">
            <option value="">None: fill in by hand</option>
            @for (p of presets; track p.id) { <option [value]="p.id">{{ p.label }}</option> }
          </select>
          @if (preset(); as p) {
            <div class="preset-info">
              @if (p.console) { <p>Create the client at <a [href]="p.console.url" target="_blank" rel="noopener">{{ p.console.text }}</a>, with the redirect URI below; then paste its client ID and secret here.</p> }
              @if (p.note) { <p class="muted">{{ p.note }}</p> }
            </div>
            @if (p.choices; as c) {
              <label for="choice">{{ c.label }}</label>
              <select id="choice" name="choice" [ngModel]="choice()?.id" (ngModelChange)="choose(f, p, $event)">
                @for (o of c.options; track o.id) { <option [value]="o.id">{{ o.label }}</option> }
              </select>
              <p class="hint muted">{{ choice()?.hint }}</p>
            }
            @if (!choice()?.issuer && p.placeholder; as ph) {
              <label for="placeholder">{{ ph.label }}</label>
              <input id="placeholder" name="placeholder" [ngModel]="part()" (ngModelChange)="setPart(f, p, $event)" required />
              <p class="hint muted">{{ ph.hint }}</p>
            }
          }
        }

        <label for="kind">Provider</label>
        <select id="kind" name="kind" [(ngModel)]="f.kind" (ngModelChange)="kindChanged(f)">
          <option value="oidc">OpenID Connect</option>
          <option value="github">GitHub</option>
        </select>

        <label for="name">Name</label>
        <input id="name" name="name" [(ngModel)]="f.name" [placeholder]="f.kind === 'github' ? 'GitHub' : 'Company account'" required />
        <p class="hint muted">Just the provider, e.g. “GitHub”: people pick it from the list “Sign in with”.</p>

        @if (f.kind === 'oidc') {
          <label for="issuer">Issuer</label>
          <input id="issuer" name="issuer" [(ngModel)]="f.issuer" placeholder="https://accounts.google.com" required />
          <p class="hint muted">Exactly as in the provider's tokens (<code>iss</code>); https.
            E.g. <code>https://accounts.google.com</code>, <code>https://orcid.org</code>.</p>

          <fieldset class="flow">
            <legend>Sign-in</legend>
            <label class="check"><input type="radio" name="flow" value="server" [(ngModel)]="f.flow" [disabled]="!l.server_sign_in" />
              Through the server</label>
            <p class="hint muted">The server signs people in and gives the panel its own session. Works with every
              provider (Google, ORCID, …); usually needs a client secret.</p>
            <label class="check"><input type="radio" name="flow" value="browser" [(ngModel)]="f.flow" />
              In the browser</label>
            <p class="hint muted">The panel signs in itself as a public client and sends the provider's access token.
              Only for providers whose access tokens are JWTs (Keycloak, Entra ID, Auth0, …).</p>
          </fieldset>
        }

        <p class="redirect-label">Redirect URI to register at the provider</p>
        <p class="redirect"><code>{{ redirectFor(f, l) }}</code>
          <button type="button" (click)="copy(redirectFor(f, l))">{{ copied() ? 'Copied' : 'Copy' }}</button></p>
        @if (f.flow === 'browser') {
          <p class="hint muted">Also allow the panel's address as a web origin (CORS) at the provider.</p>
        }

        <label for="client_id">Client ID</label>
        <input id="client_id" name="client_id" autocomplete="off" [(ngModel)]="f.client_id" required />

        @if (f.flow === 'server') {
          <label for="secret">Client secret</label>
          <input id="secret" name="secret" type="password" autocomplete="new-password" [(ngModel)]="f.secret" [disabled]="!l.secrets || f.removeSecret"
            [placeholder]="f.hasSecret ? 'Stored; leave empty to keep it' : (f.kind === 'github' ? 'Required' : 'Empty: public client')" />
          @if (!l.secrets) {
            <p class="hint muted">The server cannot store client secrets: set <code>OLOBASE_SECRET_KEY</code> in its configuration.</p>
          } @else if (f.hasSecret) {
            <label class="check small"><input type="checkbox" name="removeSecret" [(ngModel)]="f.removeSecret" /> Remove the stored secret</label>
          } @else {
            <p class="hint muted">Stored encrypted; never shown again.</p>
          }
        } @else {
          <label for="audience">Audience</label>
          <input id="audience" name="audience" [(ngModel)]="f.audience" required />
          <p class="hint muted">What access tokens carry in <code>aud</code>; often the client ID.</p>
        }

        <details>
          <summary>More</summary>
          <label for="scopes">Scopes</label>
          <input id="scopes" name="scopes" [(ngModel)]="f.scopes" />
          <label for="id_claim">ID claim</label>
          <input id="id_claim" name="id_claim" [(ngModel)]="f.id_claim" />
          <p class="hint muted">Identifies a person in revisions; must never change (<code>sub</code>; GitHub: <code>id</code>).</p>
          <label for="name_claim">Name claim</label>
          <input id="name_claim" name="name_claim" [(ngModel)]="f.name_claim" />
        </details>

        <label for="signup">New members</label>
        <select id="signup" name="signup" [(ngModel)]="f.signup">
          <option value="approval">Wait for an admin's approval</option>
          <option value="open">Can edit right away</option>
        </select>
        <p class="hint muted">When someone signs in with this provider for the first time. “Right away” suits
          your institution's own sign-in; with Google, GitHub or ORCID anyone in the world has an account.</p>

        <label class="check"><input type="checkbox" name="enabled" [(ngModel)]="f.enabled" /> Enabled</label>

        <p class="actions">
          <button class="primary" type="submit" [disabled]="busy()">Save</button>
          @if (f.kind === 'oidc') {
            <button type="button" [disabled]="busy() || !f.issuer" (click)="test()">Test</button>
          }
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
    .preset-info { background: var(--info-bg); border: 1px solid var(--info-line); border-radius: 6px; padding: 0.5rem 0.75rem; font-size: 0.9rem; }
    .preset-info p { margin: 0.2rem 0; }
    .redirect { display: flex; gap: 0.5rem; align-items: center; margin-top: 0.25rem; }
    .redirect-label { margin: 1rem 0 0; font-weight: 600; }
    .provider select { width: 100%; }
    .flow { border: 1px solid var(--line); border-radius: 4px; margin-top: 1rem; padding: 0.5rem 0.75rem; }
    .flow .check { margin-top: 0.5rem; }
    .small { font-size: 0.85rem; }
    .providers { border-collapse: collapse; width: 100%; margin: 1rem 0; }
    .providers th, .providers td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--line); }
    .providers tr.off td:not(.row-actions) { opacity: 0.6; }
    .row-actions { text-align: right; white-space: nowrap; }
    .bad { color: var(--danger, #b00020); cursor: help; }
    .provider { max-width: 32rem; }
    .provider input:not([type='checkbox']):not([type='radio']) { width: 100%; }
    .check { display: flex; align-items: center; gap: 0.45rem; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    details { margin-top: 1rem; }
    .check { margin-top: 1rem; }
    .actions { margin-top: 1.25rem; display: flex; gap: 0.5rem; }
  `,
})
export class OidcProvidersPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private readonly panelCallback = inject(Oidc).callbackUri();

  protected readonly list = resource<OidcProviderList, string | undefined>({
    params: () => this.settings.token() || undefined,
    loader: () => this.api.oidcProviders(),
  });
  protected readonly form = signal<Form | null>(null);
  protected readonly noList: OidcProviderList = { providers: [], callback_url: '', server_sign_in: false, secrets: false };
  protected readonly editing = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected readonly message = signal<{ ok: boolean; text: string; details: string[] } | null>(null);
  protected readonly presets = PRESETS;
  protected readonly preset = signal<ProviderPreset | null>(null);
  /** The part of the issuer a template asks for (tenant, realm URL). */
  protected readonly part = signal('');
  /** Whose accounts, for a template that asks. */
  protected readonly choice = signal<ProviderChoice | null>(null);

  protected usePreset(f: Form, id: string): void {
    const p = PRESETS.find((x) => x.id === id) ?? null;
    this.preset.set(p);
    this.part.set('');
    const base = p ? { ...BLANK, ...p.values } : BLANK;
    const flow = this.list.value()?.server_sign_in || base.kind === 'github' ? base.flow : 'browser';
    Object.assign(f, base, { flow, client_id: f.client_id, secret: f.secret });
    if (p?.placeholder) f.issuer = p.placeholder.issuer('');
    this.choice.set(null);
    if (p?.choices) this.choose(f, p, p.choices.options[0].id);
    else this.form.set({ ...f });
  }

  protected choose(f: Form, p: ProviderPreset, id: string): void {
    const c = p.choices!.options.find((o) => o.id === id)!;
    this.choice.set(c);
    this.part.set('');
    f.issuer = c.issuer ?? p.placeholder!.issuer('');
    f.signup = c.signup;
    this.form.set({ ...f });
  }

  protected setPart(f: Form, p: ProviderPreset, value: string): void {
    this.part.set(value);
    f.issuer = p.placeholder!.issuer(value.trim());
    this.form.set({ ...f });
  }

  protected add(): void {
    this.editing.set(null);
    const flow = this.list.value()?.server_sign_in ? 'server' : 'browser';
    this.form.set({ ...BLANK, flow, secret: '', removeSecret: false, hasSecret: false });
    this.preset.set(null);
    this.choice.set(null);
    this.part.set('');
    this.message.set(null);
  }

  protected edit(p: OidcProvider): void {
    const { id, keys: _k, has_secret, ...input } = p;
    this.editing.set(id);
    this.form.set({ ...input, secret: '', removeSecret: false, hasSecret: has_secret });
    this.message.set(null);
  }

  /** GitHub has its own defaults and always signs in through the server. */
  protected kindChanged(f: Form): void {
    const github = f.kind === 'github';
    f.flow = github ? 'server' : f.flow;
    f.scopes = github ? 'read:user' : 'openid profile email';
    f.id_claim = github ? 'id' : 'sub';
    if (github) f.issuer = 'https://github.com';
    else if (f.issuer === 'https://github.com') f.issuer = '';
  }

  /** Where the provider sends people back: the server, or the panel. */
  protected redirectFor(f: Form, l: OidcProviderList): string {
    return f.flow === 'server' ? l.callback_url : this.panelCallback;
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
      const { secret, removeSecret, hasSecret: _h, ...input } = f;
      const body: OidcProviderInput = { ...input };
      if (f.flow === 'server') {
        if (secret.trim()) body.client_secret = secret.trim();
        else if (removeSecret) body.client_secret = '';
        if (!body.audience) body.audience = body.client_id;
      }
      const saved = id ? await this.api.updateOidcProvider(id, body) : await this.api.createOidcProvider(body);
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

  protected async copy(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  protected text(e: unknown): string {
    if (e instanceof ApiError && e.code === 'admin_only') return 'Only an admin manages sign-in providers.';
    if (e instanceof ApiError && e.status === 401) return 'Sign in with the admin account to manage sign-in providers.';
    return e instanceof Error ? e.message : String(e);
  }

  private fail(e: unknown): void {
    const details = e instanceof ApiError ? (e.body.violations ?? []).map((v) => `${v.path}: ${v.message}`) : [];
    this.message.set({ ok: false, text: this.text(e), details });
  }
}
