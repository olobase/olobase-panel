import { Injectable, inject } from '@angular/core';

import { Api } from './api';
import { AuthProvider } from './models';
import { Platform } from './platform';
import { Settings } from './settings';

const PENDING_KEY = 'olobase-oidc-pending';

/** What has to survive the trip to the provider and back. */
interface Pending {
  provider: AuthProvider;
  state: string;
  verifier: string;
  /** Where to go afterwards. */
  back: string;
  /** `prompt=none`: a reload signing in again without showing anything. */
  silent: boolean;
}

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
}

interface TokenResponse {
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
}

/** Errors that only mean "the provider wants to ask the person something". */
const NEEDS_INTERACTION = ['login_required', 'interaction_required', 'consent_required', 'account_selection_required'];

/**
 * Sign-in through an OIDC provider: authorization code flow with PKCE, for a
 * public client (no secret). Tokens stay in memory; a reload signs in again
 * with `prompt=none`, which works while the provider's own session lasts.
 */
@Injectable({ providedIn: 'root' })
export class Oidc {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private readonly platform = inject(Platform);

  private readonly discovery = new Map<string, Promise<Discovery>>();
  private refreshToken = '';
  private provider: AuthProvider | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;

  /** The redirect URI to register at the provider. */
  callbackUri(): string {
    return this.platform.callbackUri();
  }

  /** Goes to the provider's sign-in page, by way of the server if it signs in for the panel. */
  async signIn(provider: AuthProvider, back: string, silent = false): Promise<void> {
    if (provider.flow === 'server') {
      // The server does the exchange and returns to the callback page with
      // its own session token in the fragment (#token=…&expires_at=…).
      const returnTo = new URL(this.callbackUri());
      returnTo.searchParams.set('back', back);
      const start = `${this.settings.server()}/auth/oidc/${encodeURIComponent(provider.id)}/start`;
      this.platform.open(`${start}?${new URLSearchParams({ return_to: returnTo.href })}`);
      return;
    }
    const d = await this.discover(provider.issuer);
    const verifier = random(32);
    const pending: Pending = { provider, state: random(16), verifier, back, silent };
    this.platform.transient.set(PENDING_KEY, JSON.stringify(pending));
    const url = new URL(d.authorization_endpoint);
    const q = url.searchParams;
    q.set('response_type', 'code');
    q.set('client_id', provider.client_id);
    q.set('redirect_uri', this.callbackUri());
    q.set('scope', provider.scopes);
    q.set('state', pending.state);
    q.set('code_challenge', await challenge(verifier));
    q.set('code_challenge_method', 'S256');
    if (silent) q.set('prompt', 'none');
    this.platform.open(url.href);
  }

