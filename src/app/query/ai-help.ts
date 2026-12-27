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
  error: string;
  answer: SparqlHelp | null;
  /** `shown`: waits for the user's decision; `none`: no query to decide on. */
  query: 'none' | 'shown' | 'applied' | 'discarded';
}

const AGREED_KEY = 'olobase-ai-agreed';
const MODEL_KEY = 'olobase-ai-model';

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

/**
 * Help from a language model that the server's admin chose, with the user's
 * own API key where the model needs one. One request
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
  private readonly chosen = signal(remembered(MODEL_KEY));

  private readonly list = resource({
    params: () => this.settings.server(),
    loader: () => this.api.aiModels(),
  });
  /** The user's own API keys; the answer never holds the keys themselves. */
  private readonly keys = resource({
    params: () => this.settings.token() || undefined,
    loader: () => this.api.aiKeys(),
  });
  /** The default first; empty also when the server is too old to know. */
  readonly models = computed<AiChoice[]>(() => (this.list.hasValue() ? this.list.value().models : []));
  /** The chosen model; else the first one that works for this user right away. */
  readonly model = computed(
    () => this.models().find((m) => m.id === this.chosen()) ?? this.models().find((m) => !this.lacksKey(m)) ?? this.models()[0],
  );
  /** The model needs a key that the user has not stored yet. */
  readonly keyMissing = computed(() => this.lacksKey(this.model()));
  /** The user has read, for this server, what is sent to the model. */
  readonly agreed = computed(() => this.agreedWith() === this.settings.server());
  readonly current = computed<Help | undefined>(() => this.helps()[this.work.activeId()]);

  refresh(): void {
    this.list.reload();
    this.keys.reload();
  }

  private lacksKey(m: AiChoice | undefined): boolean {
    // Not known (yet): the server will say.
    if (!m?.needs_key || !this.keys.hasValue()) return false;
    const has = (k: AiKey) => k.has_key && k.models.some((x) => x.id === m.id);
    return !this.keys.value().keys.some(has);
  }

  agree(): void {
    this.agreedWith.set(this.settings.server());
    remember(AGREED_KEY, this.settings.server());
  }

  choose(id: string): void {
    this.chosen.set(id);
    remember(MODEL_KEY, id);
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

  /** Puts the answer's query in its tab. The editor's undo brings the old text back. */
  apply(tabId: string): void {
    const text = this.of(tabId)?.answer?.query;
    if (!text) return;
    this.work.patch(tabId, { text });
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
    const start: Help = { busy: true, task: request.task, question: request.question ?? '', error: '', answer: null, query: 'none' };
    this.helps.update((all) => ({ ...all, [tabId]: start }));
    try {
      const body = { ...request, lang: this.settings.lang(), model: this.model()?.id };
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
