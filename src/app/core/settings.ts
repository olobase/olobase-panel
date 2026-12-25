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
  /**
   * The sign-in provider (OIDC) of the last sign-in. Not a secret: its tokens
   * stay in memory only; this lets a reload sign in again without a prompt.
   */
  provider: string;
}

/** A sign-in through an OIDC provider; never written to storage. */
export interface MemorySession {
  token: string;
  who: string;
  expires: string;
}

export type Theme = 'auto' | 'light' | 'dark';

/** Connection settings and the sign-in, kept in this browser (localStorage). */
@Injectable({ providedIn: 'root' })
export class Settings {
  private readonly stored = signal<Stored>(load());
  private readonly memory = signal<MemorySession | null>(null);
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;

  readonly server = computed(() => this.stored().server);
  readonly token = computed(() => this.memory()?.token ?? this.stored().token);
  /** Preferred language of labels and descriptions. */
  readonly lang = computed(() => this.stored().lang);
  readonly who = computed(() => this.memory()?.who ?? this.stored().who);
  readonly expires = computed(() => this.memory()?.expires ?? this.stored().expires);
  readonly canWrite = computed(() => this.token() !== '');
  /** Signed in through an OIDC provider (memory-only tokens). */
  readonly viaProvider = computed(() => this.memory() !== null);
  readonly provider = computed(() => this.stored().provider);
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
    if (next.token) this.memory.set(null); // a token typed in replaces a provider sign-in
    if (!value.token) {
      value.who = '';
      value.expires = '';
    }
    this.stored.set(value);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    this.watchExpiry();
  }

  /** Keeps an OIDC sign-in in memory; remembers only which provider it was. */
  setMemorySession(session: MemorySession, provider: string): void {
    this.memory.set(session);
    this.save({ token: '', who: '', expires: '', provider });
  }

  /** Forgets the provider, so a reload does not try to sign in again. */
  forgetProvider(): void {
    this.save({ provider: '' });
  }

  signOut(): void {
    this.memory.set(null);
    this.save({ token: '', who: '', expires: '', provider: '' });
  }

  /** Signs out when a session token expires, also while the page stays open. */
  private watchExpiry(): void {
    clearTimeout(this.expiryTimer);
    const expires = this.expires();
    if (!expires || !this.token()) return;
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
  const fallback: Stored = { server: siteConfig().server, token: '', lang: 'en', who: '', expires: '', theme: 'light', provider: '' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
