import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Oidc } from '../core/oidc';

/** `/auth/callback`: where a sign-in provider sends the browser back. */
@Component({
  selector: 'ob-auth-callback-page',
  imports: [RouterLink],
  template: `
    @if (error()) {
      <h1>Sign-in failed</h1>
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
      const back = await this.oidc.finish(new URLSearchParams(location.search));
      await this.router.navigateByUrl(back.startsWith('/') && !back.startsWith('/auth/') ? back : '/', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    }
  }
}
