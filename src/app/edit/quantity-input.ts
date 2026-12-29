import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';

import { Api } from '../core/api';
import { Value } from '../core/models';
import { add, compare, parseDecimal, sub, tolerance } from './decimal';
import { EntityPicker } from './entity-picker';
import { UnitSuggestions, UnitUse } from './unit-suggestions';

type Quantity = Extract<Value, { type: 'quantity' }>;

interface RecentUnit {
  id: string;
  label: string;
}

const RECENT_KEY = 'olobase-panel-units';
const RECENT_MAX = 8;

/** Units chosen lately in this browser, most recent first. */
function recentUnits(): RecentUnit[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((u) => typeof u?.id === 'string' && typeof u?.label === 'string') : [];
  } catch {
    return [];
  }
}

function remember(unit: RecentUnit): RecentUnit[] {
  const list = [unit, ...recentUnits().filter((u) => u.id !== unit.id)].slice(0, RECENT_MAX);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  return list;
}

/**
 * A quantity: amount (exact decimal; a comma works as decimal mark), unit
 * (an item; recent units one click away) and an optional range, typed as
 * `± tolerance` or as lower and upper bounds.
 */
@Component({
  selector: 'ob-quantity-input',
  imports: [EntityPicker],
  template: `
    <div class="row">
      <input class="amount" type="text" inputmode="decimal" placeholder="Amount" aria-label="Amount"
        [class.invalid]="amountText() !== '' && !amountOk()" [value]="amountText()" (input)="setAmount(str($event))" />
      @if (q().bounds && sym(); as t) { <span class="pm" title="Range">± {{ t }}</span> }
      <ob-entity-picker class="unit" kind="item" hint="Unit (optional), e.g. metre" [value]="q().unit ?? ''"
        [label]="unitLabel()" (valueChange)="setUnit($event)" />
      <button type="button" class="link" [attr.aria-expanded]="rangeOpen()" (click)="rangeOpen.set(!rangeOpen())"
        title="Uncertainty or range">{{ q().bounds ? 'Range ✓' : '± Range' }}</button>
    </div>
    @if (amountText() !== '' && !amountOk()) {
      <p class="err">Write a number, e.g. 1.5 or -20 (no thousands separators).</p>
    }
    @if (used().length) {
      <div class="chips" role="group" aria-label="Units used with this property">
        <span class="muted">Used here:</span>
        @for (u of used(); track u.id) {
          <button type="button" class="chip" [class.on]="u.id === q().unit" (click)="setUnit(u.id === q().unit ? '' : u.id)"
            [title]="u.id + ' · ' + u.count + (u.count === 1 ? ' value' : ' values')">{{ u.label }}</button>
        }
      </div>
    }
    @if (recent().length) {
      <div class="chips" role="group" aria-label="Recent units">
        <span class="muted">Recent:</span>
        @for (u of recent(); track u.id) {
          <button type="button" class="chip" [class.on]="u.id === q().unit" (click)="setUnit(u.id === q().unit ? '' : u.id)"
            [title]="u.id">{{ u.label }}</button>
        }
      </div>
    }
    @if (rangeOpen()) {
      <div class="range">
        <div class="line">
          <label>± <input class="small" type="text" inputmode="decimal" placeholder="0.05" aria-label="Plus or minus"
            [value]="sym() ?? ''" (change)="setTolerance(str($event))" /></label>
          @if (q().bounds) { <button type="button" class="link" (click)="clearBounds()">Remove range</button> }
        </div>
        <div class="line">
          <span class="muted">or</span>
          <label>from <input class="small" type="text" inputmode="decimal" aria-label="Lower bound"
            [value]="q().bounds?.lower ?? ''" (change)="setBound('lower', str($event))" /></label>
          <label>to <input class="small" type="text" inputmode="decimal" aria-label="Upper bound"
            [value]="q().bounds?.upper ?? ''" (change)="setBound('upper', str($event))" /></label>
        </div>
        @if (rangeError(); as e) { <p class="err">{{ e }}</p> }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 0.3rem; flex: 1 1 20rem; min-width: 0; }
    .row { display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; }
    .amount { width: 8rem; }
    .amount.invalid { border-color: var(--danger); background: var(--invalid-bg); }
    .unit { flex: 1 1 12rem; min-width: 10rem; }
    .pm { color: var(--muted); font-size: 0.9rem; }
    .chips { display: flex; gap: 0.3rem; align-items: center; flex-wrap: wrap; font-size: 0.85rem; }
    .chip { height: auto; padding: 0.1rem 0.55rem; border-radius: 999px; font-size: 0.82rem; background: var(--chip); border-color: transparent; }
    .chip.on { background: var(--accent-soft); border-color: var(--accent); }
    .range { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.9rem; padding-left: 0.6rem; border-left: 2px solid var(--line); }
    .line { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .line label { white-space: nowrap; }
    .small { width: 8rem; }
    button.link { white-space: nowrap; background: none; border: none; color: var(--link); padding: 0 0.2rem; height: auto; }
    .err { color: var(--danger); font-size: 0.82rem; margin: 0; flex-basis: 100%; }
  `,
})
export class QuantityInput implements OnInit {
  private readonly api = inject(Api);

