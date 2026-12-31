import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';

import { Api } from '../core/api';
import { Datatype, SchemaField } from '../core/models';
import { Properties } from '../core/properties';
import { Help } from '../help/help';
import { LANG } from './checks';
import { EntityPicker } from './entity-picker';
import { PropertyAdd } from './property-add';

/** One field as the editor holds it. */
interface Field {
  property: string;
  type: Datatype;
  required: boolean;
  multiple: boolean;
  /** Each value should have a reference. */
  reference: boolean;
  /** Item fields: the expected types, by type property. */
  target: Record<string, string[]>;
  qualifiers: Field[];
}

function fromJson(f: SchemaField): Field {
  return {
    property: f.property,
    type: f.type,
    required: !!f.required,
    multiple: f.multiple !== false,
    reference: !!f.reference,
    target: f.target ?? {},
    qualifiers: (f.qualifiers ?? []).map(fromJson),
  };
}

function toJson(f: Field, nested = false): SchemaField {
  const out: SchemaField = { property: f.property, type: f.type };
  if (f.required) out.required = true;
  if (!f.multiple) out.multiple = false;
  if (!nested && f.reference) out.reference = true;
  const target = Object.fromEntries(Object.entries(f.target).filter(([, ids]) => ids.length));
  if (f.type === 'item' && Object.keys(target).length) out.target = target;
  if (!nested && f.qualifiers.length) out.qualifiers = f.qualifiers.map((q) => toJson(q, true));
  return out;
}

/**
 * Edits a schema's `applies_to` and `fields` without JSON: which items it is
 * for, and the expected properties in form order, with required, one or
 * several values, expected types of linked items and expected qualifiers.
 * The JSON stays one click away.
 */
