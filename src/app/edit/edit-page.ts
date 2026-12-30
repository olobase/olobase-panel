import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { Api, ApiError } from '../core/api';
import { langChain, pick, snakText } from '../core/format';
import { Conflict, Datatype, Entity, EntityKind, Rank, Snak, SnakMap, Statement, Violation } from '../core/models';
import { PageContext } from '../core/page-context';
import { Properties } from '../core/properties';
import { Settings } from '../core/settings';
import { Help } from '../help/help';
import { EntityTabs } from '../pages/entity-tabs';
import { FieldErrors, checkDraft, fieldOfPath, isBlank } from './checks';
import { Side, describe, resolve } from './conflicts';
import { ReferenceSuggestions, quickSources } from './reference-suggestions';
import { SchemaEditor } from './schema-editor';
import { FormSchema, applicable, expectations, expectedLanguages, itemValues, qualifierFields, targets, toFormSchema, typeProperty } from './schema-form';
import { PropertyAdd } from './property-add';
import { SnakMapEditor } from './snak-map';
import { ValueInput, emptyValue } from './value-input';

const DATATYPES: Datatype[] = [
  'item', 'property', 'string', 'text', 'external_id', 'url', 'quantity', 'time', 'globe_coordinate',
];
const KINDS: EntityKind[] = ['item', 'property', 'schema'];

/** One language's terms, as edited in the table. Aliases are one per line. */
interface TermRow {
  lang: string;
  label: string;
  description: string;
  aliases: string;
}

/** What a failed save left to show. */
interface Failure {
  message: string;
  violations?: Violation[];
  /** 409 after someone else saved: their revision. */
  currentRev?: number;
  /** 409 that could not be merged: the parts both sides changed. */
  conflicts?: Conflict[];
  /** The server's merge so far, with our side in each conflict. */
  merged?: Record<string, unknown>;
  /** 409 on delete: who still links here. */
  linkedFrom?: string[];
}

/**
 * `/entity/:id/edit` and `/new/:kind`: edits an entity's document. The form
 * covers terms, property settings and main values; Source shows the whole
 * document as JSON for everything else (qualifiers, references, schema fields).
 */
