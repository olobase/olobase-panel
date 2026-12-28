import { Injectable, computed, inject, resource, signal } from '@angular/core';

import { Api, ApiError } from '../core/api';
import { AiChoice, AiKey, SparqlHelp, SparqlHelpRequest } from '../core/models';
import { Settings } from '../core/settings';
import { QueryTab, QueryWorkspace } from './workspace';

/** What the AI was asked in a tab, and what it said. */
export interface Help {
  busy: boolean;
  task: SparqlHelpRequest['task'];
  question: string;
  /** It was about the query in the tab. */
  change: boolean;
  error: string;
  answer: SparqlHelp | null;
  /** `shown`: waits for the user's decision; `none`: no query to decide on. */
  query: 'none' | 'shown' | 'applied' | 'discarded';
}

const AGREED_KEY = 'olobase-ai-agreed';
const PROVIDER_KEY = 'olobase-ai-provider';
const MODELS_KEY = 'olobase-ai-models';

function remembered(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function remember(key: string, value: string): void {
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
 * Help from a language model of a provider that the server's admin chose,
 * with the user's own API key where one is needed. One request
 * per tab at a time; the answer stays with its tab while others are used.
 */
@Injectable({ providedIn: 'root' })
export class AiHelp {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private readonly work = inject(QueryWorkspace);
  private readonly aborts = new Map<string, AbortController>();
  private readonly helps = signal<Record<string, Help>>({});
  private readonly agreedWith = signal(remembered(AGREED_KEY));
  private readonly chosen = signal(remembered(PROVIDER_KEY));
  private readonly picked = signal(rememberedModels());

  private readonly list = resource({
    params: () => this.settings.server(),
    loader: () => this.api.aiProviders(),
  });
  /** The user's own API keys; the answer never holds the keys themselves. */
  private readonly keys = resource({
    params: () => this.settings.token() || undefined,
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
  /** The user has read, for this server, what is sent to the model. */
  readonly agreed = computed(() => this.agreedWith() === this.settings.server());
  readonly current = computed<Help | undefined>(() => this.helps()[this.work.activeId()]);

  refresh(): void {
    this.list.reload();
    this.keys.reload();
  }

  private lacksKey(p: AiChoice | undefined): boolean {
    // Not known (yet): the server will say.
    if (!p?.needs_key || !this.keys.hasValue()) return false;
    const has = (k: AiKey) => k.has_key && k.providers.some((x) => x.id === p.id);
    return !this.keys.value().keys.some(has);
  }

  agree(): void {
    this.agreedWith.set(this.settings.server());
    remember(AGREED_KEY, this.settings.server());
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

  of(tabId: string): Help | undefined {
    return this.helps()[tabId];
  }

  /**
   * Writes a query for `question`: from the tab's own text (`change`), or a
   * new one, in a new tab if this one is in use.
   */
  write(tab: QueryTab, question: string, change: boolean): Promise<void> {
    let target = tab;
    if (!change && tab.text.trim()) target = this.work.add({ title: titleFrom(question) });
    else if (!tab.text.trim() && /^Query \d+$/.test(tab.title)) this.work.patch(tab.id, { title: titleFrom(question) });
    return this.ask(target.id, { task: 'write', question, query: change ? tab.text : undefined });
  }

  fix(tab: QueryTab, error: string, question = ''): Promise<void> {
    return this.ask(tab.id, { task: 'fix', query: tab.text, error: error || undefined, question: question || undefined });
  }

  explain(tab: QueryTab): Promise<void> {
    return this.ask(tab.id, { task: 'explain', query: tab.text });
  }

  stop(tabId: string): void {
    this.aborts.get(tabId)?.abort();
  }

  /**
   * Puts the answer's query in its tab, with the question it answers. The
   * editor's undo brings the old text back.
   */
  apply(tabId: string): void {
    const help = this.of(tabId);
    const text = help?.answer?.query;
    if (!text) return;
    const before = this.work.tabs().find((t) => t.id === tabId)?.question;
    // A change adds to what was asked before; a correction asks nothing new.
    const question = help.task !== 'write' ? before : help.change && before ? `${before}\n${help.question}` : help.question;
    this.work.patch(tabId, { text, question });
    this.patch(tabId, { query: 'applied' });
  }

  discard(tabId: string): void {
    this.patch(tabId, { query: 'discarded' });
  }

  clear(tabId: string): void {
    this.stop(tabId);
    this.helps.update(({ [tabId]: _, ...rest }) => rest);
  }

  private async ask(tabId: string, request: SparqlHelpRequest): Promise<void> {
    if (this.of(tabId)?.busy) return;
    const abort = new AbortController();
    this.aborts.set(tabId, abort);
    const start: Help = { busy: true, task: request.task, question: request.question ?? '', change: !!request.query, error: '', answer: null, query: 'none' };
    this.helps.update((all) => ({ ...all, [tabId]: start }));
    try {
      const body = { ...request, lang: this.settings.lang(), provider: this.provider()?.id, model: this.model() || undefined };
      const answer = await this.api.aiSparql(body, abort.signal);
      this.patch(tabId, { busy: false, answer, query: answer.query ? 'shown' : 'none' });
      // Nothing of the user's is replaced: no need to ask.
      const tab = this.work.tabs().find((t) => t.id === tabId);
      if (answer.query && tab && !tab.text.trim()) this.apply(tabId);
    } catch (e) {
      this.patch(tabId, { busy: false, error: abort.signal.aborted ? 'Stopped.' : problem(e) });
    } finally {
      if (this.aborts.get(tabId) === abort) this.aborts.delete(tabId);
    }
  }

  private patch(tabId: string, change: Partial<Help>): void {
    this.helps.update((all) => (all[tabId] ? { ...all, [tabId]: { ...all[tabId], ...change } } : all));
  }
}

export function titleFrom(question: string): string {
  const line = question.trim().replace(/\s+/g, ' ');
  return line.length <= 40 ? line : line.slice(0, 39).trimEnd() + '…';
}

function problem(e: unknown): string {
  if (!(e instanceof ApiError)) return String(e);
  if (e.code === 'too_many_requests') {
    const minutes = Math.ceil((e.body.retry_after ?? 60) / 60);
    return `You have used up your requests for this hour. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
  }
  if (e.status === 401) return 'Your sign-in has ended. Sign in again.';
  if (e.code === 'http_error' && (e.status === 502 || e.status === 504)) return 'The answer took too long for the proxy in front of the server.';
  return e.message.charAt(0).toUpperCase() + e.message.slice(1);
}
