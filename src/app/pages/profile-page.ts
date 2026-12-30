import { Component, inject, resource, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime } from '../core/format';
import { Oidc } from '../core/oidc';
import { Settings } from '../core/settings';
import { ThemeChoice } from '../shell/theme-choice';

/** The user name and id of the built-in admin account. */
const ADMIN = 'admin';
/** The server's shortest admin password. */
const MIN_PASSWORD = 12;

/** `/profile`: who is signed in; the built-in admin changes the password here. */
@Component({
  selector: 'ob-profile-page',
  imports: [FormsModule, RouterLink, ThemeChoice],
  template: `
    <h1>Profile</h1>
    @if (!settings.canWrite()) {
      <p>You are not signed in. <a routerLink="/login" [queryParams]="{ back: '/profile' }">Sign in</a></p>
      <ob-theme-choice />
    } @else {
      @if (me.error()) { <div class="notice error" role="alert">{{ errorText(me.error()) }}</div> }
      @if (me.hasValue()) {
        @let who = me.value();
        <dl>
          <dt>Name</dt><dd>{{ who.name }}</dd>
          <dt>Identity</dt><dd><code>{{ who.id }}</code></dd>
          <dt>Role</dt><dd>{{ who.admin ? 'Admin' : 'Editor' }}</dd>
          @if (settings.expires()) { <dt>Session ends</dt><dd>{{ when(settings.expires()) }}</dd> }
        </dl>
        <p><button type="button" (click)="oidc.signOut()">Sign out</button></p>
        <ob-theme-choice />

        @if (who.id === admin) {
          <h2>Change password</h2>
          <form class="password" (submit)="$event.preventDefault(); change()">
            <input type="text" name="username" [value]="admin" autocomplete="username" hidden />
            <label for="current">Current password</label>
            <input id="current" name="current" type="password" [(ngModel)]="current" autocomplete="current-password" required />
            <label for="next">New password</label>
            <input id="next" name="next" type="password" [(ngModel)]="next" autocomplete="new-password" required aria-describedby="next-hint" />
            <p class="hint muted" id="next-hint">At least {{ min }} characters.</p>
            <label for="again">New password again</label>
            <input id="again" name="again" type="password" [(ngModel)]="again" autocomplete="new-password" required />
            <p class="actions">
              <button class="primary" type="submit" [disabled]="busy() || !current || !next || !again">Change password</button>
            </p>
          </form>
          @if (error()) { <div class="notice error" role="alert">{{ error() }}</div> }
          @if (done()) {
            <div class="notice info" role="status">The password was changed. Admin sessions in other browsers have ended.</div>
          }
          <p class="hint muted">
            Forgotten it? Set a new one on the machine the server runs on: <code>./setup.sh admin-password</code>.
          </p>
        } @else if (who.id.startsWith('static:') || who.id.startsWith('token:')) {
          <p class="muted">You use a token, not a sign-in. Change it in <a routerLink="/settings">Settings</a>.</p>
        } @else {
          <p class="muted">Your name and password are managed by your sign-in provider, not by Olobase.</p>
        }
      }
    }
  `,
  styles: `
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.35rem 1.25rem; margin: 0 0 1rem; }
    dt { color: var(--muted); }
    dd { margin: 0; overflow-wrap: anywhere; }
    .password { max-width: 22rem; }
    .password input { width: 100%; box-sizing: border-box; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    .actions { margin-top: 1.1rem; }
  `,
})
export class ProfilePage {
  private readonly api = inject(Api);
  protected readonly settings = inject(Settings);
  protected readonly oidc = inject(Oidc);
  protected readonly admin = ADMIN;
  protected readonly min = MIN_PASSWORD;
  protected readonly when = formatDateTime;

  protected readonly me = resource({
    params: () => this.settings.token() || undefined,
    loader: ({ params }) => this.api.whoami(params),
  });

  protected current = '';
  protected next = '';
  protected again = '';
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly done = signal(false);

  protected async change(): Promise<void> {
    this.error.set('');
    this.done.set(false);
    // Characters as the server counts them, not UTF-16 units.
    if ([...this.next].length < MIN_PASSWORD) {
      this.error.set(`The new password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (this.next !== this.again) {
      this.error.set('The new passwords do not match.');
      return;
    }
    this.busy.set(true);
    try {
      const s = await this.api.changePassword(this.current, this.next);
      // The old session ended with the old password.
      this.settings.save({ token: s.token, expires: s.expires_at });
      this.current = this.next = this.again = '';
      this.done.set(true);
    } catch (e) {
      this.error.set(e instanceof ApiError && e.code === 'wrong_password' ? 'The current password is wrong.' : this.errorText(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
  }
}
