import { Location } from '@angular/common';
import { Component, DestroyRef, Directive, ElementRef, afterNextRender, computed, inject, resource, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AiAccess } from '../core/ai';
import { Api } from '../core/api';
import { Feedback } from '../core/feedback';
import { Preferences } from '../core/preferences';
import { Settings, effectiveTheme } from '../core/settings';
import { AiHelp } from './ai-help';
import { AiPanel } from './ai-panel';
import { BuilderSpec, buildQuery, emptySpec, isEmpty } from './builder';
import { readQuery } from './builder-read';
import { BuilderPanel } from './builder-panel';
import { Model } from './model';
import { ResultsView } from './results-view';
import { RunningView } from './running-view';
import { SparqlEditor } from './sparql-editor';
import { QueryTab, QueryWorkspace, SavedQuery } from './workspace';

const EXAMPLES: { title: string; about: string; query: string }[] = [
  {
    title: 'Items with their labels',
    about: 'Every item and its labels, in all languages.',
    query: 'SELECT ?item ?label WHERE {\n  ?item a ob:Item ;\n        rdfs:label ?label .\n}\nLIMIT 20\n',
  },
  {
    title: 'Properties and their datatypes',
    about: 'What can be stated, and the kind of value it takes.',
    query: 'SELECT ?property ?label ?datatype WHERE {\n  ?property a ob:Property ;\n            ob:datatype ?datatype .\n  OPTIONAL { ?property rdfs:label ?label }\n}\nORDER BY ?property\n',
  },
  {
    title: 'Statements with their rank',
    about: 'Goes through the statement nodes, where ranks, qualifiers and references are.',
    query: 'SELECT ?item ?property ?value ?rank WHERE {\n  ?item ?p ?statement .\n  ?statement a ob:Statement ;\n             ob:property ?property ;\n             ob:rank ?rank .\n  OPTIONAL { ?statement ?v ?value . FILTER(STRSTARTS(STR(?v), STR(obv:))) }\n}\nLIMIT 20\n',
  },
  {
    title: 'Count entities by kind',
    about: 'How many items, properties and schemas there are.',
    query: 'SELECT ?kind (COUNT(?e) AS ?count) WHERE {\n  ?e a ?kind .\n  VALUES ?kind { ob:Item ob:Property ob:Schema }\n}\nGROUP BY ?kind\n',
  },
];

type Drawer = '' | 'ai' | 'builder' | 'saved' | 'examples' | 'help';

const SPLIT_KEY = 'olobase-query-split';

/** Puts the cursor in a field as soon as it appears. */
@Directive({ selector: 'input[obFocus]' })
export class FocusOnShow {
  constructor() {
    const input = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    afterNextRender(() => {
      input.focus();
      input.select();
    });
  }
}

