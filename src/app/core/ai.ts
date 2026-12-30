import { Injectable, computed, inject, resource, signal } from '@angular/core';

import { Api, ApiError } from './api';
import { AiChoice, AiKey } from './models';
import { Settings } from './settings';

const PROVIDER_KEY = 'olobase-ai-provider';
const MODELS_KEY = 'olobase-ai-models';

/** From this browser's storage; empty if there is nothing or no access. */
export function remembered(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Asked again next time.
  }
}

/** The model picked at each provider, by provider ID. */
function rememberedModels(): Record<string, string> {
  try {
    return JSON.parse(remembered(MODELS_KEY) || '{}');
  } catch {
    return {};
  }
}

/**
 * Which language model to ask: the providers that the server's admin set up,
 * the one the user chose, the model there, and whether a key is missing.
 */
@Injectable({ providedIn: 'root' })
export class AiAccess {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private readonly chosen = signal(remembered(PROVIDER_KEY));
  private readonly picked = signal(rememberedModels());
  /** The keys are only asked for once something needs them. */
  private readonly wanted = signal(false);

  private readonly list = resource({
    params: () => this.settings.server(),
    loader: () => this.api.aiProviders(),
  });
  /** The user's own API keys; the answer never holds the keys themselves. */
  private readonly keys = resource({
    params: () => (this.wanted() && this.settings.token()) || undefined,
    loader: () => this.api.aiKeys(),
  });
  /** The default first; empty also when the server is too old to know. */
  readonly providers = computed<AiChoice[]>(() => (this.list.hasValue() ? this.list.value().providers : []));
  /** The chosen provider; else the first one that works for this user right away. */
  readonly provider = computed(
    () => this.providers().find((p) => p.id === this.chosen()) ?? this.providers().find((p) => !this.lacksKey(p)) ?? this.providers()[0],
  );
  /** The model picked there, or the provider's default one. */
  readonly model = computed(() => {
    const p = this.provider();
    return p ? (this.picked()[p.id] ?? p.model) : '';
  });
  /** The provider needs a key that the user has not stored yet. */
  readonly keyMissing = computed(() => this.lacksKey(this.provider()));
  /** There is a model to ask, and a key if it takes one. */
  readonly ready = computed(() => !!this.model() && !this.keyMissing());

  /** Providers and keys may have changed since they were last asked for. */
  refresh(): void {
    this.list.reload();
    if (this.wanted()) this.keys.reload();
    else this.wanted.set(true);
  }

  choose(id: string): void {
    this.chosen.set(id);
    remember(PROVIDER_KEY, id);
  }

  /** The models to choose from at the current provider. */
  async offered(): Promise<string[]> {
    const p = this.provider();
    return p ? (await this.api.aiProviderModels(p.id)).models : [];
  }

  /** Remembers the model for the current provider; its default one stays unnamed, so that it follows the admin's. */
  pick(model: string): void {
    const p = this.provider();
    if (!p) return;
    const { [p.id]: _, ...rest } = this.picked();
    this.picked.set(model === p.model ? rest : { ...rest, [p.id]: model });
    remember(MODELS_KEY, JSON.stringify(this.picked()));
  }

  private lacksKey(p: AiChoice | undefined): boolean {
    // Not known (yet): the server will say.
    if (!p?.needs_key || !this.keys.hasValue()) return false;
    const has = (k: AiKey) => k.has_key && k.providers.some((x) => x.id === p.id);
    return !this.keys.value().keys.some(has);
  }
}

/** What went wrong with a request to a model, for people. */
export function aiProblem(e: unknown): string {
  if (!(e instanceof ApiError)) return String(e);
  if (e.code === 'too_many_requests') {
    const minutes = Math.ceil((e.body.retry_after ?? 60) / 60);
    return `You have used up your requests for this hour. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
  }
  if (e.status === 401) return 'Your sign-in has ended. Sign in again.';
  if (e.code === 'http_error' && (e.status === 502 || e.status === 504)) return 'The answer took too long for the proxy in front of the server.';
  return e.message.charAt(0).toUpperCase() + e.message.slice(1);
}
