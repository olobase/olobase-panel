import { Component, ElementRef, computed, effect, inject, input, resource, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { AiLogLine, AiProvider, AiProviderInput, AiProviderList, AiProviderTest } from '../core/models';
import { Settings } from '../core/settings';
import { MODEL_PRESETS, ModelPreset } from './ai-model-presets';
import { SettingsTabs } from './settings-tabs';

interface Form {
  name: string;
  api: AiProviderInput['api'];
  base_url: string;
  model: string;
  enabled: boolean;
  is_default: boolean;
  /** Whether people may choose every model there, or only those in `models`. */
  all: boolean;
  /** One name per line. */
  models: string;
  /** Only for trying out; never stored. */
  key: string;
}

/**
 * Who helps with SPARQL (admins only), on two pages: `/settings/ai-providers`,
 * outside providers that everyone uses with their own key, and
 * `/settings/ai-models`, models that the installation runs itself (`own`).
 */
@Component({
  selector: 'ob-ai-settings-page',
  imports: [FormsModule, RouterLink, SettingsTabs],
  template: `
    <ob-settings-tabs [current]="own() ? 'ai-models' : 'ai-providers'" />
    @if (own()) {
      <p class="muted">
        Models that you run yourself, for example with Ollama. Everyone who is signed in can use them for help on the
        Query page, without an API key; they use your computing time, so you choose the models.
      </p>
    } @else {
      <p class="muted">
        Outside providers of language models, such as Anthropic or Google, for help on the Query page. You choose the
        providers. Everyone adds an API key of their own in their <a routerLink="/profile">profile</a>, you too, and
        chooses a model there; the provider bills the owner of the key.
      </p>
    }

    @if (list.error(); as e) {
      <div class="notice error" role="alert">{{ text(e) }}</div>
    } @else if (list.value(); as l) {
      @if (rows().length) {
        <table class="plain">
          <thead><tr><th>Name</th><th>Default model</th><th>People may choose</th><th>Address</th><th></th></tr></thead>
          <tbody>
            @for (m of rows(); track m.id) {
              <tr [class.off]="!m.enabled">
                <td>{{ m.name }} @if (m.is_default) { <span class="tag">default</span> } @if (!m.enabled) { <span class="tag">off</span> }</td>
                <td><code>{{ m.model }}</code></td>
                <td>{{ !m.models ? 'any model' : m.models.length === 1 ? 'only this' : m.models.length + ' models' }}</td>
                <td><code>{{ m.base_url }}</code></td>
                <td class="row-actions">
                  <button type="button" (click)="edit(m)">Edit</button>
                  <button type="button" (click)="remove(m)">Delete</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p>{{ own() ? 'No model of your own yet.' : 'No provider yet.' }}</p>
      }

      @if (form(); as f) {
        @let old = editing();
        <h2>{{ old ? 'Edit ' + old.name : own() ? 'New model' : 'New provider' }}</h2>
        <form class="model" (submit)="$event.preventDefault(); save()">
          @if (!old) {
            <label for="preset">{{ own() ? 'Software' : 'Provider' }}</label>
            <select id="preset" name="preset" [ngModel]="preset()?.id ?? ''" (ngModelChange)="usePreset(f, $event)">
              <option value="">Other: fill in by hand</option>
              @for (p of presets(); track p.id) { <option [value]="p.id">{{ p.label }}</option> }
            </select>
            @if (preset(); as p) {
              @if (p.note || p.keys) {
                <p class="hint muted">
                  {{ p.note }}
                  @if (p.keys) { <a [href]="p.keys" target="_blank" rel="noopener">Create an API key</a> }
                </p>
              }
            }
          }

          <label for="name">Name</label>
          <input id="name" name="name" [(ngModel)]="f.name" placeholder="Claude" required maxlength="100" />
          <p class="hint muted">Shown to the people who use it.</p>

          <label for="api">API</label>
          <select id="api" name="api" [(ngModel)]="f.api">
            <option value="openai">OpenAI-compatible (Chat Completions)</option>
            <option value="anthropic">Anthropic (Messages)</option>
          </select>
          <p class="hint muted">Most providers and local servers offer the OpenAI-compatible one.</p>

          <label for="base_url">Address</label>
          <input id="base_url" name="base_url" [(ngModel)]="f.base_url" autocomplete="off" spellcheck="false"
            [placeholder]="own() ? 'http://…:11434/v1' : f.api === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'" />

          @if (!own()) {
          <label for="key">Your API key</label>
          <input id="key" name="key" type="password" autocomplete="new-password" [(ngModel)]="f.key" placeholder="Optional; empty: the one in your profile, if any" />
          @if (!l.secrets) {
            <p class="hint muted">The server cannot store the users’ keys yet: set <code>OLOBASE_SECRET_KEY</code> in its configuration.</p>
          } @else {
            <p class="hint muted">Only for “List models” and “Test” below; not saved with the provider.</p>
          }
          }

          <label for="model">Default model</label>
          <div class="with-button">
            <input id="model" name="model" [(ngModel)]="f.model" required autocomplete="off" spellcheck="false" list="offered" />
            <button type="button" [disabled]="busy()" (click)="listModels()" title="Ask which models there are">
              {{ busy() === 'list' ? 'Asking…' : 'List models' }}</button>
          </div>
          <datalist id="offered">@for (m of offered(); track m) { <option [value]="m"></option> }</datalist>
          @if (offered().length) {
            <p class="hint muted">{{ offered().length }} models. Empty the field, or type part of a name, to choose one.</p>
          } @else {
            <p class="hint muted">Its exact name there. “List models” asks {{ own() ? 'the server.' : 'the provider;' }} {{ own() ? '' : 'most need an API key for that.' }}</p>
          }

          <label class="check"><input type="checkbox" name="all" [(ngModel)]="f.all" /> People may choose any model {{ own() ? 'at this address' : 'the provider offers them' }}</label>
          @if (!f.all) {
            <label for="models">Other models people may choose</label>
            <textarea id="models" name="models" rows="4" [(ngModel)]="f.models" spellcheck="false"></textarea>
            <p class="hint muted">One name per line; empty: only the default model.</p>
          }

          <label class="check"><input type="checkbox" name="is_default" [(ngModel)]="f.is_default" /> Default: used unless someone picks another</label>
          <label class="check"><input type="checkbox" name="enabled" [(ngModel)]="f.enabled" /> Available on the Query page</label>

          <p class="actions">
            <button class="primary" type="submit" [disabled]="busy()">Save</button>
            <button type="button" [disabled]="busy() || !f.model.trim()" (click)="test()" title="Sends the model one short question">
              {{ busy() === 'test' ? 'Testing…' : 'Test' }}</button>
            @if (busy() === 'test') { <button type="button" (click)="stop?.abort()">Stop</button> }
            <button type="button" (click)="cancel()">Cancel</button>
          </p>
        </form>
      } @else {
        <p class="actions"><button type="button" class="primary" (click)="add(l)">{{ own() ? 'Add a model' : 'Add a provider' }}</button></p>
      }
    }

    @if (log().length || waiting() !== null) {
      <section class="console" aria-label="Log">
        <div class="bar"><span>Log</span>
          <button type="button" (click)="copyLog()">{{ copied() ? 'Copied' : 'Copy' }}</button>
          <button type="button" [disabled]="waiting() !== null" (click)="log.set([])">Close</button></div>
        <div class="lines" role="log" tabindex="0" #lines>
          @for (l of log(); track $index) {
            <div [class]="tone(l.text)"><span class="at">{{ at(l.ms) }}</span>{{ l.text }}</div>
          }
          @if (waiting(); as s) { <div class="wait"><span class="at">{{ s }} s</span>waiting for the provider…</div> }
        </div>
      </section>
    }

    @if (message(); as m) {
      <div class="notice" [class.info]="m.ok" [class.error]="!m.ok" role="status">
        {{ m.text }}
        @if (m.details.length) { <ul>@for (d of m.details; track $index) { <li>{{ d }}</li> }</ul> }
      </div>
    }

    <h2>What is sent</h2>
    <p class="muted">
      The question, the query and its error message; names, descriptions and datatypes of properties, schemas and
      items the question is about. No statements, no query results, no user names.
      @if (own()) { With a model on your own machines nothing leaves them. }
    </p>
  `,
  styles: `
    td code { overflow-wrap: anywhere; }
    tr.off td:not(.row-actions) { opacity: 0.6; }
    .tag { font-size: 0.78rem; padding: 0.05rem 0.4rem; border-radius: 999px; background: var(--chip); color: var(--muted); }
    .row-actions { text-align: right; white-space: nowrap; }
    .model { max-width: 32rem; }
    .model select, .model textarea, .model input:not([type='checkbox']) { width: 100%; }
    .check { display: flex; align-items: center; gap: 0.45rem; margin-top: 1rem; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0; }
    .console { margin: 1rem 0; border-radius: 6px; overflow: hidden; background: #0c0c0c; color: #d6d6d6; color-scheme: dark; border: 1px solid #333; }
    .bar { display: flex; align-items: center; gap: 0.25rem; padding: 0.2rem 0.4rem 0.2rem 0.75rem; background: #1d1d1d; font-size: 0.85rem; }
    .bar span { margin-right: auto; }
    .bar button { height: 1.7rem; border: 0; background: none; color: #d6d6d6; font-size: 0.85rem; padding: 0 0.5rem; }
    .bar button:hover:not(:disabled) { background: #333; }
    .lines { max-height: 20rem; overflow-y: auto; padding: 0.6rem 0.75rem; font-family: var(--font-mono); font-size: 0.85rem; line-height: 1.6; }
    .lines > div { white-space: pre-wrap; overflow-wrap: anywhere; padding-left: 5.5rem; text-indent: -5.5rem; }
    .at { display: inline-block; width: 5.5rem; text-indent: 0; color: #858585; font-variant-numeric: tabular-nums; user-select: none; }
    .good { color: #8fd18f; }
    .bad { color: #ff9b91; }
    .busy { color: #e8c25a; }
    .wait { color: #9a9a9a; }
    .with-button { display: flex; gap: 0.5rem; }
    .with-button button { flex: none; }
    .actions { margin-top: 1.25rem; display: flex; gap: 0.5rem; }
  `,
})
export class AiSettingsPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);

  protected readonly list = resource<AiProviderList, string | undefined>({
    params: () => this.settings.token() || undefined,
    loader: () => this.api.adminAiProviders(),
  });
  /** From the route: models of one's own instead of outside providers. */
  readonly own = input(false);
  protected readonly rows = computed(() => (this.list.value()?.providers ?? []).filter((p) => p.needs_key !== this.own()));
  protected readonly presets = computed(() => MODEL_PRESETS.filter((p) => !p.keys === this.own()));
  protected readonly preset = signal<ModelPreset | null>(null);
  protected readonly form = signal<Form | null>(null);
  protected readonly editing = signal<AiProvider | null>(null);
  protected readonly busy = signal<'' | 'save' | 'test' | 'list'>('');
  /** Names of the provider's models, once asked for. */
  protected readonly offered = signal<string[]>([]);
  protected readonly message = signal<{ ok: boolean; text: string; details: string[] } | null>(null);

  /** What the last test or listing did, as in a terminal. */
  protected readonly log = signal<AiLogLine[]>([]);
  /** Seconds since the running request started; null: none is running. */
  protected readonly waiting = signal<string | null>(null);
  protected readonly copied = signal(false);
  private readonly lines = viewChild<ElementRef<HTMLElement>>('lines');

  constructor() {
    // The router keeps this component when switching between its two pages.
    effect(() => {
      this.own();
      untracked(() => {
        this.cancel();
        this.message.set(null);
      });
    });
    effect(() => {
      this.log();
      const box = this.lines()?.nativeElement;
      if (box) requestAnimationFrame(() => box.scrollTo(0, box.scrollHeight));
    });
  }

  /** Ends the running test. */
  protected stop?: AbortController;

  /** Runs a request with the console open; its log comes with the answer, or line by line before it. */
  private async watched<T extends { log?: AiLogLine[] }>(what: string, request: Promise<T>): Promise<T> {
    const started = Date.now();
    const passed = () => ((Date.now() - started) / 1000).toFixed(1);
    this.log.set([{ ms: 0, text: what }]);
    this.waiting.set(passed());
    const timer = setInterval(() => this.waiting.set(passed()), 100);
    try {
      const r = await request;
      this.log.update((all) => [...all, ...(r.log ?? [])]);
      return r;
    } catch (e) {
      this.log.update((all) => [...all, { ms: Date.now() - started, text: `failed: ${this.text(e)}` }]);
      throw e;
    } finally {
      clearInterval(timer);
      this.waiting.set(null);
    }
  }

  protected at(ms: number): string {
    return `${(ms / 1000).toFixed(2)} s`;
  }

  protected tone(text: string): string {
    if (/^(← 2|answer:)/.test(text)) return 'good';
    if (/^failed:/.test(text) || /^← [45]/.test(text)) return 'bad';
    return text.includes('is busy; trying again') ? 'busy' : '';
  }

  protected async copyLog(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.log().map((l) => `${this.at(l.ms)}  ${l.text}`).join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch {
      this.message.set({ ok: false, text: 'The browser does not allow copying here; select the text instead.', details: [] });
    }
  }

  protected add(l: AiProviderList): void {
    this.editing.set(null);
    this.message.set(null);
    const f: Form = { name: '', api: 'openai', base_url: '', model: '', enabled: true, is_default: !l.providers.length, all: !this.own(), models: '', key: '' };
    this.usePreset(f, this.presets()[0].id);
  }

  protected edit(m: AiProvider): void {
    this.editing.set(m);
    this.offered.set([]);
    this.message.set(null);
    const { name, api, base_url, model, enabled, is_default } = m;
    const others = (m.models ?? []).filter((x) => x !== model);
    this.form.set({ name, api, base_url, model, enabled, is_default, all: !m.models, models: others.join('\n'), key: '' });
  }

  protected usePreset(f: Form, id: string): void {
    const p = MODEL_PRESETS.find((x) => x.id === id) ?? null;
    this.preset.set(p);
    this.offered.set([]);
    const { name, api, base_url, model } = p ?? { name: '', api: 'openai' as const, base_url: '', model: '' };
    // A key typed for one provider is not for the next.
    this.form.set({ ...f, name, api, base_url, model, key: '' });
  }

  protected cancel(): void {
    this.stop?.abort();
    this.log.set([]);
    this.form.set(null);
    this.editing.set(null);
  }

  private input(f: Form): AiProviderInput {
    const { key: _, all, models, ...input } = f;
    return { ...input, needs_key: !this.own(), models: all ? null : models.split('\n') };
  }

  /** For trying the settings out: with the typed key, if there is one. */
  private trial(f: Form): AiProviderTest {
    const key = !this.own() && f.key.trim();
    return { ...this.input(f), ...(key ? { api_key: key } : {}) };
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f || this.busy()) return;
    if (this.own() && !f.base_url.trim()) {
      this.message.set({ ok: false, text: 'Enter the address of your server.', details: [] });
      return;
    }
    this.busy.set('save');
    this.message.set(null);
    try {
      const old = this.editing();
      const saved = old ? await this.api.updateAiProvider(old.id, this.input(f)) : await this.api.createAiProvider(this.input(f));
      this.cancel();
      this.list.reload();
      const own = saved.needs_key ? ' Everyone now adds their own API key in their profile, you too.' : '';
      this.message.set({ ok: true, text: `Saved ${saved.name}.${own}`, details: [] });
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set('');
    }
  }

  protected async listModels(): Promise<void> {
    const f = this.form();
    if (!f || this.busy()) return;
    this.busy.set('list');
    this.message.set(null);
    try {
      const { api, base_url, needs_key, api_key } = this.trial(f);
      const r = await this.watched('listing the models', this.api.availableAiModels({ api, base_url, needs_key, api_key }));
      this.offered.set(r.models ?? []);
      if (!r.ok) this.message.set({ ok: false, text: `The models cannot be listed: ${r.error}`, details: [] });
      else if (!r.models?.length) this.message.set({ ok: false, text: 'The provider lists no models.', details: [] });
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set('');
    }
  }

  protected async test(): Promise<void> {
    const f = this.form();
    if (!f || this.busy()) return;
    this.busy.set('test');
    this.message.set(null);
    try {
      const input = { ...this.trial(f), name: f.name.trim() || 'test' };
      this.stop = new AbortController();
      const answer = this.api.testAiProvider(input, (line) => this.log.update((all) => [...all, line]), this.stop.signal);
      const r = await this.watched<Awaited<typeof answer> & { log?: AiLogLine[] }>('testing the model', answer);
      this.message.set(
        r.ok
          ? { ok: true, text: `The model answered in ${((r.ms ?? 0) / 1000).toFixed(1)} s.${this.editing() ? '' : ' Now save it.'}`, details: [] }
          : { ok: false, text: `It does not work: ${r.error}`, details: [] },
      );
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set('');
    }
  }

  protected async remove(m: AiProvider): Promise<void> {
    if (!confirm(`Delete ${m.name}?`)) return;
    try {
      await this.api.deleteAiProvider(m.id);
      if (this.editing()?.id === m.id) this.cancel();
      this.list.reload();
      this.message.set({ ok: true, text: `Deleted ${m.name}.`, details: [] });
    } catch (e) {
      this.fail(e);
    }
  }

  protected text(e: unknown): string {
    if (e instanceof ApiError && e.code === 'admin_only') return 'Only an admin manages language models.';
    if (e instanceof ApiError && e.status === 401) return 'Sign in as an admin to manage language models.';
    if (e instanceof ApiError && e.status === 404) return 'This server does not offer help from language models; update it.';
    return e instanceof Error ? e.message : String(e);
  }

  private fail(e: unknown): void {
    const names: Record<string, string> = { name: 'Name', api: 'API', base_url: 'Address', model: 'Default model', models: 'Models', api_key: 'API key' };
    const details = e instanceof ApiError ? (e.body.violations ?? []).map((v) => `${names[v.path] ?? v.path}: ${v.message}`) : [];
    this.message.set({ ok: false, text: details.length ? 'Please check:' : this.text(e), details });
  }
}
