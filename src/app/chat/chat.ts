import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { AiAccess, aiProblem, remember, remembered } from '../core/ai';
import { Api } from '../core/api';
import { ChatAnswer, ChatRequest } from '../core/models';
import { PageContext } from '../core/page-context';
import { Settings } from '../core/settings';

/** What was said; `sources`: what the model read in the documentation for it. */
export type ChatMessage = ChatRequest['messages'][number] & { sources?: ChatAnswer['sources'] };

const AGREED_KEY = 'olobase-chat-agreed';
const PAGE_KEY = 'olobase-chat-page';
/** What the server takes, the new question included; odd, as the user begins and ends. */
const MESSAGES = 19;

/**
 * The conversation with a language model about the panel. It lives only in
 * this window: nothing is stored here or on the server, and a reload or
 * signing out ends it.
 */
@Injectable({ providedIn: 'root' })
export class Chat {
  private readonly api = inject(Api);
  private readonly access = inject(AiAccess);
  private readonly settings = inject(Settings);
  private readonly context = inject(PageContext);
  private readonly agreedWith = signal(remembered(AGREED_KEY));
  private abort?: AbortController;

  /** Without a provider there is nobody to ask. */
  readonly available = computed(() => this.access.providers().length > 0);
  readonly open = signal(false);
  /** The question being typed. */
  readonly draft = signal('');
  readonly messages = signal<ChatMessage[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  /** The user has read, for this server, what is sent to the model. */
  readonly agreed = computed(() => this.agreedWith() === this.settings.server());
  /** Whether the open page is sent along with a question. */
  readonly withPage = signal(remembered(PAGE_KEY) !== 'off');

  constructor() {
    // The next person at this computer does not read it.
    effect(() => {
      if (!this.settings.canWrite()) this.clear();
    });
  }

  /** Opens the chat, with a question to start from if one is given. */
  show(question = ''): void {
    if (question) this.draft.set(question);
    if (!this.open()) this.access.refresh();
    this.open.set(true);
  }

  agree(): void {
    this.agreedWith.set(this.settings.server());
    remember(AGREED_KEY, this.settings.server());
  }

  sendPage(on: boolean): void {
    this.withPage.set(on);
    remember(PAGE_KEY, on ? 'on' : 'off');
  }

  /** `page`: the name of the open page. */
  async ask(page: string): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.busy() || !this.access.ready()) return;
    const before = this.messages();
    const messages: ChatMessage[] = [...before, { role: 'user', text }];
    const abort = (this.abort = new AbortController());
    this.messages.set(messages);
    this.draft.set('');
    this.error.set('');
    this.busy.set(true);
    try {
      const answer = await this.api.aiChat(
        {
          messages: messages.slice(-MESSAGES).map(({ role, text }) => ({ role, text })),
          page: this.withPage() ? { name: page, ...this.context.read() } : undefined,
          lang: this.settings.lang(),
          provider: this.access.provider()?.id,
          model: this.access.model() || undefined,
        },
        abort.signal,
      );
      if (this.abort === abort) this.messages.set([...messages, { role: 'assistant', text: answer.text, sources: answer.sources }]);
    } catch (e) {
      if (this.abort !== abort) return; // cleared meanwhile
      // The question goes back to the field, to be sent again or changed.
      this.messages.set(before);
      if (!this.draft()) this.draft.set(text);
      this.error.set(abort.signal.aborted ? '' : aiProblem(e));
    } finally {
      if (this.abort === abort) this.busy.set(false);
    }
  }

  stop(): void {
    this.abort?.abort();
  }

  clear(): void {
    const abort = this.abort;
    this.abort = undefined;
    abort?.abort();
    this.messages.set([]);
    this.error.set('');
    this.draft.set('');
    this.busy.set(false);
  }
}
