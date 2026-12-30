import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { csv, plainCell, saveFile } from '../core/download';
import { formatDateTime } from '../core/format';
import { ReportFinding, ReportItem, SchemaReport } from '../core/models';
import { Properties } from '../core/properties';
import { Settings } from '../core/settings';
import { Help } from '../help/help';

const PAGE = 50;
/** The most the server gives at once. */
const DOWNLOAD_PAGE = 500;
const POLL_MS = 1000;

/** The items of one opened finding. */
interface Listing {
  items: ReportItem[];
  next: string | null;
  loading: boolean;
  error?: string;
}

/** What a finding says, with the property's label: "No start date". */
export function findingText(f: ReportFinding, label: (property: string) => string): string {
  const p = f.property ? label(f.property) : '';
  // A qualifier belongs to the value it is on.
  const what = f.qualifier ? `${p} › ${label(f.qualifier)}` : p;
  switch (f.code) {
    case 'required_missing':
      return f.qualifier ? `${p} without ${label(f.qualifier)}` : `No ${p}`;
    case 'too_many_values':
      return `More than one ${what}`;
    case 'wrong_target_type':
      return `${what}: the linked item is of another type`;
    case 'target_type_unknown':
      return `${what}: the linked item has no type`;
    case 'reference_missing':
      return `${p} without a source`;
    case 'label_missing':
      return `No label in ${f.lang}`;
    case 'duplicate_external_id':
      return `${p} that another item has too`;
  }
}

/** The items of a finding as a table: ID, label, address of the page; with a shared external ID also that and who else has it. */
export function reportRows(items: ReportItem[], base: string): string[][] {
  const shared = items.some((i) => i.value !== undefined);
  return [
    ['item', 'label', 'url', ...(shared ? ['value', 'also'] : [])],
    ...items.map((i) => [
      i.id,
      plainCell(i.label?.value ?? ''),
      new URL(`entity/${i.id}`, base).href,
      ...(shared ? [plainCell(i.value ?? ''), (i.same_as ?? []).map((s) => s.id).join(' ')] : []),
    ]),
  ];
}

/**
 * On a schema's page: checks all items the schema applies to, and shows what
 * the last check found, each finding with its items.
 */
