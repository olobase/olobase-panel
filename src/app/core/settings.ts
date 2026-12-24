import { Injectable, computed, signal } from '@angular/core';

import { siteConfig } from './site-config';

const STORAGE_KEY = 'olobase-panel';

interface Stored {
  server: string;
  /** A session token from `POST /auth/login`, or a static token (`OLOBASE_TOKENS`). */
  token: string;
  lang: string;
  /** Who the token belongs to, as the server says (`/auth/whoami`). */
  who: string;
  /** When a session token stops working (ISO 8601); empty for static tokens. */
  expires: string;
  /** `light` by default; `auto` follows the operating system. */
  theme: Theme;
}

export type Theme = 'auto' | 'light' | 'dark';

/** Connection settings and the sign-in, kept in this browser (localStorage). */
@Injectable({ providedIn: 'root' })
export class Settings {
  private readonly stored = signal<Stored>(load());
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;

  readonly server = computed(() => this.stored().server);
  readonly token = computed(() => this.stored().token);
  /** Preferred language of labels and descriptions. */
  readonly lang = computed(() => this.stored().lang);
  readonly who = computed(() => this.stored().who);
  readonly expires = computed(() => this.stored().expires);
  readonly canWrite = computed(() => this.stored().token !== '');
  readonly theme = computed(() => this.stored().theme);

  constructor() {
    this.watchExpiry();
    applyTheme(this.stored().theme);
  }

  setTheme(theme: Theme): void {
    this.save({ theme });
    applyTheme(theme);
  }

  save(next: Partial<Stored>): void {
    const value = { ...this.stored(), ...next };
    value.server = value.server.trim().replace(/\/+$/, '');
    value.token = value.token.trim();
    value.lang = value.lang.trim() || 'en';
    if (!value.token) {
      value.who = '';
      value.expires = '';
    }
    this.stored.set(value);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    this.watchExpiry();
  }

  signOut(): void {
    this.save({ token: '', who: '', expires: '' });
  }

  /** Signs out when a session token expires, also while the page stays open. */
  private watchExpiry(): void {
    clearTimeout(this.expiryTimer);
    const expires = this.stored().expires;
    if (!expires || !this.stored().token) return;
    const left = Date.parse(expires) - Date.now();
    if (left <= 0) {
      queueMicrotask(() => this.signOut());
    } else {
      // setTimeout takes at most ~24.8 days; sessions are shorter.
      this.expiryTimer = setTimeout(() => this.signOut(), Math.min(left, 2 ** 31 - 1));
    }
  }
}

/** `data-theme` on <html>; index.html sets it too, before the app starts, so there is no flash. */
function applyTheme(theme: Theme): void {
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

/** The theme in effect: `auto` resolved through the operating system. */
export function effectiveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'auto') return theme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function load(): Stored {
  const fallback: Stored = { server: siteConfig().server, token: '', lang: 'en', who: '', expires: '', theme: 'light' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
