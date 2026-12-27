import { Component, inject, input, resource } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api } from '../core/api';
import { Settings } from '../core/settings';

export type SettingsTab = 'general' | 'my-ai-keys' | 'members' | 'providers' | 'keys' | 'ai-providers' | 'ai-models';

/** Tabs of the settings pages; the admin ones only for admins. */
@Component({
  selector: 'ob-settings-tabs',
  imports: [RouterLink],
  template: `
    <h1>Settings</h1>
    <nav class="tabs" aria-label="Settings">
      <a routerLink="/settings" [class.current]="current() === 'general'">General</a>
      @if (signedIn()) {
        <a routerLink="/settings/my-ai-keys" [class.current]="current() === 'my-ai-keys'">My AI keys</a>
      }
      @if (admin() || !['general', 'my-ai-keys'].includes(current())) {
        <a routerLink="/settings/members" [class.current]="current() === 'members'">Members</a>
        <a routerLink="/settings/sign-in-providers" [class.current]="current() === 'providers'">Sign-in providers</a>
        <a routerLink="/settings/api-keys" [class.current]="current() === 'keys'">API keys</a>
        <a routerLink="/settings/ai-providers" [class.current]="current() === 'ai-providers'">AI providers</a>
        <a routerLink="/settings/ai-models" [class.current]="current() === 'ai-models'">AI models</a>
      }
    </nav>
  `,
})
export class SettingsTabs {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  readonly current = input<SettingsTab>('general');

  private readonly me = resource({
    params: () => this.settings.token() || undefined,
    loader: ({ params }) => this.api.whoami(params),
  });
  protected readonly signedIn = this.settings.canWrite;

  protected admin(): boolean {
    return !!this.me.value()?.admin;
  }
}
