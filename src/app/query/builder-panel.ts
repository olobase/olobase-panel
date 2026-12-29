import { Component, computed, effect, inject, input, output, signal } from '@angular/core';

import { Api } from '../core/api';
import { EntityPicker } from '../edit/entity-picker';
import { BuilderSpec, Condition, NAME, OP_LABELS, Op, columnHasLang, hasLang, langsOfColumn, opsFor, takesValue, valueProblem } from './builder';
import { LangChips } from './lang-chips';
import { Model } from './model';

/** The form of the visual query builder. */
@Component({
  selector: 'ob-builder-panel',
  imports: [EntityPicker, LangChips],
  template: `
    @let s = spec();
    @if (model().data.schemas.length) {
      <label for="qb-schema">Items of type</label>
      <select id="qb-schema" [value]="s.schema" (change)="set({ schema: $any($event.target).value })">
        <option value="">Any</option>
        @for (x of model().data.schemas; track x.id) { <option [value]="x.id" [selected]="x.id === s.schema">{{ x.label?.value ?? x.key ?? x.id }}</option> }
      </select>
      @if (withSubtypes()) { <p class="muted small">Items of subtypes too.</p> }
    }

    <h3>Conditions</h3>
    @for (c of s.conditions; track c.key) {
      <div class="condition">
        <div class="head">
          <span class="property">{{ propertyName(c.property) }}</span>
          <button type="button" class="x" (click)="removeCondition(c)" [attr.aria-label]="'Remove the condition on ' + propertyName(c.property)">×</button>
        </div>
        <div class="test">
          <select [attr.aria-label]="'Comparison for ' + propertyName(c.property)" (change)="patch(c, { op: $any($event.target).value })">
            @for (op of ops(c); track op) { <option [value]="op" [selected]="op === c.op">{{ opLabels[op] }}</option> }
          </select>
          @if (hasValue(c)) {
            @switch (type(c)) {
              @case ('item') {
                <ob-entity-picker [value]="c.value" [label]="labels()[c.value]" hint="Search items" (valueChange)="patch(c, { value: $event })" />
              }
              @case ('property') {
                <ob-entity-picker kind="property" [value]="c.value" [label]="model().property(c.value)?.label?.value" (valueChange)="patch(c, { value: $event })" />
              }
              @default {
                <input type="text" [value]="c.value" [attr.aria-label]="'Value for ' + propertyName(c.property)"
                  [attr.inputmode]="type(c) === 'quantity' ? 'decimal' : null" [placeholder]="hint(c)"
                  (input)="patch(c, { value: $any($event.target).value })" />
              }
            }
          }
        </div>
        @if (hasLang(type(c))) {
          <ob-lang-chips [langs]="c.langs ?? []" [about]="propertyName(c.property)" (changed)="patch(c, { langs: $event })" />
        }
        @if (problem(c); as p) { <p class="problem" [class.wrong]="c.value.trim()">{{ p }}</p> }
      </div>
    }
    @for (n of [adds()]; track n) {
      <ob-entity-picker kind="property" hint="Add a condition: search properties" [value]="''" (valueChange)="addCondition($event)" />
    }
    <div class="chips">
      <button type="button" class="chip" (click)="addCondition(name)" title="The item's own label">+ label</button>
      @for (p of fields(); track p) { <button type="button" class="chip" (click)="addCondition(p)">+ {{ propertyName(p) }}</button> }
    </div>

    <h3>Columns</h3>
    @if (s.count) {
      <p class="problem">Only the number of items is asked for, so there are no columns.</p>
    } @else {
      @for (p of shownColumns(); track p) {
        <div class="column">
          @if (p === name) {
            <span class="chip fixed">item</span>
          } @else {
            <span class="chip on">{{ propertyName(p) }}
              <button type="button" class="x" (click)="removeColumn(p)" [attr.aria-label]="'Remove the column ' + propertyName(p)">×</button>
            </span>
          }
          @if (choosesLang(p)) {
            <ob-lang-chips [caption]="isText(p) ? 'in' : 'name in'" [empty]="isText(p) ? 'all; add one' : 'language'" [langs]="columnLangs(p)"
              [about]="'the column ' + (p === name ? 'item' : propertyName(p))" (changed)="setColumnLangs(p, $event)" />
          }
        </div>
        @if (choosesLang(p) && columnLangs(p).length) {
          <label class="check only">
            <input type="checkbox" [checked]="s.required?.includes(p)" (change)="setRequired(p, $any($event.target).checked)" />
            {{ p === name ? 'Only items with a name in' : isText(p) ? 'Only items with this text in' : 'Only items whose ' + propertyName(p) + ' has a name in' }}
            {{ columnLangs(p).join(' or ') }}
          </label>
        }
      }
      <p class="problem note">A language adds the name as a column of its own, for downloads. With several, the first that has one is used.
        Items without one stay, with an empty cell, unless you tick the box.</p>
      @for (n of [adds()]; track n) {
        <ob-entity-picker kind="property" hint="Add a column: search properties" [value]="''" (valueChange)="addColumn($event)" />
      }
      @if (newColumns().length) {
        <div class="chips">
          @for (p of newColumns(); track p) { <button type="button" class="chip" (click)="addColumn(p)">+ {{ propertyName(p) }}</button> }
        </div>
      }
    }

    <h3>Result</h3>
    <label class="check">
      <input type="checkbox" [checked]="s.count" (change)="set({ count: $any($event.target).checked })" /> Only count the items
    </label>
    @if (!s.count) {
      <div class="two">
        <div>
          <label for="qb-sort">Sort by</label>
          <select id="qb-sort" (change)="set({ sort: $any($event.target).value })">
            <option value="" [selected]="!s.sort">Not sorted</option>
            <option [value]="name" [selected]="s.sort === name">label</option>
            @for (p of sortable(); track p) { <option [value]="p" [selected]="s.sort === p">{{ propertyName(p) }}</option> }
          </select>
        </div>
        <div>
          <label for="qb-limit">Rows at most</label>
          <input id="qb-limit" type="number" min="1" step="1" [value]="s.limit || ''" placeholder="All"
            (input)="set({ limit: limitOf($any($event.target).value) })" />
        </div>
      </div>
      @if (s.sort) {
        <label class="check">
          <input type="checkbox" [checked]="s.descending" (change)="set({ descending: $any($event.target).checked })" /> Largest first (Z to A)
        </label>
      }
    }
  `,
  styles: `
    h3 { margin: 1.1rem 0 0.4rem; }
    select, input[type='text'], input[type='number'] { width: 100%; }
    .condition { border: 1px solid var(--line); border-radius: 6px; padding: 0.4rem 0.5rem 0.5rem; margin-bottom: 0.5rem; background: var(--surface); }
    .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.25rem; }
    .property { font-weight: 500; font-size: 0.92rem; overflow-wrap: anywhere; }
    .test { display: flex; gap: 0.4rem; }
    .test select { width: 7.6rem; flex: none; }
    .test select:only-child { width: auto; }
    .test ob-entity-picker, .test input { flex: 1; min-width: 0; }
    .x { border: 0; background: none; height: 1.4rem; width: 1.4rem; padding: 0; color: var(--muted); font-size: 1.1rem; }
    .x:hover { color: var(--ink); background: var(--chip); }
    .problem { margin: 0.3rem 0 0; font-size: 0.82rem; color: var(--muted); }
    .problem.note { margin-bottom: 0.5rem; }
    .problem.wrong { color: var(--danger); }
    .chips { display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0.4rem 0; }
    .chip { height: 1.7rem; padding: 0 0.55rem; border: 1px solid var(--line-strong); border-radius: 999px; font-size: 0.84rem; background: var(--surface); display: inline-flex; align-items: center; gap: 0.15rem; }
    .chip.fixed { background: var(--chip); color: var(--muted); border-color: transparent; }
    .chip.on { background: var(--accent-soft); border-color: transparent; padding-right: 0.2rem; }
    .column { display: flex; align-items: flex-start; gap: 0.5rem; margin: 0.35rem 0; }
    .column .chip { flex: none; max-width: 55%; margin-top: 0.2rem; }
    .column ob-lang-chips { margin-top: 0; }
    .check { display: flex; align-items: baseline; gap: 0.3rem; font-weight: 400; margin: 0.5rem 0; }
    .check input { align-self: center; }
    .only { margin: 0 0 0.5rem 0.25rem; font-size: 0.84rem; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
    .two label { margin-top: 0; }
  `,
})
export class BuilderPanel {
  private readonly api = inject(Api);

