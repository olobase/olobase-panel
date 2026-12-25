import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ApiError } from '../core/api';
import { Oidc } from '../core/oidc';

/** `/auth/callback`: where a sign-in provider sends the browser back. */
@Component({
  selector: 'ob-auth-callback-page',
  imports: [RouterLink],
  template: `
    @if (error()) {
      <h1>Not signed in</h1>
      <div class="notice error" role="alert">{{ error() }}</div>
      <p><a routerLink="/login">Back to sign in</a></p>
    } @else {
      <p class="muted">Signing in…</p>
    }
  `,
})
export class AuthCallbackPage {
  private readonly oidc = inject(Oidc);
  private readonly router = inject(Router);
  protected readonly error = signal('');

  constructor() {
    void this.run();
  }

  private async run(): Promise<void> {
    try {
      const fragment = location.hash;
      // The fragment holds a session token: drop it from the address bar and history at once.
      if (fragment) history.replaceState(null, '', location.pathname + location.search);
      const back = await this.oidc.finish(new URLSearchParams(location.search), fragment);
      await this.router.navigateByUrl(back.startsWith('/') && !back.startsWith('/auth/') ? back : '/', { replaceUrl: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'membership_pending') {
        this.error.set("You signed in. Your membership is waiting for an admin's approval; you can edit once it is approved.");
      } else if (e instanceof ApiError && e.code === 'member_suspended') {
        this.error.set('Your membership is suspended. Ask an admin.');
      } else {
        this.error.set(e instanceof Error ? e.message : String(e));
      }
    }
  }
}