@Component({
  selector: 'ob-schema-report',
  imports: [Help, RouterLink],
  template: `
    <h2>All items<ob-help topic="report" /></h2>
    @if (error()) { <div class="notice error">{{ error() }}</div> }
    @let r = report();
    @if (r) {
      @if (r.running; as run) {
        <p class="running" role="status">
          <progress [value]="run.seen" [max]="run.total || 1"></progress>
          Checking: {{ n(run.seen) }} of {{ n(run.total) }} items
        </p>
      } @else {
        @if (r.failed_at) { <div class="notice warn">The last check did not finish. Start it again.</div> }
        @if (!r.result) {
          <p class="muted">See which items do not have what this schema expects, imported ones included.</p>
        }
        @if (settings.canWrite()) {
          <button type="button" [class.primary]="!r.result || r.result.outdated" (click)="start()" [disabled]="busy()">{{ r.result ? 'Check again' : 'Check all items' }}</button>
        } @else if (!r.result) {
          <p class="muted small">Sign in to start a check.</p>
        }
      }
      @if (r.result; as res) {
        <p class="sum">
          @if (!res.checked) { There are no items of this type yet. }
          @else if (!res.with_findings) { <strong>{{ res.checked === 1 ? 'The only item is' : 'All ' + n(res.checked) + ' items are' }} as expected.</strong> }
          @else { <strong>{{ n(res.with_findings) }} of {{ n(res.checked) }} items</strong> {{ res.with_findings === 1 ? 'does' : 'do' }} not have everything. }
          &ngsp;<span class="muted small">Checked {{ when(res.finished_at) }}.</span>
        </p>
        @if (res.outdated) { <div class="notice info">The schema has changed since this check.</div> }
        @if (res.findings.length) {
          <ul class="findings">
            @for (f of res.findings; track f.id) {
              <li>
                <div class="row">
                  <button type="button" class="line" [attr.aria-expanded]="!!open()[f.id]" (click)="toggle(f)">
                    <span class="mark" aria-hidden="true">{{ open()[f.id] ? '▾' : '▸' }}</span>
                    <svg class="warn" viewBox="0 0 24 24" width="17" height="17" role="img" aria-label="Warning"><path d="M12 4 2.8 20h18.4z M12 10v4.6 M12 17.3v.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
                  <span class="what">{{ text(f) }}</span>
                    <span class="count">{{ n(f.items) }} <span class="muted">of {{ n(res.checked) }}</span></span>
                  </button>
                  <button type="button" class="csv" (click)="download(f)" [disabled]="downloading() !== null" [attr.aria-label]="'Download CSV: ' + text(f)">
                    {{ downloading() === f.id ? 'Loading…' : 'Download CSV' }}</button>
                </div>
                @if (open()[f.id]; as list) {
                  <div class="items">
                    <ul>
                      @for (i of list.items; track i.id) {
                        <li>
                          <a [routerLink]="['/entity', i.id]">{{ i.label?.value ?? i.id }}</a> <span class="id">({{ i.id }})</span>
                          @if (settings.canWrite()) { <a class="edit small" [routerLink]="['/entity', i.id, 'edit']">edit</a> }
                          @if (i.value) {
                            <span class="same"><code>{{ i.value }}</code> also:
                              @for (s of i.same_as ?? []; track s.id; let last = $last) {<a [routerLink]="['/entity', s.id]">{{ s.label?.value ?? s.id }}</a>@if (!last) {, }}
                            </span>
                          }
                        </li>
                      }
                    </ul>
                    @if (list.error) { <p class="err small">{{ list.error }}</p> }
                    @if (list.loading) { <p class="muted small">Loading…</p> }
                    @else if (list.next) { <button type="button" class="more" (click)="more(f)">Show more</button> }
                    @else if (list.items.length < f.items) { <p class="muted small">{{ n(list.items.length) }} of {{ n(f.items) }} are listed.</p> }
                  </div>
                }
              </li>
            }
          </ul>
        }
      }
    }
  `,
  styles: `
    .running { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
    progress { accent-color: var(--brand); }
    .sum { margin: 0.75rem 0 0.5rem; }
    .small { font-size: 0.85rem; }
    .findings { list-style: none; padding: 0; margin: 0.5rem 0; border-top: 1px solid var(--line); }
    .findings > li { border-bottom: 1px solid var(--line); }
    .row { display: flex; gap: 0.75rem; align-items: center; }
    .csv { flex: none; height: auto; padding: 0.2rem 0.6rem; font-size: 0.8rem; }
    .line { display: flex; gap: 0.5rem; flex: 1; min-width: 0; height: auto; padding: 0.55rem 0.4rem; border: 0; border-radius: 0; background: none; text-align: left; justify-content: flex-start; font-weight: normal; color: var(--ink); }
    .mark { width: 1rem; color: var(--muted); }
    .warn { flex: none; align-self: center; color: var(--warn-ink); }
    .what { flex: 1; overflow-wrap: anywhere; }
    .count { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .items { padding: 0 0 0.7rem 1.9rem; }
    .items ul { margin: 0; padding: 0; list-style: none; }
    .items li { padding: 0.15rem 0; overflow-wrap: anywhere; }
    .id { color: var(--muted); font-size: 0.85em; margin-left: 0.3em; }
    .edit { margin-left: 0.5rem; }
    .same { margin-left: 0.5rem; font-size: 0.88rem; color: var(--muted); }
    .more { margin-top: 0.4rem; }
    .err { color: var(--danger); }
  `,
})
export class SchemaReportView {
  private readonly api = inject(Api);
  private readonly properties = inject(Properties);
  protected readonly settings = inject(Settings);

  /** The schema (`S1`). */
  readonly id = input.required<string>();
  /** Its current revision: after an edit the report says it is outdated. */
  readonly rev = input<number>();

