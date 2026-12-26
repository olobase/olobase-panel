import { Component, ElementRef, effect, inject, resource, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Api, ApiError } from '../core/api';
import { AiLogLine, AiModel, AiModelInput, AiModelList } from '../core/models';
import { Settings } from '../core/settings';
import { MODEL_PRESETS, ModelPreset } from './ai-model-presets';
import { SettingsTabs } from './settings-tabs';

interface Form {
  name: string;
  api: AiModelInput['api'];
  base_url: string;
  model: string;
  enabled: boolean;
  is_default: boolean;
  /** Sent only when typed or removed. */
  key: string;
  removeKey: boolean;
}

/** `/settings/ai-models`: the language models that help with SPARQL (admins only). */
@Component({
  selector: 'ob-ai-models-page',
  imports: [FormsModule, SettingsTabs],
  template: `
    <ob-settings-tabs current="ai" />
    <p class="muted">
      A language model helps people on the Query page: it writes a query from a question, corrects it, or explains
      it. Everyone who is signed in can use it; the API key stays on the server and nobody sees it. Without a model
      the Query page works as before.
    </p>

    @if (list.error(); as e) {
      <div class="notice error" role="alert">{{ text(e) }}</div>
    } @else if (list.value(); as l) {
      @if (l.models.length) {
        <table class="plain">
          <thead><tr><th>Name</th><th>Model</th><th>Address</th><th>API key</th><th></th></tr></thead>
          <tbody>
            @for (m of l.models; track m.id) {
              <tr [class.off]="!m.enabled">
                <td>{{ m.name }} @if (m.is_default) { <span class="tag">default</span> } @if (!m.enabled) { <span class="tag">off</span> }</td>
                <td><code>{{ m.model }}</code></td>
                <td><code>{{ m.base_url }}</code></td>
                <td>{{ m.has_key ? (m.key_hint ? '…' + m.key_hint : 'stored') : 'none' }}</td>
                <td class="row-actions">
                  <button type="button" (click)="edit(m)">Edit</button>
                  <button type="button" (click)="remove(m)">Delete</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p>No model yet.</p>
      }

      @if (form(); as f) {
        @let old = editing();
        <h2>{{ old ? 'Edit ' + old.name : 'New model' }}</h2>
        <form class="model" (submit)="$event.preventDefault(); save()">
          @if (!old) {
            <label for="preset">Provider</label>
            <select id="preset" name="preset" [ngModel]="preset()?.id ?? ''" (ngModelChange)="usePreset(f, $event)">
              <option value="">Other: fill in by hand</option>
              @for (p of presets; track p.id) { <option [value]="p.id">{{ p.label }}</option> }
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
            [placeholder]="f.api === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'" />

          <label for="key">API key</label>
          <input id="key" name="key" type="password" autocomplete="new-password" [(ngModel)]="f.key" [disabled]="!l.secrets || f.removeKey"
            [placeholder]="old?.has_key ? (moved(f, old!) ? 'The address changed: enter the key again' : 'Stored; leave empty to keep it') : 'Empty: no key (local models)'" />
          @if (!l.secrets) {
            <p class="hint muted">The server cannot store API keys: set <code>OLOBASE_SECRET_KEY</code> in its configuration.</p>
          } @else if (old?.has_key) {
            <label class="check"><input type="checkbox" name="removeKey" [(ngModel)]="f.removeKey" /> Remove the stored key</label>
          } @else {
            <p class="hint muted">Stored encrypted; never shown again.</p>
          }

          <label for="model">Model</label>
          <div class="with-button">
            <input id="model" name="model" [(ngModel)]="f.model" required autocomplete="off" spellcheck="false" list="offered" />
            <button type="button" [disabled]="busy()" (click)="listModels()" title="Ask the provider which models it offers">
              {{ busy() === 'list' ? 'Asking…' : 'List models' }}</button>
          </div>
          <datalist id="offered">@for (m of offered(); track m) { <option [value]="m"></option> }</datalist>
          @if (offered().length) {
            <p class="hint muted">{{ offered().length }} models. Empty the field, or type part of a name, to choose one.</p>
          } @else {
            <p class="hint muted">Its exact name at the provider. “List models” asks the provider; most need the API key for that.</p>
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
        <p class="actions"><button type="button" class="primary" (click)="add(l)">Add a model</button></p>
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

    <h2>What the provider receives</h2>
    <p class="muted">
      The question, the query and its error message; names, descriptions and datatypes of properties, schemas and
      items the question is about. No statements, no query results, no user names. With a local model nothing
      leaves your machines.
    </p>
  `,
  styles: `
    td code { overflow-wrap: anywhere; }
    tr.off td:not(.row-actions) { opacity: 0.6; }
    .tag { font-size: 0.78rem; padding: 0.05rem 0.4rem; border-radius: 999px; background: var(--chip); color: var(--muted); }
    .row-actions { text-align: right; white-space: nowrap; }
    .model { max-width: 32rem; }
    .model select, .model input:not([type='checkbox']) { width: 100%; }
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
export class AiModelsPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);

  protected readonly list = resource<AiModelList, string | undefined>({
    params: () => this.settings.token() || undefined,
    loader: () => this.api.adminAiModels(),
  });
  protected readonly presets = MODEL_PRESETS;
  protected readonly preset = signal<ModelPreset | null>(null);
  protected readonly form = signal<Form | null>(null);
  protected readonly editing = signal<AiModel | null>(null);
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

  protected add(l: AiModelList): void {
    this.editing.set(null);
    this.message.set(null);
    const f: Form = { name: '', api: 'openai', base_url: '', model: '', enabled: true, is_default: !l.models.length, key: '', removeKey: false };
    this.usePreset(f, MODEL_PRESETS[0].id);
  }

  protected edit(m: AiModel): void {
    this.editing.set(m);
    this.offered.set([]);
    this.message.set(null);
    const { name, api, base_url, model, enabled, is_default } = m;
    this.form.set({ name, api, base_url, model, enabled, is_default, key: '', removeKey: false });
  }

  protected usePreset(f: Form, id: string): void {
    const p = MODEL_PRESETS.find((x) => x.id === id) ?? null;
    this.preset.set(p);
    this.offered.set([]);
    const { name, api, base_url, model } = p ?? { name: '', api: 'openai' as const, base_url: '', model: '' };
    // A key typed for one provider is not for the next.
    this.form.set({ ...f, name, api, base_url, model, key: '' });
  }

  /** The stored key is for another address; the server will not send it to this one. */
  protected moved(f: Form, old: AiModel): boolean {
    return f.base_url.trim().replace(/\/+$/, '') !== old.base_url;
  }

  protected cancel(): void {
    this.stop?.abort();
    this.log.set([]);
    this.form.set(null);
    this.editing.set(null);
  }

  private input(f: Form): AiModelInput {
    const { key, removeKey, ...input } = f;
    if (removeKey) return { ...input, api_key: '' };
    return key.trim() ? { ...input, api_key: key.trim() } : input;
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f || this.busy()) return;
    this.busy.set('save');
    this.message.set(null);
    try {
      const old = this.editing();
      const saved = old ? await this.api.updateAiModel(old.id, this.input(f)) : await this.api.createAiModel(this.input(f));
      this.cancel();
      this.list.reload();
      this.message.set({ ok: true, text: `Saved ${saved.name}.`, details: [] });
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
      const { api, base_url, api_key } = this.input(f);
      const r = await this.watched('listing the models', this.api.availableAiModels({ api, base_url, api_key, id: this.editing()?.id }));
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
      const input = { ...this.input(f), name: f.name.trim() || 'test', id: this.editing()?.id };
      this.stop = new AbortController();
      const answer = this.api.testAiModel(input, (line) => this.log.update((all) => [...all, line]), this.stop.signal);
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

  protected async remove(m: AiModel): Promise<void> {
    if (!confirm(`Delete ${m.name} and its API key?`)) return;
    try {
      await this.api.deleteAiModel(m.id);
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
    const names: Record<string, string> = { name: 'Name', api: 'API', base_url: 'Address', model: 'Model', api_key: 'API key' };
    const details = e instanceof ApiError ? (e.body.violations ?? []).map((v) => `${names[v.path] ?? v.path}: ${v.message}`) : [];
    this.message.set({ ok: false, text: details.length ? 'Please check:' : this.text(e), details });
  }
}
