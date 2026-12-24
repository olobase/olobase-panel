import { Component, inject, input, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime } from '../core/format';
import { Settings } from '../core/settings';

/** `/login`: sign in with the admin account, or sign out. */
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
      @if (health.value()?.login === false) {
        <div class="notice info">
          This server has no password login. Use a token from its <code>OLOBASE_TOKENS</code> in
          <a routerLink="/settings">Settings</a>.
        </div>
      } @else {
        <form class="login" (submit)="$event.preventDefault(); signIn()">
          <label for="user">User name</label>
          <input id="user" name="user" [(ngModel)]="username" autocomplete="username" required />
          <label for="password">Password</label>
          <input id="password" name="password" type="password" [(ngModel)]="password" autocomplete="current-password" required />
          <p class="actions">
            <button class="primary" type="submit" [disabled]="busy() || !password">Sign in</button>
          </p>
        </form>
        @if (error()) { <div class="notice error" role="alert">{{ error() }}</div> }
        <p class="muted small">
          Signing in to <code>{{ settings.server() }}</code>. Scripts and bots use tokens instead:
          see <a routerLink="/settings">Settings</a>.
        </p>
      }
    }
  `,
  styles: `
    .login { max-width: 22rem; }
    .login input { width: 100%; box-sizing: border-box; }
    .actions { margin-top: 1.1rem; }
    .small { font-size: 0.85rem; }
  `,
})
export class LoginPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly settings = inject(Settings);

  /** Where to go after signing in (`?back=/entity/E1/edit`). */
  readonly back = input<string>();

  protected username = 'admin';
  protected password = '';
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly health = resource({
    params: () => this.settings.server(),
    loader: () => this.api.health(),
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

  protected signOut(): void {
    this.settings.signOut();
  }
}
