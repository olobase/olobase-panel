import { Component, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { formatDateTime } from '../core/format';
import { MemberEvents } from '../core/member-events';
import { Member } from '../core/models';
import { Settings } from '../core/settings';
import { SettingsTabs } from './settings-tabs';

type Filter = Member['status'] | 'all';

/** `/settings/members`: people who signed in through a provider (admins only). */
@Component({
  selector: 'ob-members-page',
  imports: [RouterLink, SettingsTabs],
  template: `
    <ob-settings-tabs current="members" />
    <p class="muted">
      People who signed in with a <a routerLink="/settings/sign-in-providers">sign-in provider</a>. Olobase keeps
      no passwords: who someone is stays with the provider. Here you decide who may edit.
    </p>

    <div class="filters" role="tablist">
      @for (f of filters; track f.value) {
        <button type="button" role="tab" [attr.aria-selected]="filter() === f.value" [class.on]="filter() === f.value"
          (click)="filter.set(f.value)">{{ f.label }}</button>
      }
    </div>

    @if (list.error(); as e) {
      <div class="notice error" role="alert">{{ text(e) }}</div>
    } @else if (list.value(); as members) {
      @if (members.length) {
        <table class="members">
          <thead><tr><th>Name</th><th>Identity</th><th>Status</th><th>Role</th><th>Joined</th><th>Last seen</th><th></th></tr></thead>
          <tbody>
            @for (m of members; track m.id) {
              <tr [class.off]="m.status === 'disabled'">
                <td>{{ m.display_name }} @if (m.email) { <div class="muted small">{{ m.email }}</div> }</td>
                <td><code class="small">{{ m.identity }}</code></td>
                <td><span class="status" [class]="m.status">{{ statusLabel[m.status] }}</span></td>
                <td>{{ m.role === 'admin' ? 'Admin' : 'Editor' }}</td>
                <td>{{ when(m.created_at) }}</td>
                <td>{{ m.last_seen_at ? when(m.last_seen_at) : '—' }}</td>
                <td class="row-actions">
                  @if (m.status !== 'active') {
                    <button type="button" class="primary" (click)="change(m, { status: 'active' })">{{ m.status === 'pending' ? 'Approve' : 'Reactivate' }}</button>
                  }
                  @if (m.status === 'active') {
                    <button type="button" (click)="change(m, { role: m.role === 'admin' ? 'editor' : 'admin' })">
                      {{ m.role === 'admin' ? 'Make editor' : 'Make admin' }}</button>
                    <button type="button" (click)="change(m, { status: 'disabled' })">Suspend</button>
                  }
                  <button type="button" (click)="remove(m)">Remove</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="muted">{{ filter() === 'pending' ? 'Nobody is waiting for approval.' : 'No members here.' }}</p>
      }
    }

    @if (message(); as m) {
      <div class="notice" [class.info]="m.ok" [class.error]="!m.ok" role="status">{{ m.text }}</div>
    }
  `,
  styles: `
    .filters { display: inline-flex; margin: 0.5rem 0 1rem; }
    .filters button { border-radius: 0; }
    .filters button:first-child { border-radius: 4px 0 0 4px; }
    .filters button:last-child { border-radius: 0 4px 4px 0; }
    .filters button + button { margin-left: -1px; }
    .filters button.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand); }
    .members { border-collapse: collapse; width: 100%; }
    .members th, .members td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--border); vertical-align: top; }
    .members tr.off td:not(.row-actions) { opacity: 0.55; }
    .row-actions { text-align: right; white-space: nowrap; }
    .row-actions button + button { margin-left: 0.25rem; }
    .small { font-size: 0.8rem; }
    .status.pending { color: var(--warn, #9a6700); font-weight: 600; }
    .status.disabled { color: var(--danger, #b00020); }
  `,
})
export class MembersPage {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private readonly events = inject(MemberEvents);

  protected readonly filters: { value: Filter; label: string }[] = [
    { value: 'pending', label: 'Waiting for approval' },
    { value: 'active', label: 'Active' },
    { value: 'disabled', label: 'Suspended' },
    { value: 'all', label: 'All' },
  ];
  protected readonly statusLabel: Record<Member['status'], string> = {
    active: 'active',
    pending: 'waiting',
    disabled: 'suspended',
  };
  protected readonly filter = signal<Filter>('pending');
  protected readonly list = resource({
    params: () => ({ token: this.settings.token(), filter: this.filter() }),
    loader: async ({ params }) =>
      (await this.api.members(params.filter === 'all' ? undefined : params.filter)).members,
  });
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  protected when = formatDateTime;

  protected async change(m: Member, change: Partial<Pick<Member, 'status' | 'role'>>): Promise<void> {
    try {
      const updated = await this.api.updateMember(m.id, change);
      this.list.reload();
      this.events.changed();
      const what =
        change.status === 'active' ? (m.status === 'pending' ? 'approved' : 'reactivated')
        : change.status === 'disabled' ? 'suspended; their sessions ended'
        : `now ${updated.role === 'admin' ? 'an admin' : 'an editor'}`;
      this.message.set({ ok: true, text: `${m.display_name}: ${what}.` });
    } catch (e) {
      this.message.set({ ok: false, text: this.text(e) });
    }
  }

  protected async remove(m: Member): Promise<void> {
    if (!confirm(`Remove ${m.display_name}? Their edits stay. If they sign in again, they become a new member.`)) return;
    try {
      await this.api.deleteMember(m.id);
      this.list.reload();
      this.events.changed();
      this.message.set({ ok: true, text: `Removed ${m.display_name}.` });
    } catch (e) {
      this.message.set({ ok: false, text: this.text(e) });
    }
  }

  protected text(e: unknown): string {
    if (e instanceof ApiError && e.code === 'admin_only') return 'Only an admin manages members.';
    if (e instanceof ApiError && e.status === 401) return 'Sign in as an admin to manage members.';
    return e instanceof Error ? e.message : String(e);
  }
}
