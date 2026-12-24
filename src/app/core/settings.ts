import { Injectable, computed, signal } from '@angular/core';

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
}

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

  constructor() {
    this.watchExpiry();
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

function load(): Stored {
  const fallback: Stored = { server: 'http://localhost:8080', token: '', lang: 'en', who: '', expires: '' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