  /**
   * Finishes a sign-in on the callback page; returns where to go next.
   * A silent attempt that the provider refuses ends quietly, signed out.
   */
  async finish(params: URLSearchParams, fragment = ''): Promise<string> {
    const fromServer = fragmentParams(fragment);
    if (fromServer.has('token') || fromServer.has('error')) return this.finishFromServer(params, fromServer);
    const raw = this.platform.transient.get(PENDING_KEY);
    this.platform.transient.remove(PENDING_KEY);
    const pending = raw ? (JSON.parse(raw) as Pending) : null;
    if (!pending || params.get('state') !== pending.state) {
      throw new Error('This sign-in was not started here, or it was already used. Try again.');
    }
    const error = params.get('error');
    if (error) {
      if (pending.silent && NEEDS_INTERACTION.includes(error)) {
        this.settings.forgetProvider();
        return pending.back;
      }
      throw new Error(params.get('error_description') || `The provider refused the sign-in (${error}).`);
    }
    const code = params.get('code');
    if (!code) throw new Error('The provider sent no authorization code.');
    const tokens = await this.token(pending.provider, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.callbackUri(),
      code_verifier: pending.verifier,
    });
    await this.establish(pending.provider, tokens);
    return pending.back;
  }

  /** A sign-in through the server: its session token is kept like the admin's. */
  private async finishFromServer(params: URLSearchParams, fragment: Map<string, string>): Promise<string> {
    const error = fragment.get('error');
    if (error) throw new Error(error);
    const token = fragment.get('token') ?? '';
    const me = await this.api.whoami(token);
    this.signOut();
    this.settings.save({ token, who: me.name, expires: fragment.get('expires_at') ?? '' });
    return params.get('back') || '/';
  }

  /**
   * After a reload: signs in again without a prompt if the last sign-in was
   * through a provider. Returns whether it left the page to do so.
   */
  async resume(): Promise<boolean> {
    const id = this.settings.provider();
    if (!id || this.settings.canWrite() || this.platform.transient.get(PENDING_KEY)) return false;
    try {
      const provider = (await this.api.authConfig()).oidc.find((p) => p.id === id && p.flow === 'browser');
      if (!provider) {
        this.settings.forgetProvider();
        return false;
      }
      await this.signIn(provider, this.platform.currentPath(), true);
      return true;
    } catch {
      return false;
    }
  }

  signOut(): void {
    clearTimeout(this.refreshTimer);
    this.refreshToken = '';
    this.provider = null;
    this.settings.signOut();
  }

  private async establish(provider: AuthProvider, tokens: TokenResponse): Promise<void> {
    const me = await this.api.whoami(tokens.access_token);
    const lifetime = (tokens.expires_in ?? 300) * 1000;
    this.provider = provider;
    this.refreshToken = tokens.refresh_token ?? this.refreshToken;
    // With a refresh token the sign-in outlives each access token: no countdown.
    const expires = this.refreshToken ? '' : new Date(Date.now() + lifetime).toISOString();
    this.settings.setMemorySession({ token: tokens.access_token, who: me.name, expires }, provider.id);
    clearTimeout(this.refreshTimer);
    if (this.refreshToken) {
      this.refreshTimer = setTimeout(() => void this.refresh(), Math.max(lifetime - 60_000, lifetime / 2));
    }
  }

  private async refresh(): Promise<void> {
    const provider = this.provider;
    // Signed out meanwhile (button, or a 401): nothing to keep alive.
    if (!provider || !this.refreshToken || !this.settings.viaProvider()) return;
    try {
      const tokens = await this.token(provider, { grant_type: 'refresh_token', refresh_token: this.refreshToken });
      await this.establish(provider, tokens);
    } catch {
      // The provider ended the session: the panel is read-only again.
      this.signOut();
    }
  }

  private async token(provider: AuthProvider, form: Record<string, string>): Promise<TokenResponse> {
    const d = await this.discover(provider.issuer);
    const res = await fetch(d.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...form, client_id: provider.client_id }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) {
      throw new Error(body.error_description || body.error || `The provider's token endpoint answered ${res.status}.`);
    }
    return body as TokenResponse;
  }

  private discover(issuer: string): Promise<Discovery> {
    let d = this.discovery.get(issuer);
    if (!d) {
      d = fetch(issuer.replace(/\/+$/, '') + '/.well-known/openid-configuration').then(async (res) => {
        if (!res.ok) throw new Error(`The provider's discovery document answered ${res.status}.`);
        return (await res.json()) as Discovery;
      });
      d.catch(() => this.discovery.delete(issuer));
      this.discovery.set(issuer, d);
    }
    return d;
  }
}

/**
 * `#a=1&b=2` → its values. Not URLSearchParams: that reads `+` as a space,
 * and a router may turn `%2B` into `+` when it rewrites the address.
 */
function fragmentParams(fragment: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of fragment.replace(/^#/, '').split('&')) {
    const i = pair.indexOf('=');
    if (i > 0) out.set(decodeURIComponent(pair.slice(0, i)), decodeURIComponent(pair.slice(i + 1)));
  }
  return out;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function random(n: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(n)));
}

async function challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}
