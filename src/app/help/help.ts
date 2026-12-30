import { Component, ElementRef, OnDestroy, computed, inject, input, signal, viewChild } from '@angular/core';

import { Chat } from '../chat/chat';
import { Topic, TOPICS, TopicId, guideUrl } from './topics';

let count = 0;
const GAP = 6;
const EDGE = 8;

/**
 * A small “?” next to a term, with a short explanation. It opens under the
 * mouse, and stays open after a click, a tap or Enter until Escape or a click
 * elsewhere. The bubble is a native popover, so no frame cuts it off.
 */
@Component({
  selector: 'ob-help',
  template: `
    <button #button type="button" class="help" [attr.aria-label]="'Help: ' + t().title" [attr.aria-expanded]="open()"
      [attr.popovertarget]="id" [attr.popovertargetaction]="pinned() ? 'hide' : 'show'"
      (click)="$event.stopPropagation(); pinned.set(!pinned())" (pointerenter)="enter($event)" (pointerleave)="leave()">?</button>
    <div #bubble class="bubble" popover="auto" [id]="id" role="note" (toggle)="toggled($event)" (click)="$event.stopPropagation()"
      (pointerenter)="enter($event)" (pointerleave)="leave()">
      <strong>{{ t().title }}</strong>
      <p>{{ t().text }}</p>
      @if (t().example; as e) { <p class="example"><span>Example:</span> {{ e }}</p> }
      <div class="more">
        <a [href]="url()" target="_blank" rel="noopener">Read more in the guide</a>
        @if (chat.available()) { <button type="button" class="link" (click)="ask()">Ask AI</button> }
      </div>
    </div>
  `,
  styles: `
    :host { display: inline-flex; vertical-align: middle; margin-left: 0.35rem; }
    .help {
      position: relative; width: 1.15rem; height: 1.15rem; padding: 0; border-radius: 50%; border-color: var(--line-strong);
      background: none; color: var(--muted); font: 600 0.72rem/1 var(--font-body);
    }
    /* Easier to hit than it looks. */
    .help::after { content: ''; position: absolute; inset: -0.4rem; }
    .help:hover, .help[aria-expanded='true'] { color: var(--ink); border-color: var(--muted); background: var(--chip); }
    .help:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .bubble {
      position: fixed; inset: auto; margin: 0; width: min(20rem, calc(100vw - 16px)); box-sizing: border-box; padding: 0.7rem 0.9rem 0.75rem;
      border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); color: var(--ink);
      box-shadow: 0 4px 16px var(--shadow-color);
      font: 400 0.88rem/1.45 var(--font-body); text-align: left; text-transform: none; letter-spacing: 0; white-space: normal;
    }
    p { margin: 0.25rem 0 0.4rem; overflow-wrap: anywhere; }
    .link { height: auto; padding: 0; border: 0; background: none; color: var(--link); font-size: inherit; text-decoration: underline; }
    .more { display: flex; justify-content: space-between; gap: 1rem; }
    .example { color: var(--ink-soft); }
    .example span { color: var(--muted); }
  `,
})
export class Help implements OnDestroy {
  protected readonly chat = inject(Chat);
  readonly topic = input.required<TopicId>();
  protected readonly t = computed<Topic>(() => TOPICS[this.topic()]);
  protected readonly url = computed(() => guideUrl(this.t()));
  protected readonly id = `help-${++count}`;
  protected readonly open = signal(false);
  /** Opened by a click, so it does not close when the mouse leaves. */
  protected readonly pinned = signal(false);

  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  private readonly bubble = viewChild.required<ElementRef<HTMLElement>>('bubble');
  private timer?: ReturnType<typeof setTimeout>;
  private readonly close = () => this.hide();

  ngOnDestroy(): void {
    clearTimeout(this.timer);
    removeEventListener('scroll', this.close, true);
  }

  protected enter(e: PointerEvent): void {
    clearTimeout(this.timer);
    if (e.pointerType !== 'mouse' || this.open()) return;
    this.timer = setTimeout(() => this.bubble().nativeElement.showPopover(), 250);
  }

  protected leave(): void {
    clearTimeout(this.timer);
    // Time enough to move on to the bubble.
    if (!this.pinned()) this.timer = setTimeout(this.close, 200);
  }

  protected toggled(e: Event): void {
    const open = (e as ToggleEvent).newState === 'open';
    this.open.set(open);
    clearTimeout(this.timer);
    if (open) {
      this.place();
      addEventListener('scroll', this.close, { capture: true, passive: true });
    } else {
      this.pinned.set(false);
      removeEventListener('scroll', this.close, true);
    }
  }

  /** Opens the chat with a question to send or change; asking costs money. */
  protected ask(): void {
    this.hide();
    this.chat.show(`What does “${this.t().title}” mean here?`);
  }

  private hide(): void {
    if (this.open()) this.bubble().nativeElement.hidePopover();
  }

  /** Below the “?”, or above it where there is no room. */
  private place(): void {
    const b = this.button().nativeElement.getBoundingClientRect();
    const el = this.bubble().nativeElement;
    const left = Math.min(b.left - 12, innerWidth - el.offsetWidth - EDGE);
    const below = b.bottom + GAP;
    const fits = below + el.offsetHeight + EDGE <= innerHeight;
    el.style.left = `${Math.max(EDGE, left)}px`;
    el.style.top = `${fits ? below : Math.max(EDGE, b.top - GAP - el.offsetHeight)}px`;
  }
}