  readonly spec = input.required<BuilderSpec>();
  readonly model = input.required<Model>();
  readonly changed = output<BuilderSpec>();

  protected readonly name = NAME;
  protected readonly opLabels = OP_LABELS;
  protected readonly hasLang = hasLang;
  /** Bumped after each choice, so the "add" fields start empty again. */
  protected readonly adds = signal(0);
  /** Labels of the items in conditions. */
  protected readonly labels = signal<Record<string, string>>({});

  /** The chosen schema covers subtypes, and there is a property for them. */
  protected readonly withSubtypes = computed(
    () => !!this.model().data.subtype_property && !!this.model().data.schemas.find((x) => x.id === this.spec().schema)?.include_subtypes,
  );

  /** The fields of the chosen schema. */
  protected readonly fields = computed(() => this.model().data.schemas.find((x) => x.id === this.spec().schema)?.fields.map((f) => f.property) ?? []);
  protected readonly shownColumns = computed(() => [NAME, ...this.spec().columns]);
  protected readonly newColumns = computed(() =>
    [...new Set([...this.spec().conditions.map((c) => c.property), ...this.fields()])].filter((p) => p !== NAME && !this.spec().columns.includes(p)),
  );
  protected readonly sortable = computed(() => [
    ...new Set([...this.spec().columns, ...this.spec().conditions.map((c) => c.property), this.spec().sort].filter((p) => p && p !== NAME)),
  ]);