  protected readonly report = signal<SchemaReport | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly open = signal<Record<number, Listing>>({});
  /** The finding whose list is being downloaded. */
  protected readonly downloading = signal<number | null>(null);
  private timer?: ReturnType<typeof setTimeout>;
  /** Answers for a schema that is no longer shown are dropped. */
  private seq = 0;

  private readonly names = computed(() => new Map(this.properties.all().map((p) => [p.id, p.label?.value ?? p.key ?? p.id])));

  constructor() {
    effect(() => {
      this.id();
      this.rev();
      this.settings.lang();
      untracked(() => {
        this.report.set(null);
        this.open.set({});
        this.error.set('');
        void this.properties.ensure().catch(() => undefined);
        void this.load();
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.seq++;
      clearTimeout(this.timer);
    });
  }

  private async load(): Promise<void> {
    const seq = ++this.seq;
    clearTimeout(this.timer);
    try {
      const r = await this.api.schemaReport(this.id());
      if (seq === this.seq) this.show(r);
    } catch (e) {
      if (seq === this.seq) this.error.set(message(e));
    }
  }

  private show(r: SchemaReport): void {
    const known = this.report()?.result?.finished_at;
    if (known && known !== r.result?.finished_at) this.open.set({});
    this.report.set(r);
    if (r.running) this.timer = setTimeout(() => void this.load(), POLL_MS);
  }

  protected async start(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    const seq = ++this.seq;
    try {
      const r = await this.api.runSchemaReport(this.id());
      if (seq === this.seq) this.show(r);
    } catch (e) {
      if (seq === this.seq) this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected toggle(f: ReportFinding): void {
    if (this.open()[f.id]) {
      this.open.update(({ [f.id]: _closed, ...others }) => others);
      return;
    }
    this.patch(f.id, { items: [], next: null, loading: false });
    void this.more(f);
  }

  protected async more(f: ReportFinding): Promise<void> {
    const before = this.open()[f.id];
    if (!before || before.loading) return;
    this.patch(f.id, { ...before, loading: true, error: undefined });
    try {
      const page = await this.api.schemaReportItems(this.id(), f.id, { after: before.next ?? undefined, limit: PAGE });
      if (this.open()[f.id]) this.patch(f.id, { items: [...before.items, ...page.items], next: page.next, loading: false });
    } catch (e) {
      if (this.open()[f.id]) this.patch(f.id, { ...before, loading: false, error: message(e) });
    }
  }

  /** All items of a finding, for a spreadsheet. */
  protected async download(f: ReportFinding): Promise<void> {
    if (this.downloading() !== null) return;
    this.downloading.set(f.id);
    this.error.set('');
    const seq = this.seq;
    try {
      const items: ReportItem[] = [];
      let next: string | null = null;
      do {
        const page: { items: ReportItem[]; next: string | null } = await this.api.schemaReportItems(this.id(), f.id, { after: next ?? undefined, limit: DOWNLOAD_PAGE });
        // Another schema, or a new check, in the meantime.
        if (seq !== this.seq) return;
        items.push(...page.items);
        next = page.next;
      } while (next);
      // With a byte order mark, Excel reads the letters of all languages.
      saveFile(`${this.id()} ${this.text(f)}.csv`, '\uFEFF' + csv(reportRows(items, document.baseURI)), 'text/csv');
    } catch (e) {
      if (seq === this.seq) this.error.set(message(e));
    } finally {
      this.downloading.set(null);
    }
  }

  private patch(id: number, list: Listing): void {
    this.open.update((o) => ({ ...o, [id]: list }));
  }

  protected text(f: ReportFinding): string {
    return findingText(f, (p) => this.names().get(p) ?? p);
  }

  protected n(x: number): string {
    return x.toLocaleString('en');
  }

  protected when(iso: string): string {
    return formatDateTime(iso);
  }
}

function message(e: unknown): string {
  return e instanceof ApiError ? e.message : String(e);
}
