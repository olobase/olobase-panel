import { Injectable, computed, inject, signal } from '@angular/core';

import { AiAccess, aiProblem, remember, remembered } from '../core/ai';
import { Api } from '../core/api';
import { SparqlHelp, SparqlHelpRequest } from '../core/models';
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
  private readonly access = inject(AiAccess);
  private readonly aborts = new Map<string, AbortController>();
  private readonly helps = signal<Record<string, Help>>({});
  private readonly agreedWith = signal(remembered(AGREED_KEY));

  /** The user has read, for this server, what is sent to the model. */
  readonly agreed = computed(() => this.agreedWith() === this.settings.server());
  readonly current = computed<Help | undefined>(() => this.helps()[this.work.activeId()]);

  agree(): void {
    this.agreedWith.set(this.settings.server());
    remember(AGREED_KEY, this.settings.server());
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
      const body = { ...request, lang: this.settings.lang(), provider: this.access.provider()?.id, model: this.access.model() || undefined };
      const answer = await this.api.aiSparql(body, abort.signal);
      this.patch(tabId, { busy: false, answer, query: answer.query ? 'shown' : 'none' });
      // Nothing of the user's is replaced: no need to ask.
      const tab = this.work.tabs().find((t) => t.id === tabId);
      if (answer.query && tab && !tab.text.trim()) this.apply(tabId);
    } catch (e) {
      this.patch(tabId, { busy: false, error: abort.signal.aborted ? 'Stopped.' : aiProblem(e) });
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