  constructor() {
    const asked = new Set<string>();
    effect(async () => {
      const ids = this.spec().conditions.map((c) => c.value).filter((v) => /^E\d+$/.test(v) && !asked.has(v));
      if (!ids.length) return;
      for (const id of ids) asked.add(id);
      try {
        const { labels } = await this.api.labels(ids);
        this.labels.update((l) => ({ ...l, ...Object.fromEntries(Object.entries(labels).map(([id, t]) => [id, t.value])) }));
      } catch {
        // The IDs are shown instead.
      }
    });
  }

  protected isText(property: string): boolean {
    return this.model().property(property)?.datatype === 'text';
  }

  /** A text that a condition tests is shown in the languages of the condition. */
  protected choosesLang(property: string): boolean {
    const tested = this.isText(property) && this.spec().conditions.some((c) => c.property === property);
    return !tested && columnHasLang(property, this.model());
  }

  protected columnLangs(property: string): string[] {
    return langsOfColumn(this.spec(), property, this.model());
  }

  protected setColumnLangs(property: string, langs: string[]): void {
    const all = Object.fromEntries(this.shownColumns().map((p) => [p, this.columnLangs(p)]));
    this.set({ columnLangs: { ...all, [property]: langs }, labels: '' });
  }

  protected setRequired(property: string, on: boolean): void {
    const others = (this.spec().required ?? []).filter((p) => p !== property);
    this.set({ required: on ? [...others, property] : others });
  }

  protected removeColumn(property: string): void {
    const { [property]: _, ...columnLangs } = this.spec().columnLangs ?? {};
    const columns = this.spec().columns.filter((p) => p !== property);
    const required = this.spec().required?.filter((p) => p !== property);
    this.set(this.spec().columnLangs ? { columns, required, columnLangs } : { columns, required });
  }

  protected propertyName(id: string): string {
    if (id === NAME) return 'label';
    const p = this.model().property(id);
    return p?.label?.value ?? p?.key ?? id;
  }

  protected type(c: Condition) {
    return c.property === NAME ? NAME : this.model().property(c.property)?.datatype;
  }

  protected ops(c: Condition): Op[] {
    return opsFor(this.type(c));
  }

  protected hasValue(c: Condition): boolean {
    return takesValue(c.op);
  }

  protected problem(c: Condition): string {
    return valueProblem(c, this.model());
  }

  protected hint(c: Condition): string {
    switch (this.type(c)) {
      case 'quantity': return 'Number';
      case 'time': return '1815 or 1815-12-10';
      case 'url': return 'https://…';
      default: return 'Text';
    }
  }

  protected set(change: Partial<BuilderSpec>): void {
    this.changed.emit({ ...this.spec(), ...change });
  }

  protected patch(c: Condition, change: Partial<Condition>): void {
    this.set({ conditions: this.spec().conditions.map((x) => (x.key === c.key ? { ...x, ...change } : x)) });
  }

  protected addCondition(property: string): void {
    if (!property) return;
    const conditions = this.spec().conditions;
    const op = opsFor(property === NAME ? NAME : this.model().property(property)?.datatype)[0];
    this.set({ conditions: [...conditions, { key: Math.max(0, ...conditions.map((c) => c.key)) + 1, property, op, value: '' }] });
    this.adds.update((n) => n + 1);
  }

  protected removeCondition(c: Condition): void {
    this.set({ conditions: this.spec().conditions.filter((x) => x.key !== c.key) });
  }

  protected addColumn(property: string): void {
    if (!property) return;
    if (!this.spec().columns.includes(property)) this.set({ columns: [...this.spec().columns, property] });
    this.adds.update((n) => n + 1);
  }

  protected limitOf(text: string): number {
    const n = Math.floor(Number(text));
    return n > 0 ? n : 0;
  }
}
