import { Component, computed, effect, input, output, signal } from '@angular/core';

/** Shown only after this long, so that quick queries do not flicker. */
const SHOW_AFTER = 300;
/** From here on, a hint says what can be done. */
const HINT_AFTER = 10_000;

/** A query on its way: that it runs, for how long, and how to stop it. */
@Component({
  selector: 'ob-running-view',
  template: `
    @if (ms() >= showAfter) {
      <div class="line">
        <span class="spinner" aria-hidden="true"></span>
        <span role="status">Running…</span>
        <span class="time muted" aria-hidden="true">{{ time() }}</span>
        <button type="button" (click)="stopped.emit()">Stop</button>
      </div>
      @if (ms() >= hintAfter) {
        <p class="muted">
          @if (limited()) { Some queries take a while. You can go on working in another tab. }
          @else { Large results take a while. Try the query with <code>LIMIT 100</code> first, or go on working in another tab. }
        </p>
      }
    }
  `,
  styles: `
    :host { display: block; padding: 0.75rem; }
    .line { display: flex; align-items: center; gap: 0.6rem; }
    .time { font-variant-numeric: tabular-nums; }
    .spinner { width: 1.1rem; height: 1.1rem; border: 2px solid var(--line-strong); border-top-color: var(--info); border-radius: 50%; animation: turn 0.8s linear infinite; }
    @keyframes turn { to { transform: rotate(1turn); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 4s; } }
    p { margin: 0.6rem 0 0; }
  `,
})
export class RunningView {
  /** When the query was started, by `Date.now()`. */
  readonly started = input.required<number>();
  readonly query = input('');
  readonly stopped = output<void>();

  protected readonly showAfter = SHOW_AFTER;
  protected readonly hintAfter = HINT_AFTER;
  protected readonly ms = signal(0);
  protected readonly time = computed(() => {
    const s = Math.floor(this.ms() / 1000);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
  });
  protected readonly limited = computed(() => /\blimit\s+\d/i.test(this.query()));

  constructor() {
    effect((done) => {
      const started = this.started();
      const tick = () => this.ms.set(Date.now() - started);
      tick();
      const timer = setInterval(tick, 100);
      done(() => clearInterval(timer));
    });
  }
}
