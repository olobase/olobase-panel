import { Component, inject, input, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { AuthProvider } from '../core/models';
import { Oidc } from '../core/oidc';
import { formatDateTime } from '../core/format';
import { Settings } from '../core/settings';

/** `/login`: sign in through a provider or with the admin account, or sign out. */
@Component({
  selector: 'ob-login-page',
  imports: [FormsModule, RouterLink],
  template: `
    @if (settings.canWrite()) {
      <h1>Signed in</h1>
      <p>
        You are signed in as <strong>{{ settings.who() || 'a token' }}</strong>
        @if (settings.expires()) { until {{ when(settings.expires()) }} }.
      </p>
      <p><button type="button" (click)="signOut()">Sign out</button></p>
    } @else {
      <h1>Sign in</h1>
      @let config = auth.value();
      @if (config && config.oidc.length) {
        <div class="providers">
          @for (p of config.oidc; track p.id) {
            <button type="button" class="primary" [disabled]="busy()" (click)="viaProvider(p)">Sign in with {{ p.name }}</button>
          }
        </div>
      }
      @if (config && !config.password_login) {
        @if (!config.oidc.length) {
          <div class="notice info">
            This server has no password login. Use a token from its <code>OLOBASE_TOKENS</code> in
            <a routerLink="/settings">Settings</a>.
          </div>
        }
      } @else {
        @if (config?.oidc?.length) { <h2>Admin account</h2> }
        <form class="login" (submit)="$event.preventDefault(); signIn()">
          <label for="user">User name</label>
          <input id="user" name="user" [(ngModel)]="username" autocomplete="username" required />
          <label for="password">Password</label>
          <input id="password" name="password" type="password" [(ngModel)]="password" autocomplete="current-password" required />
          <p class="actions">
            <button class="primary" type="submit" [disabled]="busy() || !password">Sign in</button>
          </p>
        </form>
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
    .providers { display: flex; flex-direction: column; gap: 0.5rem; max-width: 22rem; margin-bottom: 1.5rem; }
    h2 { font-size: 1rem; }
  `,
})
export class LoginPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly settings = inject(Settings);
  private readonly oidc = inject(Oidc);

  /** Where to go after signing in (`?back=/entity/E1/edit`). */
  readonly back = input<string>();

  protected username = 'admin';
  protected password = '';
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly auth = resource({
    params: () => this.settings.server(),
    loader: () => this.api.authConfig(),
  });
  protected when = formatDateTime;

  protected async signIn(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const s = await this.api.login(this.username.trim(), this.password);
      const me = await this.api.whoami(s.token);
      this.settings.save({ token: s.token, who: me.name, expires: s.expires_at });
      this.password = '';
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
