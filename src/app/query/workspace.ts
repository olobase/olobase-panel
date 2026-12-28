import { Injectable, computed, inject, signal } from '@angular/core';

import { Api, ApiError } from '../core/api';
import { SparqlResults } from '../core/models';
import { Settings } from '../core/settings';
import { BuilderSpec } from './builder';

export interface QueryTab {
  id: string;
  title: string;
  text: string;
  /** The saved query this tab was opened from or saved as. */
  saved?: string;
  /** The builder's form, and the text it wrote last. */
  spec?: BuilderSpec;
  built?: string;
  /** What a language model was asked to write the query from. */
  question?: string;
}

export interface SavedQuery {
  id: string;
  name: string;
  text: string;
  /** ISO 8601. */
  updated: string;
  spec?: BuilderSpec;
  question?: string;
}

export interface Run {
  busy: boolean;
  /** When it was started (`Date.now()`), while busy. */
  started: number;
  error: string;
  stopped: boolean;
  result: SparqlResults | null;
  ms: number;
}

const IDLE: Run = { busy: false, started: 0, error: '', stopped: false, result: null, ms: 0 };

function read<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function write(storage: Storage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // Storage is full or blocked.
  }
}

/** `crypto.randomUUID` needs https; panels on a local network may not have it. */
function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** "Query 3": the lowest number no other tab uses. */
export function nextTitle(titles: string[]): string {
  const used = new Set(titles);
  let n = 1;
  while (used.has(`Query ${n}`)) n++;
  return `Query ${n}`;
}

/**
 * The open tabs, their results and the saved queries.
 *
 * Tabs and saved queries are kept in this browser, per server (IDs mean
 * something else on another server). Results stay in memory, so they are
 * still there after a visit to an entity's page.
 */
