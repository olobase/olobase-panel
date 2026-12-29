import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal } from '@angular/core';

import { Datatype, Snak, SnakMap as Snaks } from '../core/models';
import { Properties } from '../core/properties';
import { Settings } from '../core/settings';
import { PropertyAdd } from './property-add';
import { QuickAdd } from './reference-suggestions';
import { ValueInput, emptyValue } from './value-input';

/**
 * Edits a property → values map: the qualifiers of a statement, or one
 * reference. One line per value; a property search adds new lines.
 */
@Component({
  selector: 'ob-snak-map',
  imports: [ValueInput, PropertyAdd],
  template: `
    @for (line of lines(); track line.property + ':' + line.index) {
      <div class="line" [class.invalid]="error(line)">
        <span class="prop" [title]="line.property">{{ label(line.property) }}</span>
        <ob-value-input
          class="grow"
          [snak]="line.snak"
          (snakChange)="set(line.property, line.index, $event)"
          [datatype]="datatypeOf(line.property)"
          [labels]="labels()"
          [property]="line.property"
        />
        <button type="button" class="icon" title="Remove" (click)="remove(line.property, line.index)">×</button>
        @if (error(line); as msg) { <div class="field-error">{{ msg }}</div> }
      </div>
    }
    @if (adding() || lines().length === 0) {
      <div class="adder">
        <ob-property-add [hint]="hint()" (added)="add($event)" />
      </div>
    }
    @if (offered().length || !(adding() || lines().length === 0)) {
      <div class="quick">
        @for (q of offered(); track q.property) {
          <button type="button" class="link small" (click)="add(q)">+ {{ q.label }}</button>
        }
        @if (!adding() && lines().length) {
          <button type="button" class="link small" (click)="adding.set(true)">+ {{ addLabel() }}</button>
        }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 0.35rem; }
    .line { display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: flex-start; }
    .prop { width: 9rem; line-height: var(--control-h); font-size: 0.88rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .quick { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; }
    .grow { flex: 1 1 16rem; }
    .field-error { width: 100%; padding-left: 9.35rem; color: var(--danger); font-size: 0.84rem; }
    .field-error::before { content: '⚠ '; }
    .line.invalid ::ng-deep input { border-color: var(--danger); }
    button.icon { width: var(--control-h); padding: 0; color: var(--muted); font-size: 1.1rem; }
    button.link { border: 0; background: none; padding: 0; height: auto; color: var(--link); cursor: pointer; align-self: flex-start; }
    button.link:hover { text-decoration: underline; }
    .small { font-size: 0.85rem; }
  `,
})
export class SnakMapEditor {
  private readonly properties = inject(Properties);
  private readonly settings = inject(Settings);

  readonly map = input.required<Snaks>();
  readonly mapChange = output<Snaks>();
  readonly labels = input<Record<string, string>>({});
  /** The text in the empty property search. */
  readonly hint = input('Property: search, or type a new name');
  /** Properties to add with one click. */
  readonly quick = input<QuickAdd[]>([]);
  /** Text of the "+ …" link, e.g. "Qualifier". */
  readonly addLabel = input('Add');
  /** Problems by `property:index`. */
  readonly errors = input<Record<string, string>>({});

  /** Those not in use here yet. */
  protected readonly offered = computed(() => this.quick().filter((q) => !this.map()[q.property]));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly adding = signal(false);
  /** Datatypes chosen for properties that do not exist yet. */
  private readonly pending: Record<string, Datatype> = {};

  protected readonly lines = computed(() =>
    Object.entries(this.map()).flatMap(([property, snaks]) => snaks.map((snak, index) => ({ property, index, snak }))),
  );

  protected label(property: string): string {
    return this.properties.find(property)?.label?.value ?? property.replaceAll('_', ' ');
  }

  protected datatypeOf(property: string): Datatype {
    const known = this.properties.find(property)?.datatype ?? this.pending[property];
    if (known) return known;
    const typed = this.map()[property]?.map((s) => s.type).find((t) => t !== 'somevalue' && t !== 'novalue');
    return (typed as Datatype | undefined) ?? 'string';
  }

  protected error(line: { property: string; index: number }): string | undefined {
    return this.errors()[`${line.property}:${line.index}`];
  }

  protected set(property: string, index: number, snak: Snak): void {
    const m = this.map();
    this.mapChange.emit({ ...m, [property]: m[property].map((s, j) => (j === index ? snak : s)) });
  }

  protected remove(property: string, index: number): void {
    const m = this.map();
    const rest = m[property].filter((_, j) => j !== index);
    const { [property]: _gone, ...others } = m;
    this.mapChange.emit(rest.length ? { ...m, [property]: rest } : others);
  }

  protected add(e: { property: string; datatype: Datatype }): void {
    if (!this.properties.find(e.property)) this.pending[e.property] = e.datatype;
    const m = this.map();
    const value = emptyValue(this.datatypeOf(e.property), this.settings.lang());
    this.mapChange.emit({ ...m, [e.property]: [...(m[e.property] ?? []), value] });
    this.adding.set(false);
    // On to the value.
    afterNextRender(
      () => {
        const line = this.lines()
          .map((l) => l.property)
          .lastIndexOf(e.property);
        this.host.nativeElement.querySelectorAll('.line')[line]?.querySelector('input')?.focus();
      },
      { injector: this.injector },
    );
  }
}
