import { Component, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AiAccess } from '../core/ai';
import { Settings } from '../core/settings';
import { AiModel } from '../shell/ai-model';
import { AiHelp } from './ai-help';
import { lineDiff } from './line-diff';
import { QueryWorkspace } from './workspace';

/** The "Ask AI" drawer: write, change, correct or explain the query of the open tab. */
@Component({
  selector: 'ob-ai-panel',
  imports: [RouterLink, AiModel],
  template: `
    @if (!settings.canWrite()) {
      <p>Sign in to use this: the model works with your own API key, or on this server’s computing time.</p>
      <p><a class="button" routerLink="/login" [queryParams]="{ back: '/query' }">Sign in</a></p>
    } @else if (!ai.agreed()) {
      <p>A language model can write a query from a question, correct one, or explain it.</p>
      <div class="notice info">
        <strong>What is sent to the model</strong>
        <ul>
          <li>your question, the query in the open tab and its error message</li>
          <li>names and descriptions of properties, schemas and items</li>
          <li>which properties each type of item has</li>
        </ul>
        The statements themselves and query results are not sent. @if (access.provider()?.needs_key) {
          They go to the provider you choose (now <strong>{{ access.provider()?.name }}</strong>), with your own API key; the provider bills you.
        } @else {
          They go to <strong>{{ access.provider()?.name }}</strong>, which the admin of this server set up.
        }
        Ask the admin if your questions are confidential.
      </div>
      <button type="button" class="primary" (click)="ai.agree()">Continue</button>
    } @else {
      @let tab = work.active();
      @let help = ai.current();
      @let filled = !!tab.text.trim();
      <form (submit)="$event.preventDefault(); write()">
        <label for="ai-question">What do you want to find?</label>
        <textarea id="ai-question" rows="3" maxlength="2000" [value]="question()" (input)="question.set($any($event.target).value)"
          (keydown.control.enter)="write($event)" (keydown.meta.enter)="write($event)"
          placeholder="Women mathematicians born before 1900, by date of birth"></textarea>
        @if (filled) {
          <div class="modes" role="radiogroup" aria-label="What to do with the open query">
            <label><input type="radio" name="ai-mode" [checked]="!change()" (change)="change.set(false)" /> New query, in a new tab</label>
            <label><input type="radio" name="ai-mode" [checked]="change()" (change)="change.set(true)" /> Change the open query</label>
          </div>
        }
        <ob-ai-model />
        <div class="choices">
          <button type="submit" class="primary" [disabled]="help?.busy || !access.ready() || !question().trim()">{{ filled && change() ? 'Change query' : 'Write query' }}</button>
          @if (filled) {
            <button type="button" [disabled]="help?.busy || !access.ready()" (click)="ai.explain(tab)" title="Say in plain words what the open query does">Explain</button>
            <button type="button" [disabled]="help?.busy || !access.ready()" (click)="fix()" title="Correct the open query">Fix</button>
          }
        </div>
      </form>

      <div aria-live="polite">
        @if (help) {
          @if (help.busy) {
            <p class="busy"><span class="dot"></span>
              {{ { write: 'Writing the query', fix: 'Correcting the query', explain: 'Reading the query' }[help.task] }}… {{ seconds() }} s
              <button type="button" (click)="ai.stop(tab.id)">Stop</button></p>
            @if (seconds() >= 20) { <p class="muted small">This can take a minute or two. You can go on working in another tab.</p> }
          } @else if (help.error) {
            <div class="notice error">{{ help.error }}</div>
          } @else if (help.answer; as a) {
            <section class="answer">
              <h3>{{ { write: 'Query', fix: 'Correction', explain: 'What this query does' }[help.task] }}</h3>
              @if (a.explanation) {
                <p class="text">@for (part of parts(a.explanation); track $index) {@if (part.code) {<code>{{ part.text }}</code>} @else {{{ part.text }}}}</p>
              }
              @if (help.query === 'shown') {
                @if (diff().length) {
                  <div class="diff" role="group" aria-label="Changes to the query">
                    @for (l of diff(); track $index) {
                      <div [class]="l.kind"><span class="sign">{{ l.kind === 'add' ? '+' : l.kind === 'remove' ? '−' : ' ' }}</span>{{ l.text }}</div>
                    }
                  </div>
                  <div class="choices">
                    <button type="button" class="primary" (click)="ai.apply(tab.id)">Use this query</button>
                    <button type="button" (click)="ai.discard(tab.id)">Discard</button>
                  </div>
                } @else {
                  <p class="muted">The query stays as it is.</p>
                }
              } @else if (help.query === 'applied') {
                <p class="muted small">It is in the editor. Read it before you trust the results: a query can work and still answer another question.</p>
              }
              @if (a.check && help.query !== 'none' && help.query !== 'discarded') {
                @if (a.check.ok) {
                  <p class="ok">✓ The query engine accepts it.</p>
                } @else {
                  <div class="notice warn">It does not work yet: {{ a.check.error }}</div>
                }
              }
              @if (help.query === 'applied') {
                <button type="button" class="primary" (click)="run.emit()">Run</button>
              }
              <p class="muted small">{{ a.provider.name }}, {{ a.model }}, {{ a.usage.input_tokens + a.usage.output_tokens }} tokens</p>
            </section>
          }
        }
      </div>
    }
  `,
  styles: `
    ul { margin: 0.25rem 0 0.5rem; padding-left: 1.2rem; }
    textarea { width: 100%; resize: vertical; color: var(--ink); }
    .modes label { display: flex; align-items: center; gap: 0.4rem; margin: 0.35rem 0 0; font-weight: 400; }
    .modes input { margin: 0; }
    .choices { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.75rem; }
    .small { font-size: 0.85rem; }
    .busy { display: flex; align-items: center; gap: 0.5rem; font-variant-numeric: tabular-nums; }
    .busy button { margin-left: auto; }
    .dot { width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--info); animation: pulse 1s infinite alternate; }
    @keyframes pulse { to { opacity: 0.25; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
    .answer { margin-top: 1rem; border-top: 1px solid var(--line); }
    .text { white-space: pre-wrap; overflow-wrap: anywhere; }
    .ok { color: var(--ok); margin: 0.5rem 0; }
    .notice { overflow-wrap: anywhere; }
    .diff { border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); font-family: var(--font-mono); font-size: 0.8rem; line-height: 1.5; padding: 0.3rem 0; }
    .diff div { white-space: pre-wrap; overflow-wrap: anywhere; padding: 0 0.5rem 0 1.5rem; text-indent: -1.1rem; }
    .diff .add { background: var(--add-bg); }
    .diff .remove { background: var(--rem-bg); }
    .sign { display: inline-block; width: 1.1rem; text-indent: 0; color: var(--muted); user-select: none; }
  `,
})
export class AiPanel {
  protected readonly ai = inject(AiHelp);
  protected readonly access = inject(AiAccess);
  protected readonly work = inject(QueryWorkspace);
  protected readonly settings = inject(Settings);
  readonly run = output<void>();