@Component({
  selector: 'ob-schema-editor',
  imports: [EntityPicker, Help, PropertyAdd],
  template: `
    <section class="card">
      <h2>Applies to<ob-help topic="applies" /></h2>
      @if (raw()) {
        <textarea rows="3" class="mono" [value]="appliesTo()" (input)="appliesToChange.emit(str($event))" [class.invalid]="!!appliesError()"
          placeholder='{ "instance_of": ["E3"] }' aria-label="Applies to, as JSON"></textarea>
      } @else {
        <div class="applies">
          <span>Items whose</span>
          <span class="chip fixed" title="The property that names an item's type; the same for the whole installation"><code>{{ typeKey() }}</code></span>
          <span>is</span>
          @for (id of types(); track id) {
            <span class="chip">{{ labelOf(id) }} <code>{{ id }}</code>
              <button type="button" class="x" [attr.aria-label]="'Remove ' + labelOf(id)" (click)="removeType(id)">×</button></span>
          }
          <ob-entity-picker class="picker" kind="item" hint="Add a type, e.g. event" adds (valueChange)="addType($event)" />
        </div>
        @if (!types().length) { <p class="err small">Choose at least one type: the form uses the schema for items of these types.</p> }
      }
      @if (appliesError(); as msg) { <p class="err small">⚠ {{ msg }}</p> }
      <div class="check">
        <label><input type="checkbox" [checked]="includeSubtypes()" (change)="includeSubtypesChange.emit(checked($event))" /> Include subtypes</label>
        <ob-help topic="subtypes" />
      </div>
      <p class="muted small hint">
        Also for items of a more special type (a concert is an event), and for linked items below.
        @if (subtypeKey(); as k) {
          A type is a subtype if it has a <code>{{ k }}</code> statement{{ includeSubtypes() && !properties.find(k) ? '; that property does not exist yet.' : '.' }}
        }
      </p>
    </section>

    <section class="card">
      <h2>Labels expected in <span class="muted small">optional</span><ob-help topic="languages" /></h2>
      <div class="applies">
        @for (l of languages(); track l) {
          <span class="chip"><code class="lang">{{ l }}</code>
            <button type="button" class="x" [attr.aria-label]="'Remove ' + l" (click)="removeLanguage(l)">×</button></span>
        }
        <input #lang class="newlang" placeholder="Language, e.g. tr" aria-label="Add a language" (keydown.enter)="$event.preventDefault(); addLanguage(lang)" />
        <button type="button" (click)="addLanguage(lang)">Add</button>
      </div>
      @if (languageError() || languagesError(); as msg) { <p class="err small">⚠ {{ msg }}</p> }
      <p class="muted small hint">The form opens a row for each of these languages, and a missing label is a warning.</p>
    </section>

    <section class="card">
      <h2>Fields <span class="muted small">in form order</span><ob-help topic="fields" /></h2>
      @if (fieldsError(); as msg) { <p class="err small">⚠ {{ msg }}</p> }
    @if (raw()) {
      <textarea rows="12" class="mono" [value]="fields()" (input)="fieldsChange.emit(str($event))" [class.invalid]="!!fieldsError()"
        placeholder='[{ "property": "start_time", "type": "time", "required": true }]' aria-label="Fields, as JSON"></textarea>
      <p class="muted small last">
        <button type="button" class="link" (click)="toVisual()">Back to the form</button>
        @if (parseError()) { <span class="err"> · {{ parseError() }}</span> }
      </p>
    } @else {
      @if (list().length) {
        <div class="scroll"><table class="fields">
          <thead><tr><th>Property</th><th>Required<ob-help topic="required" /></th><th>Several values<ob-help topic="several" /></th><th>Source expected<ob-help topic="source" /></th><th>Linked items should be<ob-help topic="target" /></th><th></th></tr></thead>
          <tbody>
            @for (f of list(); track f.property; let i = $index, first = $first, last = $last) {
              <tr class="main">
                <td class="prop" rowspan="2">
                  <strong>{{ propertyLabel()(f.property) }}</strong> <code class="small">{{ f.property }}</code>
                  <span class="muted small"> · {{ f.type }}</span>
                </td>
                <td><input type="checkbox" [checked]="f.required" (change)="patch(i, { required: checked($event) })" [attr.aria-label]="'Required: ' + f.property" /></td>
                <td><input type="checkbox" [checked]="f.multiple" (change)="patch(i, { multiple: checked($event) })" [attr.aria-label]="'Several values: ' + f.property" /></td>
                <td><input type="checkbox" [checked]="f.reference" (change)="patch(i, { reference: checked($event) })" [attr.aria-label]="'Source expected: ' + f.property" /></td>
                <td>
                  @if (f.type === 'item') {
                    @for (id of targetIds(f); track id) {
                      <span class="chip">{{ labelOf(id) }} <button type="button" class="x" [attr.aria-label]="'Remove ' + labelOf(id)" (click)="removeTarget(i, id)">×</button></span>
                    }
                    <ob-entity-picker class="picker small-picker" kind="item" hint="Any item; add a type" adds (valueChange)="addTarget(i, $event)" />
                  } @else { <span class="muted small">—</span> }
                </td>
                <td class="actions">
                  <button type="button" class="icon" title="Move up" [disabled]="first" (click)="move(i, -1)">↑</button>
                  <button type="button" class="icon" title="Move down" [disabled]="last" (click)="move(i, 1)">↓</button>
                  <button type="button" class="icon" title="Remove the field" (click)="remove(i)">×</button>
                </td>
              </tr>
              <tr class="quals">
                <td colspan="5">
                  @if (f.qualifiers.length || open() === f.property) {
                    <div class="qbox">
                      <span class="qlabel">Qualifiers of each value<ob-help topic="fieldQualifiers" /></span>
                      @for (q of f.qualifiers; track q.property; let qi = $index) {
                        <span class="chip">{{ propertyLabel()(q.property) }} <span class="muted small">{{ q.type }}</span>
                          <label class="small"><input type="checkbox" [checked]="q.required" (change)="patchQualifier(i, qi, { required: checked($event) })" /> required</label>
                          <button type="button" class="x" [attr.aria-label]="'Remove qualifier ' + q.property" (click)="removeQualifier(i, qi)">×</button></span>
                      }
                      <ob-property-add (added)="addQualifier(i, $event)" />
                    </div>
                  } @else {
                    <button type="button" class="link small" (click)="open.set(f.property)">+ Expected qualifier</button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table></div>
      } @else {
        <p class="muted">No fields yet.</p>
      }
      <div class="add"><span class="muted small">Add a field:</span><ob-property-add (added)="addField($event)" /></div>
      <p class="muted small last">
        New keys become new properties when the schema is saved.
        <button type="button" class="link" (click)="raw.set(true)">Edit as JSON</button>
      </p>
    }
    </section>
  `,
  styles: `
    .last { margin-bottom: 0; }
    textarea { width: 100%; }
    .applies { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; }
    .check { display: flex; align-items: center; margin: 0.8rem 0 0; }
    .check label { display: flex; gap: 0.45rem; align-items: center; margin: 0; }
    .check input { margin: 0; }
    .hint { margin: 0.2rem 0 0; }
    .newlang { width: 10rem; }
    .chip code.lang { font-size: 0.95em; color: inherit; }
    .picker { flex: 1 1 14rem; min-width: 12rem; max-width: 22rem; }
    .small-picker { display: block; margin-top: 0.25rem; }
    .chip { display: inline-flex; align-items: center; gap: 0.3rem; background: var(--chip); border-radius: 999px; padding: 0.1rem 0.25rem 0.1rem 0.6rem; font-size: 0.88rem; margin: 0.1rem 0.2rem 0.1rem 0; }
    .chip code { font-size: 0.8em; color: var(--muted); }
    /* Not removable: no ×, so the same space on both sides. */
    .chip.fixed { padding-right: 0.6rem; margin-right: 0; }
    .chip.fixed code { font-size: 0.95em; color: inherit; }
    .x { height: auto; border: none; background: none; padding: 0 0.3rem; line-height: 1; cursor: pointer; }
    table.fields { width: 100%; border-collapse: collapse; font-size: 0.93rem; }
    .fields th { text-align: left; font-size: 0.8rem; color: var(--muted); font-weight: 600; padding: 0.3rem 0.4rem; border-bottom: 1px solid var(--line); }
    .fields td { padding: 0.5rem 0.6rem; vertical-align: top; }
    .fields tr.main td { border-top: 1px solid var(--line); }
    .fields tr:last-child td, .fields tr.quals td { border-bottom: 1px solid var(--line); }
    .fields td.prop { background: var(--surface-2); width: 15rem; border-bottom: 1px solid var(--line); }
    .fields tr.quals td { padding-top: 0; }
    .qbox { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; border-left: 2px solid var(--line); padding: 0.3rem 0 0.3rem 0.7rem; }
    .qlabel { flex-basis: 100%; font-size: 0.78rem; font-weight: 600; color: var(--muted); }
    .qbox > ob-property-add { flex: 1 1 30rem; min-width: 24rem; }
    :host ::ng-deep ob-property-add .row { flex-wrap: nowrap; }
    :host ::ng-deep ob-property-add .picker { flex: 1 1 auto; min-width: 12rem; }
    :host ::ng-deep ob-property-add select { width: 9.5rem; flex: none; }
    .chip label { display: inline-flex; align-items: center; gap: 0.25rem; margin: 0; font-weight: normal; }
    .chip input[type='checkbox'] { margin: 0; }
    .actions { white-space: nowrap; text-align: right; }
    .icon { padding: 0 0.45rem; }
    td strong + code, .chip > .muted { margin-left: 0.35rem; }
    .add { margin-top: 0.6rem; max-width: 36rem; }
    .mono { font-family: var(--font-mono); }
    .invalid { border-color: var(--danger); }
    .err { color: var(--danger); }
    .small { font-size: 0.85rem; }
    button.link { background: none; border: none; color: var(--link); padding: 0 0.2rem; height: auto; }
    @media (min-width: 1100px) { .fields th { white-space: nowrap; } }
    @media (max-width: 1000px) {
      .scroll { overflow-x: auto; }
      .scroll table { min-width: 44rem; }
      .qbox > ob-property-add { min-width: 0; }
      :host ::ng-deep ob-property-add .row { flex-wrap: wrap; }
    }
  `,
})
export class SchemaEditor implements OnInit {
  private readonly api = inject(Api);
  protected readonly properties = inject(Properties);