@Component({
  selector: 'ob-edit-page',
  imports: [FormsModule, RouterLink, EntityTabs, ValueInput, PropertyAdd, SnakMapEditor, SchemaEditor, Help],
  templateUrl: './edit-page.html',
  styleUrl: './edit-page.css',
})
export class EditPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly settings = inject(Settings);
  protected readonly properties = inject(Properties);
  private readonly referenceSuggestions = inject(ReferenceSuggestions);

  /** Set when editing. */
  readonly id = input<string>();
  /** Set when creating. */
  readonly kind = input<string>();

  protected readonly datatypes = DATATYPES;
  protected readonly ranks: Rank[] = ['preferred', 'normal', 'deprecated'];

  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly saving = signal(false);
  protected readonly failure = signal<Failure | null>(null);
  protected readonly mode = signal<'form' | 'source'>('form');
  protected readonly sourceText = signal('');
  /** Problems by field, shown next to the fields. */
  protected readonly errors = signal<FieldErrors>({});
  /** What the server's `/validate` says about the current draft, while editing. */
  protected readonly findings = signal<{ errors: Violation[]; warnings: Violation[] } | null>(null);
  private checkTimer?: ReturnType<typeof setTimeout>;
  private checkSeq = 0;
  /** After the first attempt to save, fields are checked while typing. */
  private submitted = false;

  // The document being edited.
  protected readonly entityKind = signal<EntityKind>('item');
  protected readonly baseRev = signal<number | null>(null);
  protected readonly terms = signal<TermRow[]>([]);
  protected readonly statements = signal<Record<string, Statement[]>>({});
  protected datatype: Datatype | '' = '';
  protected key = '';
  protected formatterUrl = '';
  protected equivalentIri = '';
  protected appliesTo = '';
  protected fields = '';
  protected includeSubtypes = false;
  protected languages: string[] = [];
  protected comment = '';
  /** Labels of the entities the document points to, by ID (for the pickers). */
  protected readonly labels = signal<Record<string, string>>({});
  /** Everything in the loaded document the form does not show, kept as it is. */
  private rest: Record<string, unknown> = {};

  protected newLang = '';
  protected deleteComment = '';

  protected readonly creating = computed(() => !this.id());
  protected readonly title = computed(() => {
    const chain = langChain(this.settings.lang());
    const row = chain.map((l) => this.terms().find((t) => t.lang === l && t.label.trim())).find(Boolean);
    return row?.label ?? this.id() ?? '';
  });
  /** Every schema, for items: they say which fields the form shows. */
  protected readonly schemas = signal<FormSchema[]>([]);
  /** The schemas that apply to the item, from its type statements. */
  protected readonly applicableSchemas = computed(() =>
    this.entityKind() === 'item' ? applicable(this.schemas(), this.statements(), this.supertypes()) : [],
  );
  /** What the types used here are subtypes of; asked for when a schema includes subtypes. */
  private readonly supertypes = signal<Record<string, string[]>>({});
  /** Languages the applicable schemas expect a label in. */
  protected readonly expectedLangs = computed(() => expectedLanguages(this.applicableSchemas()));
  /** What the applicable schemas expect, by property key, in form order. */
  protected readonly expected = computed(() => expectations(this.applicableSchemas()));
  /** The type property, e.g. `instance_of`; known once a schema is loaded. */
  protected readonly typeKey = computed(() => typeProperty(this.schemas()));
  private readonly usedInReferences = signal<string[]>([]);
  /** What a reference offers with one click. */
  protected readonly quickSources = computed(() => quickSources(this.usedInReferences(), this.properties.all()));
  /** For the schema editor: a property's label by key. */
  protected readonly labelFn = (p: string) => this.propertyLabel(p);
  /** Properties already given an empty slot from a schema (not again after removal). */
  private seeded = new Set<string>();
  /** Languages already given a row from a schema. */
  private seededLangs = new Set<string>();

  /** The type first, then schema fields in schema order, then the rest. */
  protected readonly statementKeys = computed(() => {
    const present = Object.keys(this.statements());
    const t = this.typeKey();
    const first = [...(t ? [t] : []), ...this.expected().keys()].filter((p, i, all) => present.includes(p) && all.indexOf(p) === i);
    return [...first, ...present.filter((p) => !first.includes(p))];
  });

  constructor() {
    inject(PageContext).provide(() => {
      const { errors = [], warnings = [] } = this.findings() ?? {};
      const failure = this.failure();
      const notes = [
        ...Object.values(this.errors()),
        ...(failure ? [failure.message, ...(failure.violations ?? []).map((v) => v.message)] : []),
        ...errors.map((v) => `The server will refuse this: ${this.named(v.message)}`),
        ...warnings.map((v) => `Suggestion of a schema: ${this.named(v.message)}`),
      ];
      try {
        const document = this.mode() === 'source' ? JSON.parse(this.sourceText()) : this.document();
        return { document: { id: this.id() ?? '(new, gets its ID when it is saved)', ...document }, notes };
      } catch {
        // Not a document at the moment; the messages say why.
        return { notes };
      }
    });
    // A schema applies (on load, or after choosing a type): give each of its
    // fields an empty value to fill in. Empty values are not saved.
    effect(() => {
      const fields = [...this.expected().keys()];
      untracked(() => {
        for (const p of fields) {
          if (this.seeded.has(p)) continue;
          this.seeded.add(p);
          if (!this.statements()[p]?.length) this.addValue(p);
          else this.statements.update((all) => ({ ...all, [p]: all[p].map((st) => this.withSlots(p, st)) }));
        }
      });
    });
    // A row for each language the schemas expect; empty rows are not saved.
    effect(() => {
      const langs = this.expectedLangs();
      untracked(() => {
        const has = new Set(this.terms().map((t) => t.lang.toLowerCase()));
        const missing = langs.filter((l) => !this.seededLangs.has(l) && !has.has(l.toLowerCase()));
        langs.forEach((l) => this.seededLangs.add(l));
        if (missing.length) {
          this.terms.update((rows) => [...rows, ...missing.map((lang) => ({ lang, label: '', description: '', aliases: '' }))]);
        }
      });
    });
    effect(() => {
      const key = this.typeKey();
      if (this.entityKind() !== 'item' || !key || !this.schemas().some((s) => s.includeSubtypes)) return;
      const types = itemValues(this.statements()[key]).filter((t) => /^E[1-9]\d*$/.test(t));
      untracked(() => void this.loadSupertypes(types.filter((t) => !(t in this.supertypes()))));
    });
    effect(() => {
      const id = this.id();
      const kind = this.kind();
      this.settings.lang();
      void this.load(id, kind);
    });
  }

  // ---- loading -----------------------------------------------------------

  private async load(id: string | undefined, kind: string | undefined): Promise<void> {
    this.loading.set(true);
    this.loadError.set('');
    this.failure.set(null);
    this.errors.set({});
    this.submitted = false;
    this.mode.set('form');
    try {
      await this.properties.ensure();
      this.seeded = new Set();
      this.seededLangs = new Set();
      this.supertypes.set({});
      void this.loadSchemas();
      void this.referenceSuggestions.used().then((ids) => this.usedInReferences.set(ids));
      if (id) {
        // The document as stored: with `lang` the server would leave out the
        // other languages' terms, and saving would then delete them. Labels
        // for the pickers come from a second request.
        const [e, named] = await Promise.all([
          this.api.entity(id),
          this.api.entity(id, { resolve_labels: true, lang: this.settings.lang() }),
        ]);
        this.fill({ ...e, referenced_labels: named.referenced_labels });
      } else {
        const k = KINDS.includes(kind as EntityKind) ? (kind as EntityKind) : 'item';
        this.fill({ id: '', rev: 0, kind: k, ...(k === 'property' ? { datatype: 'string' } : {}) } as Entity);
        this.terms.set([{ lang: this.settings.lang(), label: '', description: '', aliases: '' }]);
      }
    } catch (e) {
      this.loadError.set(e instanceof ApiError ? e.message : String(e));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadSchemas(): Promise<void> {
    try {
      const page = await this.api.list({ kind: 'schema', limit: 200 });
      const docs = await Promise.all(
        page.entities.map((e) => this.api.entity(e.id, { resolve_labels: true, lang: this.settings.lang() })),
      );
      const chain = langChain(this.settings.lang());
      this.schemas.set(docs.map((d) => toFormSchema(d, pick(d.labels, chain)?.value ?? d.key ?? d.id)));
      // Type labels for the type picker and the type values.
      const named = Object.fromEntries(
        docs.flatMap((d) => Object.entries(d.referenced_labels ?? {}).map(([k, t]) => [k, t.value])),
      );
      // Target types are not among a schema's referenced labels: fetch those.
      const targets = new Set(
        docs.flatMap((d) => (d.fields ?? []).flatMap((f) => Object.values(f.target ?? {}).flat())),
      );
      const unnamed = [...targets].filter((t) => !(t in named));
      const found = await Promise.all(unnamed.map((t) => this.api.entity(t).catch(() => undefined)));
      found.forEach((e, i) => {
        const l = e && pick(e.labels, chain)?.value;
        if (l) named[unnamed[i]] = l;
      });
      this.labels.update((l) => ({ ...named, ...l }));
    } catch {
      this.schemas.set([]);
    }
  }

  private async loadSupertypes(types: string[]): Promise<void> {
    if (!types.length) return;
    try {
      const { supertypes } = await this.api.supertypes(types);
      // Types without any are not in the answer: remember that, too.
      this.supertypes.update((s) => ({ ...s, ...Object.fromEntries(types.map((t) => [t, supertypes[t] ?? []])) }));
    } catch {
      // The fields of a supertype's schema do not show; the server still checks.
    }
  }

  /** New item: start from a schema, by setting the type it applies to. */
  protected chooseSchema(id: string): void {
    const s = this.schemas().find((x) => x.id === id);
    const [typeKey, types] = Object.entries(s?.appliesTo ?? {})[0] ?? [];
    if (!typeKey || !types?.length) return;
    if (itemValues(this.statements()[typeKey]).includes(types[0])) return;
    this.seeded.add(typeKey);
    this.statements.update((all) => ({
      ...all,
      [typeKey]: [...(all[typeKey] ?? []).filter((x) => x.value.type !== 'item' || x.value.value), { rank: 'normal', value: { type: 'item', value: types[0] } }],
    }));
  }

  /** "required · one value · Event" for a property the schemas expect. */
  protected expectation(p: string) {
    return this.expected().get(p);
  }

  /** A required field still without a value. */
  protected missing(p: string): boolean {
    return !!this.expected().get(p)?.required && (this.statements()[p] ?? []).every((s) => isBlank(s.value) || s.rank === 'deprecated');
  }

  /** Puts a document into the form. */
  private fill(e: Entity): void {
    const {
      id: _id, rev, kind, labels = {}, descriptions = {}, aliases = {}, statements = {},
      datatype, key, formatter_url, equivalent_iri, applies_to, include_subtypes, languages, fields,
      referenced_labels, warnings: _w, ...rest
    } = e as Entity & Record<string, unknown>;
    this.rest = rest;
    this.entityKind.set(kind);
    this.baseRev.set(rev || null);
    const langs = [...new Set([...Object.keys(labels), ...Object.keys(descriptions), ...Object.keys(aliases)])].sort();
    this.terms.set(
      langs.map((lang) => ({
        lang,
        label: labels[lang] ?? '',
        description: descriptions[lang] ?? '',
        aliases: (aliases[lang] ?? []).join('\n'),
      })),
    );
    this.statements.set(structuredClone(statements));
    this.findings.set(null);
    this.serverCheck();
    this.datatype = datatype ?? '';
    this.key = key ?? '';
    this.formatterUrl = formatter_url ?? '';
    this.equivalentIri = equivalent_iri ?? '';
    this.appliesTo = applies_to ? JSON.stringify(applies_to, null, 2) : '';
    this.includeSubtypes = !!include_subtypes;
    this.languages = languages ?? [];
    this.fields = fields ? JSON.stringify(fields, null, 2) : '';
    if (referenced_labels) {
      this.labels.set(Object.fromEntries(Object.entries(referenced_labels).map(([k, t]) => [k, t.value])));
    }
  }

  // ---- the document ------------------------------------------------------

  /** The document as the form describes it. Throws on JSON that does not parse. */
  private document(): Record<string, unknown> {
    const doc: Record<string, unknown> = { ...this.rest, kind: this.entityKind() };
    const labels: Record<string, string> = {};
    const descriptions: Record<string, string> = {};
    const aliases: Record<string, string[]> = {};
    for (const t of this.terms()) {
      const lang = t.lang.trim();
      if (!lang) continue;
      if (t.label.trim()) labels[lang] = t.label.trim();
      if (t.description.trim()) descriptions[lang] = t.description.trim();
      const a = t.aliases.split('\n').map((s) => s.trim()).filter(Boolean);
      if (a.length) aliases[lang] = a;
    }
    if (Object.keys(labels).length) doc['labels'] = labels;
    if (Object.keys(descriptions).length) doc['descriptions'] = descriptions;
    if (Object.keys(aliases).length) doc['aliases'] = aliases;

    const statements: Record<string, Statement[]> = {};
    for (const [p, list] of Object.entries(this.statements())) {
      const kept = list.filter((s) => !isBlank(s.value)).map(tidy);
      if (kept.length) statements[p] = kept;
    }
    if (Object.keys(statements).length) doc['statements'] = statements;

    const kind = this.entityKind();
    if (kind === 'property') {
      if (this.datatype) doc['datatype'] = this.datatype;
      if (this.datatype === 'external_id') {
        if (this.formatterUrl.trim()) doc['formatter_url'] = this.formatterUrl.trim();
        if (this.equivalentIri.trim()) doc['equivalent_iri'] = this.equivalentIri.trim();
      }
    }
    if ((kind === 'property' || kind === 'schema') && this.key.trim()) doc['key'] = this.key.trim();
    if (kind === 'schema') {
      if (this.appliesTo.trim()) doc['applies_to'] = parseJson(this.appliesTo, 'Applies to');
      if (this.includeSubtypes) doc['include_subtypes'] = true;
      if (this.languages.length) doc['languages'] = this.languages;
      if (this.fields.trim()) doc['fields'] = parseJson(this.fields, 'Fields');
    }
    return doc;
  }

  // ---- modes -------------------------------------------------------------

  protected toSource(): void {
    try {
      this.sourceText.set(JSON.stringify(this.document(), null, 2));
      this.failure.set(null);
      this.mode.set('source');
    } catch (e) {
      this.failure.set({ message: String((e as Error).message ?? e) });
    }
  }

  protected toForm(): void {
    try {
      const doc = JSON.parse(this.sourceText()) as Entity;
      if (doc.kind !== this.entityKind()) throw new Error(`The kind cannot change here (it is “${this.entityKind()}”).`);
      const labels = this.labels();
      // The source leaves out what is empty: offer the schemas' fields again.
      this.seeded = new Set();
      this.seededLangs = new Set();
      this.fill({ ...doc, id: this.id() ?? '', rev: this.baseRev() ?? 0 });
      this.labels.set(labels);
      this.failure.set(null);
      this.mode.set('form');
    } catch (e) {
      this.failure.set({ message: `Source: ${(e as Error).message ?? e}` });
    }
  }

  // ---- terms -------------------------------------------------------------

  protected setTerm(i: number, field: keyof TermRow, value: string): void {
    this.terms.update((rows) => rows.map((r, j) => (j === i ? { ...r, [field]: value } : r)));
  }

  protected addLanguage(): void {
    const lang = this.newLang.trim();
    if (!lang) return;
    if (!this.terms().some((t) => t.lang === lang)) {
      this.terms.update((rows) => [...rows, { lang, label: '', description: '', aliases: '' }]);
    }
    this.newLang = '';
  }

  protected removeLanguage(i: number): void {
    this.terms.update((rows) => rows.filter((_, j) => j !== i));
  }

  // ---- statements --------------------------------------------------------

  /** The datatype of a property used in the document, from the catalog or its values. */
  protected datatypeOf(property: string): Datatype {
    const known = this.properties.find(property)?.datatype;
    if (known) return known;
    const typed = this.statements()[property]?.map((s) => s.value.type).find((t) => t !== 'somevalue' && t !== 'novalue');
    return (typed as Datatype | undefined) ?? this.pendingTypes[property] ?? 'string';
  }

  /** Datatypes chosen for properties that do not exist yet. */
  private pendingTypes: Record<string, Datatype> = {};

  protected propertyLabel(property: string): string {
    const p = this.properties.find(property);
    // A new property gets its label from the key when saved: birth_place → "birth place".
    return p?.label?.value ?? property.replaceAll('_', ' ');
  }

  /** What the property is for, as its own page says. */
  protected propertyDescription(property: string): string | undefined {
    return this.properties.find(property)?.description?.value;
  }

  protected isNew(property: string): boolean {
    return !this.properties.find(property);
  }

  protected setSnak(property: string, i: number, snak: Snak): void {
    this.updateStatement(property, i, (s) => ({ ...s, value: snak }));
  }

  protected setRank(property: string, i: number, rank: Rank): void {
    this.updateStatement(property, i, (s) => ({ ...s, rank }));
  }

  private updateStatement(property: string, i: number, f: (s: Statement) => Statement): void {
    this.statements.update((all) => ({ ...all, [property]: all[property].map((s, j) => (j === i ? f(s) : s)) }));
  }

  protected addValue(property: string): void {
    const value = emptyValue(this.datatypeOf(property), this.settings.lang());
    const st = this.withSlots(property, { rank: 'normal', value });
    this.statements.update((all) => ({ ...all, [property]: [...(all[property] ?? []), st] }));
  }

  /** The statement with room for what the schemas expect and it lacks: qualifiers, a source. */
  private withSlots(property: string, st: Statement): Statement {
    if (this.expected().get(property)?.reference && !st.references?.length && st.rank !== 'deprecated') {
      st = { ...st, references: [{}] };
    }
    const fields = qualifierFields(this.applicableSchemas(), property);
    const missing = fields.filter((f) => !st.qualifiers?.[f.property]?.length);
    if (!missing.length) return st;
    const qualifiers = { ...(st.qualifiers ?? {}) };
    for (const f of missing) qualifiers[f.property] = [emptyValue(f.type, this.settings.lang())];
    return { ...st, qualifiers };
  }

  /** Item values of this property: the types the schemas expect, for suggestions. */
  protected targetOf(property: string): { types: string[]; subtypes: boolean } {
    return targets(this.applicableSchemas(), property);
  }

  /** The empty source of a value that is not filled in yet waits until there is one. */
  protected referenceShown(property: string, s: Statement, reference: SnakMap): boolean {
    return !this.expected().get(property)?.reference || !isBlank(s.value) || Object.keys(reference).length > 0;
  }

  protected removeValue(property: string, i: number): void {
    this.statements.update((all) => {
      const list = all[property].filter((_, j) => j !== i);
      const { [property]: _gone, ...others } = all;
      return list.length ? { ...all, [property]: list } : others;
    });
  }

  protected addProperty(e: { property: string; datatype: Datatype }): void {
    if (!this.properties.find(e.property)) this.pendingTypes[e.property] = e.datatype;
    this.failure.set(null);
    this.addValue(e.property);
  }

  // ---- qualifiers and references --------------------------------------

  /** Statements whose (still empty) qualifier editor was opened. */
  private readonly shownQualifiers = signal<Set<string>>(new Set());

  protected hasQualifiers(s: Statement): boolean {
    return Object.keys(s.qualifiers ?? {}).length > 0;
  }

  protected isShown(property: string, i: number): boolean {
    return this.shownQualifiers().has(`${property}:${i}`);
  }

  protected show(property: string, i: number): void {
    this.shownQualifiers.update((set) => new Set(set).add(`${property}:${i}`));
  }

  protected setQualifiers(property: string, i: number, map: SnakMap): void {
    this.updateStatement(property, i, (s) => ({ ...s, qualifiers: map }));
  }

  protected addReference(property: string, i: number): void {
    this.updateStatement(property, i, (s) => ({ ...s, references: [...(s.references ?? []), {}] }));
  }

  protected setReference(property: string, i: number, r: number, map: SnakMap): void {
    this.updateStatement(property, i, (s) => ({ ...s, references: (s.references ?? []).map((x, j) => (j === r ? map : x)) }));
  }

  protected removeReference(property: string, i: number, r: number): void {
    this.updateStatement(property, i, (s) => ({ ...s, references: (s.references ?? []).filter((_, j) => j !== r) }));
  }

  /** The errors under a prefix (`qual:population:0`), keyed `property:index`. */
  protected subErrors(prefix: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.errors())) {
      if (k.startsWith(prefix + ':')) out[k.slice(prefix.length + 1)] = v;
    }
    return out;
  }

  // ---- saving and deleting ----------------------------------------------

  /** The form's problems, as far as the browser can tell. */
  private check(): FieldErrors {
    return checkDraft({
      kind: this.entityKind(),
      terms: this.terms(),
      datatype: this.datatype,
      key: this.key,
      formatterUrl: this.formatterUrl,
      equivalentIri: this.equivalentIri,
      appliesTo: this.appliesTo,
      fields: this.fields,
      statements: this.statements(),
      datatypeOf: (p) => this.datatypeOf(p),
      slot: (p, q) =>
        q === undefined
          ? this.expected().has(p)
          : qualifierFields(this.applicableSchemas(), p).some((f) => f.property === q),
    });
  }

  /**
   * Asks the server about the draft shortly after the last change: link
   * targets, datatypes, uniqueness and schema warnings, which the browser
   * cannot know.
   */
  protected serverCheck(): void {
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => void this.runServerCheck(), 700);
  }

  private async runServerCheck(): Promise<void> {
    if (this.mode() !== 'form') return;
    const seq = ++this.checkSeq;
    let errors: Violation[] = [];
    let warnings: Violation[] = [];
    try {
      const r = await this.api.validate(this.document(), this.id() || undefined);
      warnings = r.warnings ?? [];
    } catch (e) {
      if (!(e instanceof ApiError) || !e.body.violations) return;
      errors = e.body.violations;
    }
    if (seq === this.checkSeq) this.findings.set({ errors, warnings });
  }

  /** A server message with property IDs shown by their labels: "start date (P16) is expected". */
  protected named(message: string): string {
    return message.replace(/\b([PS][1-9]\d*)\b/g, (id) => {
      const p = this.properties.find(id);
      const label = p?.label?.value ?? p?.key;
      return label ? `${label} (${id})` : id;
    });
  }

  /** Called on every change in the form, once saving was tried. */
  protected recheck(): void {
    this.serverCheck();
    if (this.submitted && this.mode() === 'form') {
      // After the current change has reached the draft.
      queueMicrotask(() => this.errors.set(this.check()));
    }
  }

  protected error(field: string): string | undefined {
    return this.errors()[field];
  }

  protected async save(): Promise<void> {
    this.failure.set(null);
    if (this.mode() === 'form') {
      this.submitted = true;
      const found = this.check();
      this.errors.set(found);
      const n = Object.keys(found).length;
      if (n) {
        this.failure.set({ message: n === 1 ? 'One field needs attention.' : `${n} fields need attention.` });
        setTimeout(() => document.querySelector('.invalid, .field-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        return;
      }
    }
    let doc: Record<string, unknown>;
    try {
      doc = this.mode() === 'source' ? (JSON.parse(this.sourceText()) as Record<string, unknown>) : this.document();
    } catch (e) {
      this.failure.set({ message: String((e as Error).message ?? e) });
      return;
    }
    if (this.comment.trim()) doc['comment'] = this.comment.trim();
    this.saving.set(true);
    try {
      const id = this.id();
      const saved = id
        ? await this.api.update(id, { ...doc, base_rev: this.baseRev() })
        : await this.api.create(doc);
      await this.properties.refresh().catch(() => undefined);
      await this.router.navigate(['/entity', saved.id]);
    } catch (e) {
      this.showFailure(failure(e));
    } finally {
      this.saving.set(false);
    }
  }

  private showFailure(f: Failure): void {
    this.failure.set(f);
    this.choices.set((f.conflicts ?? []).map(() => 'ours'));
    // Show the server's findings next to the fields too.
    const langs = this.terms().map((t) => t.lang);
    const marked: FieldErrors = { ...this.errors() };
    for (const v of f.violations ?? []) {
      const field = fieldOfPath(v.path, langs);
      if (field && !marked[field]) marked[field] = v.message;
    }
    this.errors.set(marked);
  }

  protected async remove(): Promise<void> {
    const id = this.id();
    const rev = this.baseRev();
    if (!id || rev === null) return;
    if (!confirm(`Delete ${this.title()} (${id})? It can be restored from its page.`)) return;
    this.failure.set(null);
    this.saving.set(true);
    try {
      await this.api.remove(id, rev, this.deleteComment.trim() || undefined);
      await this.router.navigate(['/entity', id]);
    } catch (e) {
      this.failure.set(failure(e));
    } finally {
      this.saving.set(false);
    }
  }

  /** Rows for the aliases box: one per line. */
  protected lines(text: string): number {
    return Math.max(1, text.split('\n').length);
  }

  /** This page, to come back to after signing in. */
  protected backUrl(): string {
    return this.router.url;
  }

  /** Which side to keep for each conflict of the last failed save. */
  protected readonly choices = signal<Side[]>([]);

  protected choose(i: number, side: Side): void {
    this.choices.update((c) => c.map((x, j) => (j === i ? side : x)));
  }

  protected conflictName(path: string): string {
    return describe(path, (id) => (this.labels()[id] ? `${this.labels()[id]} (${id})` : id));
  }

  /** A conflicting value in a few words. */
  protected conflictValue(v: unknown): string {
    if (v === undefined) return '(removed)';
    if (typeof v !== 'object' || v === null) return String(v);
    const terms = Object.fromEntries(Object.entries(this.labels()).map(([k, value]) => [k, { lang: '', value }]));
    const o = v as Record<string, unknown>;
    if (typeof o['type'] === 'string') return snakText(o as unknown as Snak, terms);
    if (o['value'] && typeof o['value'] === 'object') {
      const st = o as unknown as Statement;
      return snakText(st.value, terms) + (st.rank && st.rank !== 'normal' ? ` (${st.rank})` : '');
    }
    return JSON.stringify(v);
  }

  /** Saves the server's merge with the chosen sides, on top of the current revision. */
  protected async saveResolved(): Promise<void> {
    const f = this.failure();
    if (!f?.conflicts || !f.merged || !f.currentRev) return;
    const doc = resolve(f.merged, f.conflicts, this.choices());
    if (this.comment.trim()) doc['comment'] = this.comment.trim();
    this.saving.set(true);
    try {
      const saved = await this.api.update(this.id()!, { ...doc, base_rev: f.currentRev });
      await this.properties.refresh().catch(() => undefined);
      await this.router.navigate(['/entity', saved.id]);
    } catch (e) {
      this.showFailure(failure(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected reload(): void {
    void this.load(this.id(), this.kind());
  }
}

/** Leaves out empty qualifier maps and references, so an untouched statement stays as it was. */
function tidy(s: Statement): Statement {
  const { qualifiers, references, ...rest } = s;
  const out: Statement = { ...rest };
  // Qualifier slots from a schema that nobody filled in are not saved.
  const kept = Object.entries(qualifiers ?? {})
    .map(([p, list]) => [p, list.filter((v) => !isBlank(v))] as const)
    .filter(([, list]) => list.length);
  if (kept.length) out.qualifiers = Object.fromEntries(kept);
  const refs = (references ?? []).filter((r) => Object.keys(r).length);
  if (refs.length) out.references = refs;
  return out;
}


function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${what}: ${(e as Error).message}`);
  }
}

function failure(e: unknown): Failure {
  if (!(e instanceof ApiError)) return { message: String(e) };
  const b = e.body;
  return {
    message: e.message,
    violations: b.violations,
    currentRev: e.status === 409 ? b.current_rev : undefined,
    linkedFrom: b.linked_from,
    conflicts: b.conflicts?.length ? b.conflicts : undefined,
    merged: b.merged,
  };
}
