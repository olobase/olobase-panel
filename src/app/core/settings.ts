import { Injectable, computed, signal } from '@angular/core';

const STORAGE_KEY = 'olobase-panel';

interface Stored {
  server: string;
  token: string;
  lang: string;
}

/**
 * Connection settings, kept in the browser (localStorage). The token is a
 * write token of the server (`OLOBASE_TOKENS`); reading needs none.
 */
@Injectable({ providedIn: 'root' })
export class Settings {
  private readonly stored = signal<Stored>(load());

  readonly server = computed(() => this.stored().server);
  readonly token = computed(() => this.stored().token);
  /** Preferred language of labels and descriptions. */
  readonly lang = computed(() => this.stored().lang);
  readonly canWrite = computed(() => this.stored().token !== '');

  save(next: Partial<Stored>): void {
    const value = { ...this.stored(), ...next };
    value.server = value.server.trim().replace(/\/+$/, '');
    value.token = value.token.trim();
    value.lang = value.lang.trim() || 'en';
    this.stored.set(value);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  }
}

function load(): Stored {
  const fallback: Stored = { server: 'http://localhost:8080', token: '', lang: 'en' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