  /** `applies_to` and `fields` as JSON text (what the page saves). */
  readonly appliesTo = input<string>('');
  readonly fields = input<string>('');
  readonly appliesError = input<string | undefined>(undefined);
  readonly fieldsError = input<string | undefined>(undefined);
  readonly languagesError = input<string | undefined>(undefined);
  /** A property's label, by key or ID. */
  readonly propertyLabel = input<(p: string) => string>((p) => p);
  readonly includeSubtypes = input(false);
  readonly languages = input<string[]>([]);
  readonly includeSubtypesChange = output<boolean>();
  readonly languagesChange = output<string[]>();
  readonly appliesToChange = output<string>();
  readonly fieldsChange = output<string>();

  protected readonly raw = signal(false);
  /** Key of the property that makes a type a subtype, as the server says. */
  protected readonly subtypeKey = signal('');
  protected readonly languageError = signal('');
  protected readonly parseError = signal('');
  protected readonly open = signal<string | null>(null);
  protected readonly list = signal<Field[]>([]);
  /** The type property: set for the installation, not for one schema. */
  protected readonly typeKey = signal('instance_of');
  protected readonly types = signal<string[]>([]);
  private readonly labels = signal<Record<string, string>>({});

  protected readonly allItemIds = computed(() => [
    ...this.types(),
    ...this.list().flatMap((f) => Object.values(f.target).flat()),
  ]);

