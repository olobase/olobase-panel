import { Component, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { AiKey } from '../core/models';
import { Settings } from '../core/settings';
import { MODEL_PRESETS } from './ai-model-presets';
import { SettingsTabs } from './settings-tabs';

/** `/settings/my-ai-keys`, for everyone who is signed in: the user's own API keys for the model providers an admin chose. */
@Component({
  selector: 'ob-ai-keys-page',
  imports: [RouterLink, SettingsTabs],
  template: `
    <ob-settings-tabs current="my-ai-keys" />
    @if (!settings.canWrite()) {
      <p>You are not signed in. <a routerLink="/login" [queryParams]="{ back: '/settings/my-ai-keys' }">Sign in</a></p>
    } @else if (list.hasValue() && !list.value().keys.length) {
      <p class="muted">There is nothing to add yet: no AI provider that needs a key is set up on this server. An admin does that.</p>
    } @else if (list.hasValue()) {
      @let l = list.value();
      <p class="muted">
        “Ask AI” on the Query page uses these providers with your own API key, and the provider bills you, not this
        server. Your key is stored encrypted and is used only for your requests; nobody can see it in Olobase, admins
        included.
      </p>
      @if (!l.secrets) {
        <div class="notice warn">This server cannot store API keys yet. An admin must set <code>OLOBASE_SECRET_KEY</code> in its configuration.</div>
      }
      @for (k of l.keys; track k.base_url) {
        <section class="key" [attr.aria-label]="names(k) || k.base_url">
          <div class="head">
            <strong>{{ names(k) || 'No longer in use' }}</strong>
            <span class="muted">{{ k.has_key ? (k.key_hint ? 'Key ending in ' + k.key_hint : 'Key stored') : 'No key' }}</span>
          </div>
          <p class="hint muted">
            Sent only to <code>{{ k.base_url }}</code>.
            @if (keysPage(k); as url) { <a [href]="url" target="_blank" rel="noopener">Create an API key</a> }
          </p>
          @if (editing() === k.base_url) {
            <form (submit)="$event.preventDefault(); save(k, input.value)">
              <input #input type="password" autocomplete="off" spellcheck="false" maxlength="1000" placeholder="API key" [attr.aria-label]="'API key for ' + names(k)" />
              <button type="submit" class="primary" [disabled]="!!busy()">Save</button>
              <button type="button" (click)="editing.set('')">Cancel</button>
            </form>
          } @else {
            <div class="buttons">
              @if (k.providers.length) {
                <button type="button" [disabled]="!l.secrets || !!busy()" (click)="edit(k)">{{ k.has_key ? 'Replace' : 'Add key' }}</button>
              }
              @if (k.has_key) {
                @if (k.providers.length) {
                  <button type="button" [disabled]="!!busy()" (click)="test(k)" title="Asks the model one short question">
                    {{ busy() === k.base_url ? 'Testing…' : 'Test' }}</button>
                }
                <button type="button" [disabled]="!!busy()" (click)="remove(k)">Delete</button>
              }
            </div>
          }
          @if (message(); as m) {
            @if (m.at === k.base_url) { <div class="notice" [class.info]="m.ok" [class.error]="!m.ok" role="status">{{ m.text }}</div> }
          }
        </section>
      }
    } @else if (list.error()) {
      <div class="notice error" role="alert">{{ old() ? 'This server does not know personal AI keys yet; update it.' : text(list.error()) }}</div>
    }
  `,
  styles: `
    .key { max-width: 36rem; border: 1px solid var(--line); border-radius: 6px; padding: 0.75rem 0.9rem; margin: 0.75rem 0; }
    .head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.25rem 1rem; }
    .hint { font-size: 0.85rem; margin: 0.25rem 0 0.6rem; overflow-wrap: anywhere; }
    .buttons, form { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    input { flex: 1 1 14rem; min-width: 0; }
    .notice { margin-bottom: 0; overflow-wrap: anywhere; }
  `,
})
export class AiKeysPage {
  private readonly api = inject(Api);
  protected readonly settings = inject(Settings);

  protected readonly list = resource({
    params: () => this.settings.token() || undefined,
    loader: () => this.api.aiKeys(),
  });
  /** Address whose key is being typed. */
  protected readonly editing = signal('');
  /** Address of the running request. */
  protected readonly busy = signal('');
  protected readonly message = signal<{ at: string; ok: boolean; text: string } | null>(null);

  /** A server from before personal keys. */
  protected old(): boolean {
    const e = this.list.error();
    return e instanceof ApiError && e.status === 404;
  }

  protected names(k: AiKey): string {
    return k.providers.map((m) => m.name).join(', ');
  }

  protected keysPage(k: AiKey): string | undefined {
    return MODEL_PRESETS.find((p) => p.base_url === k.base_url)?.keys;
  }

  protected edit(k: AiKey): void {
    this.message.set(null);
    this.editing.set(k.base_url);
  }

  protected save(k: AiKey, key: string): Promise<void> {
    return this.run(k, async () => {
      await this.api.putAiKey(k.base_url, key.trim());
      this.editing.set('');
      return { ok: true, text: 'Saved. Test it to see what the provider says.' };
    });
  }

  protected test(k: AiKey): Promise<void> {
    return this.run(k, async () => {
      const r = await this.api.testAiKey(k.providers[0].id);
      return r.ok
        ? { ok: true, text: `${k.providers[0].name} answered in ${((r.ms ?? 0) / 1000).toFixed(1)} s. Choose a model under “Ask AI” on the Query page.` }
        : { ok: false, text: `It does not work: ${r.error}` };
    });
  }

  protected async remove(k: AiKey): Promise<void> {
    if (!confirm(`Delete your API key for ${this.names(k) || k.base_url}?`)) return;
    await this.run(k, async () => {
      await this.api.deleteAiKey(k.base_url);
      return { ok: true, text: 'Deleted here. To make the key useless everywhere, delete it at the provider too.' };
    });
  }

  private async run(k: AiKey, what: () => Promise<{ ok: boolean; text: string }>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(k.base_url);
    this.message.set(null);
    try {
      const done = await what();
      this.message.set({ at: k.base_url, ...done });
      this.list.reload();
    } catch (e) {
      this.message.set({ at: k.base_url, ok: false, text: this.text(e) });
    } finally {
      this.busy.set('');
    }
  }

  protected text(e: unknown): string {
    if (e instanceof ApiError && e.body.violations?.length) return e.body.violations.map((v) => v.message).join('; ');
    return e instanceof Error ? e.message : String(e);
  }
}