@Injectable({ providedIn: 'root' })
export class QueryWorkspace {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);
  private server: string | null = null;
  private readonly aborts = new Map<string, AbortController>();

  readonly tabs = signal<QueryTab[]>([]);
  readonly activeId = signal('');
  readonly active = computed(() => this.tabs().find((t) => t.id === this.activeId()) ?? this.tabs()[0]);
  readonly saved = signal<SavedQuery[]>([]);
  private readonly runs = signal<Record<string, Run>>({});
  readonly run = computed(() => this.runs()[this.activeId()] ?? IDLE);

  constructor() {
    // Another window saved or deleted a query.
    addEventListener('storage', (e) => {
      if (e.key === this.savedKey()) this.saved.set(this.readSaved());
    });
  }

  /** Loads what is stored for the current server; does nothing the second time. */
  open(): void {
    if (this.server === this.settings.server()) return;
    for (const a of this.aborts.values()) a.abort();
    this.server = this.settings.server();
    this.runs.set({});
    this.saved.set(this.readSaved());
    // Each window has its own tabs; a new window starts with the latest ones.
    type Stored = { tabs: QueryTab[]; active: string };
    const stored = read<Stored>(sessionStorage, this.tabsKey()) ?? read<Stored>(localStorage, this.tabsKey());
    const tabs = Array.isArray(stored?.tabs) ? stored.tabs.filter((t) => t?.id && typeof t.text === 'string') : [];
    this.tabs.set(tabs);
    this.activeId.set(tabs.find((t) => t.id === stored?.active)?.id ?? tabs[0]?.id ?? '');
    if (!tabs.length) this.add();
  }

  runOf(id: string): Run {
    return this.runs()[id] ?? IDLE;
  }

  // Tabs

  add(tab: Partial<QueryTab> = {}): QueryTab {
    const t: QueryTab = { title: nextTitle(this.tabs().map((x) => x.title)), text: '', ...tab, id: newId() };
    this.tabs.update((all) => [...all, t]);
    this.activate(t.id);
    return t;
  }

  /** Opens a text: in its tab if it has one, in the current tab if that is empty, else in a new one. */
  openText(text: string, extra: Partial<QueryTab> = {}): void {
    const same = this.tabs().find((t) => (extra.saved ? t.saved === extra.saved : t.text === text));
    if (same) {
      this.activate(same.id);
      return;
    }
    const current = this.active();
    if (current && !current.text.trim() && !current.saved) this.patch(current.id, { question: undefined, ...extra, text });
    else this.add({ ...extra, text });
  }

  activate(id: string): void {
    this.activeId.set(id);
    this.store();
  }

  patch(id: string, change: Partial<QueryTab>): void {
    this.tabs.update((all) => all.map((t) => (t.id === id ? { ...t, ...change } : t)));
    this.store();
  }

  /** Closes a tab and returns what puts it back. */
  close(id: string): () => void {
    const index = this.tabs().findIndex((t) => t.id === id);
    const tab = this.tabs()[index];
    if (!tab) return () => {};
    this.stop(id);
    const run = this.runOf(id);
    this.tabs.update((all) => all.filter((t) => t.id !== id));
    this.runs.update(({ [id]: _, ...rest }) => rest);
    if (!this.tabs().length) this.add();
    else if (this.activeId() === id) this.activeId.set(this.tabs()[Math.min(index, this.tabs().length - 1)].id);
    this.store();
    return () => {
      this.tabs.update((all) => [...all.slice(0, index), tab, ...all.slice(index)]);
      this.setRun(id, { ...run, busy: false });
      this.activate(id);
    };
  }

  // Saved queries

  savedOf(tab: QueryTab | undefined): SavedQuery | undefined {
    return tab?.saved ? this.saved().find((s) => s.id === tab.saved) : undefined;
  }

  /** The tab's text differs from the query it was saved as. */
  changed(tab: QueryTab): boolean {
    const s = this.savedOf(tab);
    return !!s && s.text !== tab.text;
  }

  /** Saves a tab: over its saved query, or as a new one when `name` is given. False: storage refused. */
  save(tab: QueryTab, name?: string): boolean {
    const id = name === undefined && this.savedOf(tab) ? tab.saved! : newId();
    const title = name?.trim() || this.savedOf(tab)?.name || tab.title;
    const query: SavedQuery = {
      id, name: title, text: tab.text, updated: new Date().toISOString(),
      spec: tab.text === tab.built ? tab.spec : undefined, question: tab.question,
    };
    if (!this.updateSaved((all) => [query, ...all.filter((s) => s.id !== id)])) return false;
    this.patch(tab.id, { saved: id, title });
    return true;
  }

  openSaved(s: SavedQuery): void {
    this.openText(s.text, { title: s.name, saved: s.id, spec: s.spec, built: s.spec ? s.text : undefined, question: s.question });
  }

  /** Renames a tab, and its saved query with it. */
  rename(tab: QueryTab, title: string): void {
    const name = title.trim();
    if (!name || name === tab.title) return;
    this.patch(tab.id, { title: name });
    if (tab.saved) this.renameSaved(tab.saved, name);
  }

  renameSaved(id: string, title: string): void {
    const name = title.trim();
    if (!name) return;
    this.updateSaved((all) => all.map((s) => (s.id === id ? { ...s, name } : s)));
    for (const t of this.tabs()) if (t.saved === id) this.patch(t.id, { title: name });
  }

  /** Deletes a saved query (open tabs keep their text) and returns what puts it back. */
  deleteSaved(s: SavedQuery): () => void {
    this.updateSaved((all) => all.filter((x) => x.id !== s.id));
    return () => void this.updateSaved((all) => [s, ...all.filter((x) => x.id !== s.id)]);
  }

  // Running

  async start(tab: QueryTab): Promise<void> {
    if (!tab.text.trim() || this.runOf(tab.id).busy) return;
    const abort = new AbortController();
    this.aborts.set(tab.id, abort);
    this.setRun(tab.id, { ...IDLE, busy: true, started: Date.now() });
    const started = performance.now();
    let run: Run;
    try {
      const result = await this.api.sparql(tab.text, abort.signal);
      run = { ...IDLE, result, ms: Math.round(performance.now() - started) };
    } catch (e) {
      run = abort.signal.aborted ? { ...IDLE, stopped: true } : { ...IDLE, error: e instanceof ApiError ? e.message : String(e) };
    }
    // The tab may have been closed, or the server changed, meanwhile.
    if (this.aborts.get(tab.id) !== abort) return;
    this.aborts.delete(tab.id);
    if (this.tabs().some((t) => t.id === tab.id)) this.setRun(tab.id, run);
  }

  stop(id: string): void {
    this.aborts.get(id)?.abort();
  }

  clearRun(id: string): void {
    this.setRun(id, IDLE);
  }

  private setRun(id: string, run: Run): void {
    this.runs.update((all) => ({ ...all, [id]: run }));
  }

  private tabsKey(): string {
    return `olobase-query-tabs:${this.server}`;
  }

  private savedKey(): string {
    return `olobase-queries:${this.server}`;
  }

  private store(): void {
    const value = { tabs: this.tabs(), active: this.activeId() };
    write(sessionStorage, this.tabsKey(), value);
    write(localStorage, this.tabsKey(), value);
  }

  private readSaved(): SavedQuery[] {
    const all = read<SavedQuery[]>(localStorage, this.savedKey());
    return Array.isArray(all) ? all.filter((s) => s?.id && typeof s.text === 'string') : [];
  }

  /** Reads before writing: another window may have saved something. */
  private updateSaved(change: (all: SavedQuery[]) => SavedQuery[]): boolean {
    const next = change(this.readSaved());
    if (!write(localStorage, this.savedKey(), next)) return false;
    this.saved.set(next);
    return true;
  }
}