  protected readonly question = signal('');
  protected readonly change = signal(false);
  protected readonly seconds = signal(0);
  protected readonly diff = computed(() => {
    const query = this.ai.current()?.answer?.query;
    const lines = query ? lineDiff(this.work.active().text, query) : [];
    return lines.some((l) => l.kind !== 'same') ? lines : [];
  });

  constructor() {
    // Each tab shows the question asked in it, or saved with its query.
    let shown = '';
    const saved = computed(() => this.work.active()?.question);
    effect(() => {
      const [id, before] = [this.work.activeId(), saved()];
      untracked(() => {
        const help = this.ai.current();
        // Just answered here: the field may have the next question already.
        const answered = id === shown && help?.query === 'applied';
        shown = id;
        if (answered) return;
        const current = help?.busy || help?.answer?.query ? help.question : '';
        const asked = current || before || help?.question;
        if (asked) this.question.set(asked);
      });
    });
    effect((done) => {
      if (!this.ai.current()?.busy) return;
      const start = Date.now();
      this.seconds.set(0);
      const timer = setInterval(() => this.seconds.set(Math.round((Date.now() - start) / 1000)), 1000);
      done(() => clearInterval(timer));
    });
  }

  protected write(e?: Event): void {
    e?.preventDefault();
    const q = this.question().trim();
    const tab = this.work.active();
    if (q && !this.ai.current()?.busy && this.access.ready()) void this.ai.write(tab, q, this.change() && !!tab.text.trim());
  }

  protected fix(): void {
    const tab = this.work.active();
    const help = this.ai.current();
    const said = this.work.run().error || (help?.query === 'applied' && help.answer?.query === tab.text ? help.answer.check?.error : '');
    void this.ai.fix(tab, said ?? '', this.question().trim());
  }

  /** Text with the parts between backticks apart. */
  protected parts(text: string): { text: string; code: boolean }[] {
    return text.split(/`([^`\n]+)`/).map((t, i) => ({ text: t, code: i % 2 === 1 })).filter((p) => p.text);
  }
}