  ngOnInit(): void {
    const isNew = !this.appliesTo().trim();
    if (!this.load()) this.raw.set(true);
    this.api.supertypes([]).then(
      (s) => {
        this.subtypeKey.set(s.property);
        // Servers before 0.4.3 do not say it.
        if (s.type_property && isNew) this.setTypeKey(s.type_property);
      },
      () => undefined,
    );
  }

  /** Reads the JSON; `false` when it cannot be shown as a form. */
  private load(): boolean {
    try {
      const applies = this.appliesTo().trim() ? (JSON.parse(this.appliesTo()) as Record<string, string[]>) : {};
      const fields = this.fields().trim() ? (JSON.parse(this.fields()) as SchemaField[]) : [];
      const entries = Object.entries(applies);
      if (entries.length > 1 || !Array.isArray(fields)) {
        this.parseError.set('This schema uses more than one type property; edit it as JSON.');
        return false;
      }
      if (entries[0]) {
        this.typeKey.set(entries[0][0]);
        this.types.set(entries[0][1]);
      }
      this.list.set(fields.map(fromJson));
      this.parseError.set('');
      void this.fetchLabels();
      return true;
    } catch {
      this.parseError.set('The JSON is not valid; fix it here first.');
      return false;
    }
  }

  protected toVisual(): void {
    if (this.load()) this.raw.set(false);
  }

  protected labelOf(id: string): string {
    return this.labels()[id] ?? id;
  }

  protected targetIds(f: Field): string[] {
    return Object.values(f.target).flat();
  }

  protected addLanguage(field: HTMLInputElement): void {
    const added = field.value.split(/[\s,]+/).filter(Boolean);
    const wrong = added.find((l) => !LANG.test(l));
    this.languageError.set(wrong ? `“${wrong}” is not a language tag (e.g. en, tr, de-AT).` : '');
    if (wrong || !added.length) return;
    const known = new Set(this.languages().map((l) => l.toLowerCase()));
    const fresh = added.filter((l) => !known.has(l.toLowerCase()) && !!known.add(l.toLowerCase()));
    if (fresh.length) this.languagesChange.emit([...this.languages(), ...fresh]);
    field.value = '';
  }