/** `/query`: a full-window workbench for SPARQL. `?q=` opens a query in a tab and runs it. */
@Component({
  selector: 'ob-query-page',
  imports: [RouterLink, SparqlEditor, AiPanel, BuilderPanel, ResultsView, RunningView, FocusOnShow],
  templateUrl: './query-page.html',
  styleUrl: './query-page.css',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class QueryPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly settings = inject(Settings);
  protected readonly feedback = inject(Feedback);
  protected readonly work = inject(QueryWorkspace);
  protected readonly ai = inject(AiHelp);
  protected readonly access = inject(AiAccess);
  private readonly preferences = inject(Preferences);
  private readonly editor = viewChild.required(SparqlEditor);
  private readonly panes = viewChild.required<ElementRef<HTMLElement>>('panes');
  private readonly saveDialog = viewChild.required<ElementRef<HTMLDialogElement>>('saveDialog');

  protected readonly examples = EXAMPLES;
  protected readonly mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl+';
  protected readonly tab = this.work.active;
  protected readonly run = this.work.run;
  protected readonly drawer = signal<Drawer>('');
  protected readonly renaming = signal('');
  protected readonly renamingSaved = signal('');
  protected readonly savedFilter = signal('');
  protected readonly toast = signal<{ text: string; undo?: () => void } | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  /** The editor's share of the height, in percent, when there are results. */
  protected readonly split = signal(readSplit());
  protected readonly showKeys = signal(readKeys());

  protected readonly dark = computed(() => effectiveTheme(this.settings.theme()) === 'dark');
  protected readonly prefixes = resource({ loader: () => this.api.sparqlPrefixes() });
  protected readonly prefixList = computed(() => (this.prefixes.hasValue() ? this.prefixes.value().prefixes : []));
  protected readonly modelData = resource({ loader: () => this.api.sparqlModel() });
  protected readonly model = computed(() => (this.modelData.hasValue() ? new Model(this.modelData.value()) : null));

  protected readonly hasOutput = computed(() => {
    const r = this.run();
    return r.busy || r.stopped || !!r.error || !!r.result;
  });
  protected readonly spec = computed(() => this.fromText() ?? this.tab()?.spec ?? emptySpec());
  /** The text is not what the builder wrote: changing the form would replace someone's work. */
  protected readonly byHand = computed(() => {
    const t = this.tab();
    return !!t?.text.trim() && t.text !== t.built;
  });
  /** The form for a query the builder did not write, if the form can show all of it. */
  protected readonly fromText = computed(() => {
    const model = this.model();
    return model && this.byHand() ? readQuery(this.tab().text, model, this.prefixList()) : null;
  });
  protected readonly savedShown = computed(() => {
    const words = this.savedFilter().trim().toLocaleLowerCase();
    return this.work.saved().filter((s) => !words || `${s.name}\n${s.question ?? ''}\n${s.text}`.toLocaleLowerCase().includes(words));
  });

  protected readonly drawerTitles = { ai: 'Ask AI', builder: 'Query builder', saved: 'Saved queries', examples: 'Examples', help: 'Help' };

  constructor() {
    this.work.open();
    // The admin may have added one since the last visit.
    this.access.refresh();
    const q = inject(ActivatedRoute).snapshot.queryParamMap.get('q');
    if (q?.trim()) {
      this.work.openText(q);
      void this.work.start(this.tab());
      // The tab holds the query from here on.
      void this.router.navigate([], { queryParams: {}, replaceUrl: true });
    }
    inject(DestroyRef).onDestroy(() => clearTimeout(this.toastTimer));
  }

  protected toggle(drawer: Drawer): void {
    this.drawer.update((d) => (d === drawer ? '' : drawer));
  }

  /** Next to the engine's error message. */
  protected fixWithAi(error: string): void {
    this.drawer.set('ai');
    if (this.settings.canWrite() && this.ai.agreed() && this.access.ready()) void this.ai.fix(this.tab(), error, this.ai.current()?.question);
  }

  protected toggleKeys(): void {
    this.showKeys.update((on) => !on);
    try {
      localStorage.setItem(KEYS_KEY, String(this.showKeys()));
    } catch {
      // Only a convenience.
    }
  }

  protected toggleTheme(): void {
    this.preferences.setTheme(this.dark() ? 'light' : 'dark');
  }

  protected onKey(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!this.saveDialog().nativeElement.open) this.save();
    }
  }

  // Tabs

  protected newTab(): void {
    this.work.add();
    this.editor().focus();
  }

  protected closeTab(t: QueryTab): void {
    this.ai.stop(t.id);
    const undo = this.work.close(t.id);
    if (t.text.trim() && (!t.saved || this.work.changed(t) || !this.work.savedOf(t))) this.say(`Closed “${t.title}”.`, undo);
  }

  protected tabKey(e: KeyboardEvent, t: QueryTab): void {
    const tabs = this.work.tabs();
    const i = tabs.indexOf(t);
    let to: number;
    if (e.key === 'ArrowRight') to = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') to = (i + tabs.length - 1) % tabs.length;
    else if (e.key === 'F2') {
      e.preventDefault();
      this.renaming.set(t.id);
      return;
    } else if (e.key === 'Delete') {
      this.closeTab(t);
      return;
    } else return;
    e.preventDefault();
    this.work.activate(tabs[to].id);
    document.getElementById(`tab-${tabs[to].id}`)?.focus();
  }

  protected endRename(t: QueryTab, title: string): void {
    if (this.renaming() !== t.id) return;
    this.renaming.set('');
    this.work.rename(t, title);
  }

  // Text

  protected edited(text: string): void {
    const t = this.tab();
    // An emptied tab starts over.
    if (t.text !== text) this.work.patch(t.id, text.trim() ? { text } : { text, question: undefined });
  }

  protected build(spec: BuilderSpec): void {
    const model = this.model();
    if (!model) return;
    const text = isEmpty(spec) ? '' : buildQuery(spec, model);
    this.work.patch(this.tab().id, { spec, text, built: text, question: undefined });
  }

  protected buildInNewTab(): void {
    this.work.add();
  }

  protected openExample(e: { title: string; query: string }): void {
    this.work.openText(e.query, { title: e.title });
    this.editor().focus();
  }

  protected async copyLink(): Promise<void> {
    const text = this.tab().text;
    if (!text.trim()) {
      this.say('The query is empty.');
      return;
    }
    const url = this.router.serializeUrl(this.router.createUrlTree(['/query'], { queryParams: { q: text } }));
    const link = location.origin + this.location.prepareExternalUrl(url);
    try {
      await navigator.clipboard.writeText(link);
      this.say(link.length > 8000 ? 'Link copied. It is very long; some servers refuse such addresses.' : 'Link copied. Opening it runs the query.');
    } catch {
      // No clipboard without https: put the link in the address bar instead.
      this.location.replaceState(url);
      this.say('The link is in the address bar now; copy it from there.');
    }
  }

  // Saving

  protected save(): void {
    const t = this.tab();
    if (!t.text.trim()) this.say('The query is empty.');
    else if (this.work.savedOf(t)) this.saved(this.work.save(t), t.title);
    else this.saveAs();
  }

  protected saveAs(): void {
    const dialog = this.saveDialog().nativeElement;
    const input = dialog.querySelector('input')!;
    input.value = this.tab().title;
    dialog.showModal();
    input.select();
  }

  protected saveNamed(name: string): void {
    if (!name.trim()) return;
    this.saveDialog().nativeElement.close();
    this.saved(this.work.save(this.tab(), name), name.trim());
  }

  private saved(ok: boolean, name: string): void {
    this.say(ok ? `Saved “${name}” in this browser.` : 'Not saved: the browser refused to store it (storage full or blocked).');
  }

  protected deleteSaved(s: SavedQuery): void {
    this.say(`Deleted “${s.name}”.`, this.work.deleteSaved(s));
  }

  protected endRenameSaved(s: SavedQuery, name: string): void {
    if (this.renamingSaved() !== s.id) return;
    this.renamingSaved.set('');
    if (name.trim() !== s.name) this.work.renameSaved(s.id, name);
  }

  protected when(iso: string): string {
    return new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  }

  protected say(text: string, undo?: () => void): void {
    clearTimeout(this.toastTimer);
    this.toast.set({ text, undo });
    this.toastTimer = setTimeout(() => this.toast.set(null), undo ? 10_000 : 4_000);
  }

  protected undo(): void {
    this.toast()?.undo?.();
    this.toast.set(null);
  }

  // The line between the editor and the results

  protected drag(e: PointerEvent): void {
    const bar = e.currentTarget as HTMLElement;
    if (!bar.hasPointerCapture(e.pointerId)) return;
    const box = this.panes().nativeElement.getBoundingClientRect();
    this.setSplit(((e.clientY - box.top) / box.height) * 100);
  }

  protected splitKey(e: KeyboardEvent): void {
    const step = e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0;
    if (!step) return;
    e.preventDefault();
    this.setSplit(this.split() + step);
  }

  private setSplit(percent: number): void {
    const p = Math.round(Math.min(85, Math.max(15, percent)));
    this.split.set(p);
    try {
      localStorage.setItem(SPLIT_KEY, String(p));
    } catch {
      // Only a convenience.
    }
  }
}

const KEYS_KEY = 'olobase-query-keys';

function readKeys(): boolean {
  try {
    return localStorage.getItem(KEYS_KEY) !== 'false';
  } catch {
    return true;
  }
}

function readSplit(): number {
  try {
    const p = Number(localStorage.getItem(SPLIT_KEY));
    return p >= 15 && p <= 85 ? p : 50;
  } catch {
    return 50;
  }
}
