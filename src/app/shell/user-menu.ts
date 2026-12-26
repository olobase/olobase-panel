import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { NavigationStart, Router, RouterLink } from '@angular/router';

import { Oidc } from '../core/oidc';
import { Settings } from '../core/settings';

/** Time to move the pointer from the name to the menu before it closes. */
const CLOSE_DELAY = 200;

/**
 * The name at the top right, with a menu: opens when the pointer is on it,
 * and by click, touch or keyboard. "Sign in" while signed out.
 */
@Component({
  selector: 'ob-user-menu',
  imports: [RouterLink],
  template: `
    @if (settings.canWrite()) {
      <button #trigger type="button" class="who" [attr.aria-expanded]="open()" aria-controls="user-menu"
        (click)="clicked()">
        <span class="dot write"></span>
        <span class="name">{{ settings.who() || 'Editing' }}</span>
        @if (countdown()) { <span class="countdown" [class.ending]="ending()">{{ countdown() }}</span> }
      </button>
      @if (open()) {
        <div class="menu" id="user-menu">
          <div class="head">
            Signed in as <strong>{{ settings.who() || 'a token' }}</strong>
            @if (endsAt()) { <span class="muted">For security, the session ends at {{ endsAt() }}.</span> }
          </div>
          <a routerLink="/profile">Profile</a>
          <button type="button" (click)="signOut()">Sign out</button>
        </div>
      }
    } @else {
      <a class="who" routerLink="/login" [title]="settings.server()"><span class="dot"></span> Sign in</a>
    }
  `,
  styles: `
    :host { position: relative; display: block; }
    .who {
      display: flex; align-items: center; gap: 0.4rem; padding: 0.3rem 0.4rem;
      border: none; border-radius: 6px; background: transparent;
      color: var(--muted); font: inherit; font-size: 0.9rem; text-decoration: none; white-space: nowrap; cursor: pointer;
    }
    .who:hover, .who[aria-expanded='true'] { background: var(--chip); color: var(--ink); }
    .name { max-width: 12rem; overflow: hidden; text-overflow: ellipsis; }
    .dot { flex: none; width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--line-strong); }
    .dot.write { background: var(--ok); }
    .countdown {
      margin-left: 0.25rem; padding: 0.05rem 0.45rem; border-radius: 999px;
      background: var(--chip); color: var(--muted); font-size: 0.8rem; font-variant-numeric: tabular-nums;
    }
    .countdown.ending { background: var(--warn-bg); color: var(--warn-ink); }
    .menu {
      position: absolute; top: calc(100% + 0.25rem); right: 0; z-index: 30; width: 15rem; padding: 0.3rem 0;
      border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--ink);
      box-shadow: 0 4px 14px var(--shadow-color); font-size: 0.9rem;
    }
    .head { padding: 0.4rem 0.8rem 0.6rem; margin-bottom: 0.3rem; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
    .head .muted { display: block; margin-top: 0.2rem; font-size: 0.8rem; line-height: 1.4; }
    .menu > a, .menu > button {
      display: block; box-sizing: border-box; width: 100%; padding: 0.45rem 0.8rem; border: none; border-radius: 0;
      background: transparent; color: var(--ink); font: inherit; text-align: left; text-decoration: none; cursor: pointer;
    }
    .menu > a:hover, .menu > button:hover { background: var(--chip); }
  `,
  host: {
    '(pointerenter)': 'entered($event)',
    '(pointerleave)': 'left($event)',
    '(focusout)': 'focusLeft($event)',
    '(keydown.escape)': 'escape()',
    '(document:pointerdown)': 'pressed($event)',
  },
})
export class UserMenu {
  protected readonly settings = inject(Settings);
  private readonly oidc = inject(Oidc);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');

  protected readonly open = signal(false);
  /** Opened by the pointer: the click that follows must not close it. */
  private hovering = false;
  private closing: ReturnType<typeof setTimeout> | undefined;

  private readonly now = signal(Date.now());

  /** Milliseconds left in the session; null for tokens that do not expire. */
  private readonly remaining = computed(() => {
    const expires = this.settings.expires();
    if (!expires || !this.settings.canWrite()) return null;
    return Math.max(0, Date.parse(expires) - this.now());
  });

  /** "1:42:05" or "4:59". */
  protected readonly countdown = computed(() => {
    const ms = this.remaining();
    if (ms === null) return '';
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  });

  /** When the session ends, as local time: "14:30". */
  protected readonly endsAt = computed(() => {
    const expires = this.settings.expires();
    return expires ? new Date(expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  });

  /** The last five minutes. */
  protected readonly ending = computed(() => (this.remaining() ?? Infinity) < 5 * 60_000);

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    const nav = inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationStart) this.open.set(false);
    });
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      clearTimeout(this.closing);
      nav.unsubscribe();
    });
  }

  protected entered(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(this.closing);
    this.hovering = true;
    this.open.set(true);
  }

  protected left(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    this.hovering = false;
    clearTimeout(this.closing);
    this.closing = setTimeout(() => this.open.set(false), CLOSE_DELAY);
  }

  protected clicked(): void {
    this.open.update((open) => this.hovering || !open);
  }

  protected focusLeft(e: FocusEvent): void {
    const to = e.relatedTarget as Node | null;
    if (to && !this.host.contains(to)) this.open.set(false);
  }

  protected escape(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }

  protected pressed(e: Event): void {
    if (!this.host.contains(e.target as Node)) this.open.set(false);
  }

  /** Stays on the page: unsaved changes in a form are not lost. */
  protected signOut(): void {
    this.open.set(false);
    this.oidc.signOut();
  }
}
