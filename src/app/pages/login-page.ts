import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { AuthProvider } from '../core/models';
import { Oidc } from '../core/oidc';
import { formatDateTime } from '../core/format';
import { Settings } from '../core/settings';
import { logoOf } from './provider-logos';

/**
 * `/login`: sign in through a provider, or sign out. `/login/admin`: the
 * built-in admin account, with its own address so that it stays reachable
 * whatever happens to the providers.
 */
@Component({
  selector: 'ob-login-page',
  imports: [RouterLink],
  template: `
    @if (settings.canWrite()) {
      <h1>Signed in</h1>
      <p>
        You are signed in as <strong>{{ settings.who() || 'a token' }}</strong>
        @if (settings.expires()) { until {{ when(settings.expires()) }} }.
      </p>
      <p><button type="button" (click)="signOut()">Sign out</button></p>
    } @else {
      @let config = auth.value();
      @if (admin()) {
        <h1>Admin sign-in</h1>
        <p class="muted">The built-in account, for setting up and for when a sign-in provider does not work.</p>
        @if (config && !config.password_login) {
          <div class="notice info">
            This server has no admin password yet. Set one on the machine it runs on, in the folder of olobase:
            <pre>./setup.sh admin-password</pre>
          </div>
        } @else if (config) {
          <form class="login" (submit)="$event.preventDefault(); signIn(user.value, secret.value)">
            <label for="user">User name</label>
            <input #user id="user" name="user" value="admin" autocomplete="username" required />
            <label for="password">Password</label>
            <input #secret id="password" name="password" type="password" autocomplete="current-password" required />
            <p class="actions">
              <button class="primary" type="submit" [disabled]="busy()">Sign in</button>
            </p>
          </form>
        }
        <p><a routerLink="/login" [queryParams]="{ back: back() }">Other ways to sign in</a></p>
      } @else {
        <h1>Sign in</h1>
        @if (config && config.oidc.length) {
          @let chosen = provider();
          <form class="providers" (submit)="$event.preventDefault(); chosen && viaProvider(chosen)">
            <label for="provider">Sign in with</label>
            <div class="choice">
              <select #list id="provider" name="provider" [disabled]="busy()" (change)="picked.set(list.value)">
                @if (config.oidc.length > 1) { <option value="" [selected]="!chosen">Choose…</option> }
                @for (p of config.oidc; track p.id) {
                  <option [value]="p.id" [selected]="p.id === chosen?.id">{{ p.name }}</option>
                }
              </select>
              @if (logo(); as l) {
                <svg class="logo" [attr.viewBox]="'0 0 ' + l.size + ' ' + l.size" aria-hidden="true">
                  @for (path of l.paths; track path.d) { <path [attr.d]="path.d" [attr.fill]="path.fill" /> }
                </svg>
              }
            </div>
            <p class="actions">
              <button class="primary" type="submit" [disabled]="busy() || !chosen">Sign in</button>
            </p>
          </form>
        } @else if (config) {
          <p>No sign-in provider is available on this server.</p>
        }
        <p><a routerLink="/login/admin" [queryParams]="{ back: back() }">Sign in as administrator</a></p>
      }
      @if (error()) { <div class="notice error" role="alert">{{ error() }}</div> }
      @if (auth.error()) { <div class="notice error" role="alert">{{ errorText(auth.error()) }}</div> }
      <p class="muted small">
        Signing in to <code>{{ settings.server() }}</code>. Scripts and bots use tokens instead:
        see <a routerLink="/settings">Settings</a>.
      </p>
    }
  `,
  styles: `
    .login { max-width: 22rem; }
    .login input { width: 100%; box-sizing: border-box; }
    .actions { margin-top: 1.1rem; }
    .small { font-size: 0.85rem; }
    .providers { margin-bottom: 1.5rem; }
    .choice { display: flex; align-items: center; gap: 0.9rem; }
    .choice select { width: 22rem; min-width: 0; }
    .logo { width: 2.3rem; height: 2.3rem; flex: none; }
    pre { margin: 0.5rem 0 0; }
  `,
})
export class LoginPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly settings = inject(Settings);
  private readonly oidc = inject(Oidc);

  /** Where to go after signing in (`?back=/entity/E1/edit`). */
  readonly back = input<string>();
  /** From the route: the admin account's own page. */
  readonly admin = input(false);

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly auth = resource({
    params: () => this.settings.server(),
    loader: () => this.api.authConfig(),
  });
  /** ID of the provider picked in the list. */
  protected readonly picked = signal('');
  /** The picked provider; the only one there is needs no picking. */
  protected readonly provider = computed(() => {
    const all = this.auth.hasValue() ? this.auth.value().oidc : [];
    return all.length === 1 ? all[0] : all.find((p) => p.id === this.picked());
  });
  protected readonly logo = computed(() => {
    const p = this.provider();
    return p ? logoOf(p) : null;
  });
  protected when = formatDateTime;

  /**
   * The values come from the fields themselves: a password filled in by the
   * browser is not announced to the page before the first click or key.
   */
  protected async signIn(username: string, password: string): Promise<void> {
    if (!password) {
      this.error.set('Enter the password.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const s = await this.api.login(username.trim(), password);
      const me = await this.api.whoami(s.token);
      this.settings.save({ token: s.token, who: me.name, expires: s.expires_at });
      const back = this.back();
      await this.router.navigateByUrl(back && back.startsWith('/') ? back : '/');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'invalid_credentials') {
        this.error.set('Wrong user name or password.');
      } else {
        this.error.set(e instanceof ApiError ? e.message : String(e));
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async viaProvider(p: AuthProvider): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const back = this.back();
      await this.oidc.signIn(p, back && back.startsWith('/') ? back : '/');
    } catch (e) {
      this.error.set(`${p.name} cannot be reached: ${e instanceof Error ? e.message : String(e)}`);
      this.busy.set(false);
    }
  }

  protected errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
  }

  protected signOut(): void {
    this.oidc.signOut();
  }
}
