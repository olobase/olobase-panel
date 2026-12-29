import { Component, computed, inject, input, model, signal } from '@angular/core';

import { Datatype, Snak, Value } from '../core/models';
import { Settings } from '../core/settings';
import { siteConfig } from '../core/site-config';
import { EntityPicker } from './entity-picker';
import { MapPicker, PickedPoint } from './map-picker';
import { QuantityInput } from './quantity-input';
import { TimeInput } from './time-input';

/** An empty value of a datatype, as a starting point for the editor. */
export function emptyValue(datatype: Datatype, lang: string): Value {
  switch (datatype) {
    case 'item':
    case 'property':
    case 'string':
    case 'external_id':
    case 'url':
      return { type: datatype, value: '' };
    case 'text':
      return { type: 'text', text: '', lang };
    case 'quantity':
      return { type: 'quantity', amount: '' };
    case 'time':
      return { type: 'time', value: '', precision: 'day', calendar: 'gregorian' };
    case 'globe_coordinate':
      return { type: 'globe_coordinate', lat: NaN, lon: NaN, precision: 0.0001 };
  }
}


/**
 * Edits one value position (main value, qualifier or reference value): a
 * value of the property's datatype, an unknown value or no value.
 */
@Component({
  selector: 'ob-value-input',
  imports: [EntityPicker, MapPicker, QuantityInput, TimeInput],
  template: `
    <div class="value-input">
      <select class="snak" aria-label="Kind of value" (change)="setSnakType($any($event.target).value)">
        <option value="value" [selected]="!!value()">value</option>
        <option value="somevalue" [selected]="snak().type === 'somevalue'">unknown value</option>
        <option value="novalue" [selected]="snak().type === 'novalue'">no value</option>
      </select>
      @if (value(); as v) {
        @switch (v.type) {
          @case ('item') {
            <ob-entity-picker class="grow" kind="item" [types]="types()" [subtypes]="subtypes()" [hint]="types().length ? 'Search ' + typesHint() : undefined" [value]="v.value" [label]="labelOf(v.value)" (valueChange)="patch({ value: $event })" />
          }
          @case ('property') {
            <ob-entity-picker class="grow" kind="property" [value]="v.value" [label]="labelOf(v.value)" (valueChange)="patch({ value: $event })" />
          }
          @case ('url') {
            <input class="grow" type="url" placeholder="https://…" [value]="v.value" (input)="patch({ value: str($event) })" />
          }
          @case ('text') {
            <input class="grow" type="text" placeholder="Text" [value]="v.text" (input)="patch({ text: str($event) })" aria-label="Text" />
            <input class="lang" type="text" [value]="v.lang" (input)="patch({ lang: str($event) })" aria-label="Language" title="Language (BCP 47)" />
          }
          @case ('quantity') {
            <ob-quantity-input [q]="v" [labels]="labels()" [property]="property()" (change)="patch($event)" />
          }
          @case ('time') {
            <ob-time-input [t]="v" (change)="patch($event)" />
          }
          @case ('globe_coordinate') {
            <input class="num" type="number" step="any" placeholder="Latitude" [value]="isNaN(v.lat) ? '' : v.lat" (input)="patch({ lat: num($event) })" aria-label="Latitude" />
            <input class="num" type="number" step="any" placeholder="Longitude" [value]="isNaN(v.lon) ? '' : v.lon" (input)="patch({ lon: num($event) })" aria-label="Longitude" />
            <input class="num" type="number" step="any" [value]="v.precision" (input)="patch({ precision: num($event) })" aria-label="Precision in degrees" title="Precision in degrees" />
            @if (mapsOn && !v.globe) {
              <button type="button" class="map-toggle" [attr.aria-expanded]="mapOpen()" (click)="mapOpen.set(!mapOpen())">
                {{ mapOpen() ? 'Hide map' : 'Map' }}
              </button>
              @if (mapOpen()) {
                <ob-map-picker [lat]="v.lat" [lon]="v.lon" [precision]="v.precision" (pick)="setPoint($event)" />
              }
            }
          }
          @default {
            <input class="grow" type="text" [placeholder]="v.type === 'external_id' ? 'Identifier, e.g. Q42' : 'Value'" [value]="$any(v).value" (input)="patch({ value: str($event) })" />
          }
        }
      } @else {
        <span class="muted unset">{{ snak().type === 'somevalue' ? 'There is a value, but it is not known.' : 'There is no value.' }}</span>
      }
    </div>
  `,
  styles: `
    .value-input { display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: flex-start; }
    .grow { flex: 1 1 12rem; min-width: 10rem; }
    .snak { width: 8rem; }
    .lang { width: 4.5rem; }
    .num { width: 8rem; }
    .date { width: 9rem; }
    .precision { width: 8.5rem; }
    .small { font-size: 0.82rem; }
    .unset { font-style: italic; font-size: 0.9rem; }
  `,
})
export class ValueInput {
  private readonly settings = inject(Settings);

  readonly snak = model.required<Snak>();
  readonly datatype = input.required<Datatype>();
  /** Labels of entities the document points to, by ID. */
  readonly labels = input<Record<string, string>>({});
  /** The property (ID or key); quantities suggest the units it is used with. */
  readonly property = input<string>('');
  /** Item values: only these types are suggested. */
  readonly types = input<string[]>([]);
  /** Items of subtypes of `types` too. */
  readonly subtypes = input(false);
  protected readonly typesHint = computed(() => this.types().map((t) => this.labels()[t] ?? t).join(' or '));

  protected readonly mapsOn = !!siteConfig().mapTiles;
  protected readonly mapOpen = signal(false);
  protected readonly isNaN = Number.isNaN;
  /** Kept when switching to unknown / no value and back, so nothing typed is lost. */
  private lastValue: Value | undefined;

  protected readonly value = computed(() => {
    const s = this.snak();
    return s.type === 'somevalue' || s.type === 'novalue' ? undefined : s;
  });

  protected labelOf(id: string | undefined): string | undefined {
    return id ? this.labels()[id] : undefined;
  }

  protected setSnakType(type: 'value' | 'somevalue' | 'novalue'): void {
    const v = this.value();
    if (v) this.lastValue = v;
    this.snak.set(type === 'value' ? (this.lastValue ?? emptyValue(this.datatype(), this.settings.lang())) : { type });
  }

  protected patch(change: Record<string, unknown>): void {
    this.snak.set({ ...this.value()!, ...change } as Value);
  }

  protected setPoint(p: PickedPoint): void {
    this.patch({ lat: p.lat, lon: p.lon, precision: p.precision });
  }

  protected str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected num(e: Event): number {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? NaN : Number(v);
  }
}