  protected removeLanguage(lang: string): void {
    this.languagesChange.emit(this.languages().filter((l) => l !== lang));
  }

  /** For a new schema; types chosen before the answer came move to this key. */
  private setTypeKey(key: string): void {
    if (key === this.typeKey()) return;
    this.typeKey.set(key);
    if (this.types().length) this.emitApplies();
  }

  protected addType(id: string): void {
    if (!id || this.types().includes(id)) return;
    this.types.update((t) => [...t, id]);
    this.emitApplies();
    void this.fetchLabels();
  }

  protected removeType(id: string): void {
    this.types.update((t) => t.filter((x) => x !== id));
    this.emitApplies();
  }

  protected addField(e: { property: string; datatype: Datatype }): void {
    if (this.list().some((f) => f.property === e.property)) return;
    this.list.update((l) => [...l, { property: e.property, type: e.datatype, required: false, multiple: true, reference: false, target: {}, qualifiers: [] }]);
    this.emitFields();
  }

  protected patch(i: number, change: Partial<Field>): void {
    this.list.update((l) => l.map((f, j) => (j === i ? { ...f, ...change } : f)));
    this.emitFields();
  }

  protected move(i: number, d: number): void {
    this.list.update((l) => {
      const c = [...l];
      [c[i], c[i + d]] = [c[i + d], c[i]];
      return c;
    });
    this.emitFields();
  }

  protected remove(i: number): void {
    this.list.update((l) => l.filter((_, j) => j !== i));
    this.emitFields();
  }

  protected addTarget(i: number, id: string): void {
    if (!id) return;
    const f = this.list()[i];
    const ids = this.targetIds(f);
    if (ids.includes(id)) return;
    // Expected types are given by the schema's type property.
    this.patch(i, { target: { [this.typeKey()]: [...ids, id] } });
    void this.fetchLabels();
  }

  protected removeTarget(i: number, id: string): void {
    const f = this.list()[i];
    const target = Object.fromEntries(Object.entries(f.target).map(([k, ids]) => [k, ids.filter((x) => x !== id)]));
    this.patch(i, { target });
  }

  protected addQualifier(i: number, e: { property: string; datatype: Datatype }): void {
    const f = this.list()[i];
    if (f.qualifiers.some((q) => q.property === e.property)) return;
    this.patch(i, { qualifiers: [...f.qualifiers, { property: e.property, type: e.datatype, required: false, multiple: true, reference: false, target: {}, qualifiers: [] }] });
  }

  protected patchQualifier(i: number, qi: number, change: Partial<Field>): void {
    const f = this.list()[i];
    this.patch(i, { qualifiers: f.qualifiers.map((q, j) => (j === qi ? { ...q, ...change } : q)) });
  }

  protected removeQualifier(i: number, qi: number): void {
    const f = this.list()[i];
    this.patch(i, { qualifiers: f.qualifiers.filter((_, j) => j !== qi) });
  }

  private emitApplies(): void {
    this.appliesToChange.emit(this.types().length ? JSON.stringify({ [this.typeKey()]: this.types() }, null, 2) : '');
  }

  private emitFields(): void {
    this.fieldsChange.emit(this.list().length ? JSON.stringify(this.list().map((f) => toJson(f)), null, 2) : '');
  }

  private async fetchLabels(): Promise<void> {
    const ids = [...new Set(this.allItemIds())].filter((id) => /^E\d+$/.test(id) && !(id in this.labels()));
    if (!ids.length) return;
    try {
      const { labels } = await this.api.labels(ids);
      this.labels.update((l) => ({ ...l, ...Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, v.value])) }));
    } catch {
      // IDs are shown instead.
    }
  }

  protected str(e: Event): string {
    return (e.target as HTMLTextAreaElement).value;
  }

  protected checked(e: Event): boolean {
    return (e.target as HTMLInputElement).checked;
  }
}