  readonly q = input.required<Quantity>();
  readonly labels = input<Record<string, string>>({});
  /** The property (ID or key), for the units it is used with. */
  readonly property = input<string>('');
  // Not `change`: the DOM event of that name bubbles up to the host too.
  readonly edited = output<Partial<Quantity>>();

  private readonly suggestions = inject(UnitSuggestions);
  protected readonly units = signal<RecentUnit[]>(recentUnits());
  protected readonly used = signal<UnitUse[]>([]);
  /** Recent units not already offered as used with this property. */
  protected readonly recent = computed(() => this.units().filter((u) => !this.used().some((x) => x.id === u.id)));
  protected readonly rangeOpen = signal(false);
  protected readonly rangeError = signal('');
  private readonly unitLabels = signal<Record<string, string>>({});

  protected readonly amountText = computed(() => this.q().amount);
  protected readonly amountOk = computed(() => parseDecimal(this.q().amount) !== undefined);
  protected readonly unitLabel = computed(() => {
    const u = this.q().unit;
    return u
      ? (this.labels()[u] ?? this.unitLabels()[u] ?? this.units().find((r) => r.id === u)?.label ?? this.used().find((r) => r.id === u)?.label)
      : undefined;
  });
  /** The tolerance, when the bounds are symmetric around the amount. */
  protected readonly sym = computed(() => {
    const { amount, bounds } = this.q();
    const a = parseDecimal(amount);
    return a && bounds ? tolerance(a, bounds.lower, bounds.upper) : undefined;
  });

  ngOnInit(): void {
    if (this.q().bounds) this.rangeOpen.set(!this.sym());
    if (this.property()) this.suggestions.units(this.property()).then((u) => this.used.set(u));
  }

  protected setAmount(text: string): void {
    const a = parseDecimal(text);
    const t = this.sym();
    // Keep a symmetric range around the new amount.
    if (a && t) this.edited.emit({ amount: a, bounds: { lower: sub(a, t), upper: add(a, t) } });
    else this.edited.emit({ amount: a ?? text });
  }

  protected async setUnit(id: string): Promise<void> {
    this.edited.emit({ unit: id || undefined });
    if (!id) return;
    let label = this.labels()[id] ?? this.unitLabels()[id];
    if (!label) {
      try {
        label = (await this.api.labels([id])).labels[id]?.value ?? id;
      } catch {
        label = id;
      }
      this.unitLabels.update((l) => ({ ...l, [id]: label }));
    }
    this.units.set(remember({ id, label }));
  }

  protected setTolerance(text: string): void {
    if (!text.trim()) return this.clearBounds();
    const t = parseDecimal(text);
    const a = parseDecimal(this.q().amount);
    if (!t || t.startsWith('-')) return this.rangeError.set('± takes a positive number.');
    if (!a) return this.rangeError.set('Write the amount first.');
    this.rangeError.set('');
    this.edited.emit({ bounds: { lower: sub(a, t), upper: add(a, t) } });
  }

  protected setBound(which: 'lower' | 'upper', text: string): void {
    const v = parseDecimal(text);
    const a = parseDecimal(this.q().amount);
    if (!v) return this.rangeError.set('Bounds are numbers, e.g. 1.45.');
    if (!a) return this.rangeError.set('Write the amount first.');
    const bounds = { lower: this.q().bounds?.lower ?? a, upper: this.q().bounds?.upper ?? a, [which]: v };
    if (compare(bounds.lower, a) > 0 || compare(a, bounds.upper) > 0) {
      this.rangeError.set(`The amount must lie in the range: ${bounds.lower} ≤ ${a} ≤ ${bounds.upper}.`);
    } else {
      this.rangeError.set('');
    }
    this.edited.emit({ bounds });
  }

  protected clearBounds(): void {
    this.rangeError.set('');
    this.edited.emit({ bounds: undefined });
  }

  protected str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
