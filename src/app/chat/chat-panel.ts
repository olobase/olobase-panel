import { Component, ElementRef, afterRenderEffect, computed, effect, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';

import { AiAccess } from '../core/ai';
import { PageContext } from '../core/page-context';
import { Settings } from '../core/settings';
import { docsUrl } from '../help/topics';
import { AiModel } from '../shell/ai-model';
import { Chat } from './chat';
import { richText } from './rich-text';

/** The window of the AI chat, beside the page; on a phone it fills the screen. */
@Component({
  selector: 'ob-chat-panel',
  imports: [RouterLink, NgTemplateOutlet, AiModel],
  host: { role: 'dialog', 'aria-labelledby': 'chat-title', '(keydown.escape)': 'close()' },
  template: `
    <div class="head">
      <h2 id="chat-title">Ask AI</h2>
      @if (chat.messages().length) { <button type="button" class="link" (click)="again()">New chat</button> }
      <button type="button" class="x" (click)="close()" aria-label="Close">×</button>
    </div>
    <div class="body" #body>
      @if (!settings.canWrite()) {
        <p>Ask about anything on the page. This works with your own API key or on this server’s computing time, so sign in first.</p>
        <p><a class="button" routerLink="/login" [queryParams]="{ back: url() }" (click)="close()">Sign in</a></p>
      } @else if (access.keyMissing()) {
        <p>Ask about anything on the page: what a field means, why there is a warning, or what to do next.</p>
        <p>You need an API key of your own first. It takes a few minutes, and <strong>Settings</strong> shows where to get one.</p>
        <p><a class="button" routerLink="/settings/my-ai-keys" (click)="close()">Add my API key</a></p>
        @if (access.providers().length > 1) { <ob-ai-model /> }
      } @else if (!chat.agreed()) {
        <p>A language model explains the page, the terms and what to do next. It cannot change anything.</p>
        <div class="notice info">
          <strong>What is sent to the model</strong>
          <ul>
            <li>your questions and this conversation</li>
            <li>the open page: the item, property or schema with what you have typed but not saved, and the warnings. You can switch this off.</li>
            <li>names and descriptions of what the page mentions, and the schemas</li>
          </ul>
          It goes to <strong>{{ access.provider()?.name }}</strong>@if (access.provider()?.needs_key) {, with your own API key; the provider bills you}. Olobase does not store the conversation. Ask the admin if your data is confidential.
        </div>
        <button type="button" class="primary" (click)="chat.agree()">Continue</button>
      } @else {
        @for (m of shown(); track $index) {
          @if (m.blocks) {
            <div class="answer">
              @for (b of m.blocks; track $index) {
                @switch (b.kind) {
                  @case ('text') { <p>@for (l of b.lines; track $index; let last = $last) {<ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: l }" />@if (!last) {<br />}}</p> }
                  @case ('bullets') { <ul>@for (l of b.lines; track $index) { <li><ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: l }" /></li> }</ul> }
                  @case ('numbers') { <ol [start]="b.start">@for (l of b.lines; track $index) { <li><ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: l }" /></li> }</ol> }
                  @case ('code') { <pre>@for (l of b.lines; track $index) {{{ l[0].text + '\\n' }}}</pre> }
                }
              }
              @if (m.sources.length) {
                <p class="sources">Read in the documentation:
                  @for (s of m.sources; track s.path) {
                    <a [href]="docsUrl(s.path)" target="_blank" rel="noopener">{{ s.title === s.page ? s.page : s.page + ': ' + s.title }}</a>
                  }
                </p>
              }
            </div>
          } @else {
            <p class="question">{{ m.text }}</p>
          }
        } @empty {
          <p class="muted">What do you want to know? For example:</p>
          <ul class="examples">
            @for (e of examples(); track e) { <li><button type="button" class="link" (click)="chat.draft.set(e); field()?.nativeElement?.focus()">{{ e }}</button></li> }
          </ul>
        }
        @if (chat.busy()) {
          <p class="busy"><span class="dot"></span> Thinking… {{ seconds() }} s <button type="button" (click)="chat.stop()">Stop</button></p>
        }
        @if (chat.error()) { <div class="notice error" role="alert">{{ chat.error() }}</div> }
      }
    </div>
    @if (settings.canWrite() && !access.keyMissing() && chat.agreed()) {
      <form (submit)="$event.preventDefault(); send()">
        <label class="page">
          <input type="checkbox" [checked]="chat.withPage()" (change)="chat.sendPage($any($event.target).checked)" />
          @if (!chat.withPage()) { <span>Send this page along</span> }
          @else if (context.has()) { <span>This page is sent along: <strong>{{ page() }}</strong></span> }
          @else { <span>The name of this page is sent along: <strong>{{ page() }}</strong></span> }
        </label>
        <div class="ask">
          <textarea #field rows="2" maxlength="2000" aria-label="Your question" placeholder="Your question" [value]="chat.draft()"
            (input)="chat.draft.set($any($event.target).value)" (keydown.enter)="enter($event)"></textarea>
          <button type="submit" class="primary" [disabled]="chat.busy() || !access.ready() || !chat.draft().trim()">Send</button>
        </div>
        <details [open]="!access.model()">
          <summary>{{ access.provider()?.name }}@if (access.model(); as m) {, {{ m }}}</summary>
          <ob-ai-model />
        </details>
      </form>
    }
    <span class="visually-hidden" aria-live="polite">{{ spoken() }}</span>
    <ng-template #line let-parts>@for (p of parts; track $index) {@switch (p.kind) {@case ('bold') {<strong>{{ p.text }}</strong>}@case ('code') {<code>{{ p.text }}</code>}@default {{{ p.text }}}}}</ng-template>
  `,
  styles: `
    :host {
      position: fixed; right: 1rem; bottom: 1rem; z-index: 30; width: 25rem; height: min(38rem, calc(100dvh - 2rem)); box-sizing: border-box;
      display: flex; flex-direction: column; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); color: var(--ink);
      box-shadow: 0 6px 24px var(--shadow-color); font-size: 0.92rem;
    }
    .head { display: flex; align-items: center; gap: 0.75rem; padding: 0.4rem 0.5rem 0.4rem 1rem; border-bottom: 1px solid var(--line); }
    h2 { margin: 0 auto 0 0; padding: 0; border: 0; font-size: 1.05rem; }
    .x { border: 0; background: none; width: 2rem; height: 2rem; padding: 0; font-size: 1.3rem; color: var(--muted); }
    .link { height: auto; padding: 0; border: 0; background: none; color: var(--link); font-size: inherit; }
    .link:hover { text-decoration: underline; }
    .body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0.75rem 1rem; overflow-wrap: anywhere; }
    .body > :first-child { margin-top: 0; }
    .question { width: fit-content; max-width: 85%; box-sizing: border-box; margin: 1rem 0 0.75rem auto; padding: 0.45rem 0.7rem; border-radius: 4px; background: var(--chip); white-space: pre-wrap; }
    .answer p { margin: 0.5rem 0; }
    .answer .sources { font-size: 0.82rem; color: var(--muted); }
    .sources a { display: block; margin-top: 0.15rem; overflow-wrap: anywhere; }
    ul, ol { margin: 0.4rem 0; padding-left: 1.3rem; }
    li { margin: 0.2rem 0; }
    pre { margin: 0.5rem 0; padding: 0.5rem; overflow-x: auto; background: var(--chip); border-radius: 4px; font-size: 0.82rem; }
    .examples { list-style: none; padding: 0; }
    .examples li { margin: 0.45rem 0; }
    .examples button { height: auto; text-align: left; white-space: normal; }
    form { padding: 0.6rem 1rem 0.75rem; border-top: 1px solid var(--line); }
    .page { display: flex; align-items: flex-start; gap: 0.5rem; margin: 0 0 0.5rem; font-weight: 400; font-size: 0.85rem; color: var(--ink-soft); }
    .page input { margin: 0.1rem 0 0; flex: none; }
    .page span { min-width: 0; overflow-wrap: anywhere; }
    .ask { display: flex; align-items: flex-end; gap: 0.5rem; }
    textarea { flex: 1; min-width: 0; resize: none; field-sizing: content; min-height: 3.2rem; max-height: 9rem; color: var(--ink); }
    details { margin-top: 0.5rem; font-size: 0.82rem; }
    summary { color: var(--muted); cursor: pointer; overflow-wrap: anywhere; }
    .busy { display: flex; align-items: center; gap: 0.5rem; font-variant-numeric: tabular-nums; }
    .busy button { margin-left: auto; }
    .dot { width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--info); animation: pulse 1s infinite alternate; }
    @keyframes pulse { to { opacity: 0.25; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
    .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    @media (max-width: 760px) { :host { inset: 0; width: auto; height: auto; border: 0; border-radius: 0; } }
    @media print { :host { display: none; } }
  `,
})
export class ChatPanel {
  protected readonly chat = inject(Chat);
  protected readonly access = inject(AiAccess);
  protected readonly settings = inject(Settings);
  protected readonly context = inject(PageContext);
  private readonly title = inject(Title);
  private readonly router = inject(Router);

  protected readonly docsUrl = docsUrl;

  protected readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  protected readonly url = toSignal(
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map((e) => e.urlAfterRedirects)),
    { initialValue: this.router.url },
  );
  /** Its heading; before that has loaded, the title of its route. */
  protected readonly page = signal('');
  protected readonly seconds = signal(0);
  protected readonly shown = computed(() => this.chat.messages().map((m) => ({ text: m.text, sources: m.sources ?? [], blocks: m.role === 'assistant' ? richText(m.text) : null })));
  protected readonly spoken = computed(() => {
    const last = this.chat.messages().at(-1);
    return last?.role === 'assistant' ? last.text : '';
  });
  protected readonly examples = computed(() => {
    const url = this.url();
    if (/^\/(new\/item|entity\/E\d+\/edit)/.test(url)) return ['What do I have to fill in here?', 'What is still missing?', 'How do I add a source to a value?'];
    if (/^\/(new\/schema|entity\/S\d+)/.test(url)) return ['What does this schema do?', 'When should I turn on “Include subtypes”?', 'How do I expect a source for a field?'];
    if (/^\/(new\/property|entity\/P\d+)/.test(url)) return ['What is this property for?', 'Which datatype should I choose?', 'What is the key good for?'];
    if (/^\/entity\//.test(url)) return ['What is still missing here?', 'How do I correct a value?', 'How do I go back to an older version?'];
    return ['What can I do on this page?', 'How do I add a new entry?', 'What is a schema?'];
  });

  constructor() {
    // The heading appears once the page has loaded, and changes with it.
    effect((done) => {
      this.url();
      const read = () => {
        const heading = document.querySelector('main h1')?.textContent?.replace(/\s+/g, ' ').trim();
        this.page.set(heading || this.title.getTitle().replace(/ · Olobase$/, ''));
      };
      read();
      const timer = setInterval(read, 1000);
      done(() => clearInterval(timer));
    });
    effect(() => this.field()?.nativeElement.focus());
    effect((done) => {
      if (!this.chat.busy()) return;
      const start = Date.now();
      this.seconds.set(0);
      const timer = setInterval(() => this.seconds.set(Math.round((Date.now() - start) / 1000)), 1000);
      done(() => clearInterval(timer));
    });
    // To the last question, so that a long answer is read from its start.
    afterRenderEffect(() => {
      this.shown();
      this.chat.busy();
      this.chat.error();
      const body = this.body().nativeElement;
      const last = [...body.querySelectorAll<HTMLElement>('.question')].at(-1);
      if (last) body.scrollTop = last.offsetTop - body.offsetTop - 8;
    });
  }

  protected close(): void {
    this.chat.open.set(false);
  }

  protected again(): void {
    this.chat.clear();
    this.field()?.nativeElement.focus();
  }

  protected send(): void {
    void this.chat.ask(this.page());
  }

  protected enter(e: Event): void {
    const key = e as KeyboardEvent;
    // Shift+Enter is a new line; Enter also ends a word in some input methods.
    if (key.shiftKey || key.isComposing) return;
    e.preventDefault();
    this.send();
  }
}
