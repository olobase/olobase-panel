import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AiAccess } from '../core/ai';

let count = 0;

/** Which provider and model to ask, and where to add a missing API key. */
@Component({
  selector: 'ob-ai-model',
  imports: [RouterLink],
  template: `
    @if (ai.providers().length > 1) {
      <label [attr.for]="id">Provider</label>
      <select [id]="id" (change)="choose($any($event.target).value)">
        @for (p of ai.providers(); track p.id) {
          <option [value]="p.id" [selected]="p.id === ai.provider()?.id">{{ p.name }}{{ p.needs_key ? '' : ' (no key needed)' }}</option>
        }
      </select>
    }
    @if (ai.keyMissing()) {
      <div class="notice info">
        {{ ai.provider()?.name }} needs an API key of your own.
        <a routerLink="/settings/my-ai-keys">Add it in Settings</a>
      </div>
    } @else {
      <div class="model">
        <span class="muted">Model</span> @if (ai.model()) { <code>{{ ai.model() }}</code> } @else { none chosen yet }
        <button type="button" [class.primary]="!ai.model() && !models()" [attr.aria-expanded]="models() !== null" (click)="toggleModels()">{{ models() ? 'Close' : ai.model() ? 'Change' : 'Choose' }}</button>
      </div>
      @if (models(); as m) {
        @if (m.error) {
          <div class="notice error">{{ m.error }}</div>
        } @else if (!m.names) {
          <p class="muted small">Asking for the models…</p>
        } @else {
          @if (m.names.length > 8) {
            <input type="search" placeholder="Filter {{ m.names.length }} models" aria-label="Filter models" [value]="filter()"
              (input)="filter.set($any($event.target).value)" (keydown.enter)="$event.preventDefault()" />
          }
          <ul class="models">
            @for (name of matching(); track name) {
              <li><button type="button" [class.on]="name === ai.model()" [attr.aria-current]="name === ai.model()" (click)="pick(name)">
                {{ name }} @if (name === ai.provider()?.model) { <span class="muted">default</span> }</button></li>
            } @empty { <li class="muted small">No model with this name.</li> }
          </ul>
          @if (ai.provider()?.needs_key) { <p class="muted small">Prices differ a lot between models. Some may be made for pictures or sound, not for this.</p> }
        }
      }
    }
  `,
  styles: `
    :host { display: block; }
    select { width: 100%; }
    .model { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.75rem; }
    .model code { overflow-wrap: anywhere; min-width: 0; }
    .model button { margin-left: auto; flex: none; }
    input[type='search'] { width: 100%; margin-top: 0.5rem; }
    .models { list-style: none; margin: 0.5rem 0; padding: 0.25rem; max-height: 15rem; overflow-y: auto; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); }
    .models button { display: flex; justify-content: flex-start; gap: 0.75rem; width: 100%; margin: 0; height: auto; padding: 0.3rem 0.5rem; border: 0; background: none; text-align: left; overflow-wrap: anywhere; font-family: var(--font-mono); font-size: 0.85rem; }
    .models button:hover, .models button.on { background: var(--chip); }
    .small { font-size: 0.85rem; }
    .notice { overflow-wrap: anywhere; }
  `,
})
export class AiModel {
  protected readonly ai = inject(AiAccess);
  protected readonly id = `ai-provider-${++count}`;
  /** The open list of models; no `names` yet: being asked for. */
  protected readonly models = signal<{ names?: string[]; error?: string } | null>(null);
  protected readonly filter = signal('');
  /** The default model first. */
  protected readonly matching = computed(() => {
    const words = this.filter().trim().toLowerCase();
    const first = this.ai.provider()?.model;
    const names = (this.models()?.names ?? []).filter((n) => n.toLowerCase().includes(words));
    return [...names.filter((n) => n === first), ...names.filter((n) => n !== first)];
  });

  protected choose(provider: string): void {
    this.ai.choose(provider);
    this.models.set(null);
  }

  protected async toggleModels(): Promise<void> {
    if (this.models()) return this.models.set(null);
    const asked = {};
    this.models.set(asked);
    this.filter.set('');
    let result: { names?: string[]; error?: string };
    try {
      result = { names: await this.ai.offered() };
    } catch (e) {
      result = { error: `The models cannot be listed: ${e instanceof Error ? e.message : e}` };
    }
    // Closed, or another provider chosen meanwhile.
    if (this.models() === asked) this.models.set(result);
  }

  protected pick(model: string): void {
    this.ai.pick(model);
    this.models.set(null);
  }
}
