import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';

/**
 * What differs between where the panel runs: the browser now, a desktop
 * build later (where sign-in returns through a loopback or custom-scheme
 * redirect instead of a page of this site). Sign-in code goes through this
 * and never touches `location` or storage itself.
 */
@Injectable({ providedIn: 'root' })
export class Platform {
  private readonly location = inject(Location);

  /** The redirect URI to register at a sign-in provider. */
  callbackUri(): string {
    return new URL('auth/callback', document.baseURI).href;
  }

  /** Leaves the panel for a sign-in page. */
  open(url: string): void {
    location.assign(url);
  }

  /** The route of the page shown now (without the panel's own path), to come back to after signing in. */
  currentPath(): string {
    return this.location.path();
  }

  /** Short-lived values that must survive the redirect to the provider and back. */
  readonly transient = {
    get: (key: string): string | null => sessionStorage.getItem(key),
    set: (key: string, value: string): void => sessionStorage.setItem(key, value),
    remove: (key: string): void => sessionStorage.removeItem(key),
  };
}
