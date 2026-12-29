import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';

import { Value } from '../core/models';
import {
  Calendar,
  MONTHS,
  PRECISIONS,
  TimeParts,
  beforeGregorianReform,
  daysInMonth,
  describe,
  formatTime,
  fromEra,
  julianToGregorian,
  parseTime,
  rank,
  toEra,
  type Precision,
} from './time-parts';

type Time = Extract<Value, { type: 'time' }>;

/** The precision a typed date suggests: `1843` → year, `1843-07` → month, … */
function precisionOf(value: string): Precision | undefined {
  const v = value.replace(/^[+-]/, '');
  if (/^\d{4,}$/.test(v)) return 'year';
  if (/^\d{4,}-\d{2}$/.test(v)) return 'month';
  if (/^\d{4,}-\d{2}-\d{2}$/.test(v)) return 'day';
  if (/T\d{2}:\d{2}:\d{2}/.test(v)) return 'second';
  if (/T\d{2}:\d{2}/.test(v)) return 'minute';
  return undefined;
}

/**
 * A point in time, in the parts its precision needs: year (with BCE), month,
 * day, time of day. A calendar picker for Gregorian days, the Gregorian
 * equivalent of Julian days, and a readable preview.
 */
@Component({
  selector: 'ob-time-input',
  template: `
    <div class="row">
      <select class="precision" aria-label="Precision" (change)="setPrecision($any(str($event)))">
        @for (p of precisions; track p) { <option [value]="p" [selected]="p === t().precision">{{ p.replaceAll('_', ' ') }}</option> }
      </select>
      @if (raw()) {
        <input class="rawtext" type="text" placeholder="YYYY-MM-DD" aria-label="Date as text" [value]="t().value" (input)="setRaw(str($event))" />
      } @else {
        <input class="year" type="number" min="1" step="1" placeholder="Year" aria-label="Year"
          [value]="era().year ?? ''" (input)="setYear(str($event))" />
        <select class="era" aria-label="Era" (change)="setEra(str($event) === 'bce')">
          <option value="ce" [selected]="!era().bce">CE</option>
          <option value="bce" [selected]="era().bce">BCE</option>
        </select>
        @if (fine('month')) {
          <select class="month" aria-label="Month" (change)="set({ month: +str($event) })">
            @for (m of months; track m; let i = $index) { <option [value]="i + 1" [selected]="parts().month === i + 1">{{ m }}</option> }
          </select>
        }
        @if (fine('day')) {
          <select class="day" aria-label="Day" (change)="set({ day: +str($event) })">
            @for (d of days(); track d) { <option [value]="d" [selected]="parts().day === d">{{ d }}</option> }
          </select>
        }
        @if (fine('hour')) {
          <input class="clock" type="time" aria-label="Time (UTC)" [step]="t().precision === 'second' ? 1 : t().precision === 'minute' ? 60 : 3600"
            [value]="clock()" (change)="setClock(str($event))" />
          <span class="muted small">UTC</span>
        }
        @if (pickable()) {
          <button type="button" class="pick" title="Pick from a calendar" aria-label="Pick from a calendar" (click)="openPicker()">📅</button>
          <input #picker class="picker" type="date" tabindex="-1" aria-hidden="true" [value]="isoDay()" (change)="picked(str($event))" />
        }
      }
      <select class="calendar" aria-label="Calendar" (change)="setCalendar($any(str($event)))">
        <option value="gregorian" [selected]="t().calendar === 'gregorian'">Gregorian</option>
        <option value="julian" [selected]="t().calendar === 'julian'">Julian</option>
      </select>
      <button type="button" class="link" (click)="raw.set(!raw())">{{ raw() ? 'Fields' : 'Type' }}</button>
    </div>
    @if (preview(); as p) {
      <p class="preview">
        {{ p }}
        @if (gregorian(); as g) { <span class="muted"> · Gregorian: {{ g }}</span> }
      </p>
    }
    @if (reformHint()) {
      <p class="hint muted">Before 15 October 1582 dates are usually given in the Julian calendar.</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 0.25rem; flex: 1 1 22rem; min-width: 0; }
    .row { display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; position: relative; }
    .precision { width: 9rem; }
    .year { width: 6.5rem; }
    .era { width: 4.6rem; }
    .month { width: 8.2rem; }
    .day { width: 4.2rem; }
    .clock { width: 8rem; }
    .rawtext { width: 14rem; }
    .calendar { width: 7.5rem; }
    .pick { padding: 0 0.45rem; }
    .picker { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; right: 0; bottom: 0; }
    .preview { margin: 0; font-size: 0.88rem; }
    .hint { margin: 0; font-size: 0.82rem; }
    .small { font-size: 0.82rem; }
    button.link { background: none; border: none; color: var(--link); padding: 0 0.2rem; height: auto; }
  `,
})
export class TimeInput {
  readonly t = input.required<Time>();
  // Not `change`: the DOM event of that name bubbles up to the host too.
  readonly edited = output<Partial<Time>>();
  private readonly picker = viewChild<ElementRef<HTMLInputElement>>('picker');

  protected readonly precisions = PRECISIONS;
  protected readonly months = MONTHS;
  protected readonly raw = signal(false);

  protected readonly parts = computed(() => parseTime(this.t().value));
  protected readonly era = computed(() => {
    const y = this.parts().year;
    return y === null ? { year: null, bce: this.bce() } : toEra(y);
  });
  /** BCE chosen before a year is typed. */
  private readonly bce = signal(false);
  protected readonly days = computed(() => {
    const p = this.parts();
    const n = daysInMonth(p.year ?? 2000, p.month ?? 1, this.t().calendar as Calendar);
    return Array.from({ length: n }, (_, i) => i + 1);
  });
  protected readonly clock = computed(() => {
    const p = this.parts();
    const pad = (n?: number) => String(n ?? 0).padStart(2, '0');
    return this.t().precision === 'second' ? `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` : `${pad(p.hour)}:${pad(p.minute)}`;
  });
  protected readonly preview = computed(() => describe(this.parts(), this.t().precision));
  /** The same day in the Gregorian calendar, for Julian days. */
  protected readonly gregorian = computed(() => {
    const p = this.parts();
    if (this.t().calendar !== 'julian' || !this.fine('day') || p.year === null || !p.month || !p.day) return '';
    const g = julianToGregorian(p.year, p.month, p.day);
    return describe({ year: g.year, month: g.month, day: g.day }, 'day');
  });
  protected readonly reformHint = computed(
    () => this.t().calendar === 'gregorian' && this.fine('day') && beforeGregorianReform(this.parts()),
  );
  /** The browser's date picker knows Gregorian days of years 1–9999 only. */
  protected readonly pickable = computed(() => {
    const y = this.parts().year;
    return this.t().calendar === 'gregorian' && rank(this.t().precision) >= rank('year') && (y === null || (y >= 1 && y <= 9999));
  });
  protected readonly isoDay = computed(() => {
    const p = this.parts();
    return p.year && p.year >= 1 && p.year <= 9999 ? formatTime({ ...p, month: p.month ?? 1, day: p.day ?? 1 }, 'day') : '';
  });

  protected fine(p: string): boolean {
    return rank(this.t().precision) >= rank(p);
  }

  protected set(change: Partial<TimeParts>, precision = this.t().precision): void {
    const p = { ...this.parts(), ...change };
    // Keep the day valid when the month or year changes.
    if (p.year !== null && p.month && p.day) {
      p.day = Math.min(p.day, daysInMonth(p.year, p.month, this.t().calendar as Calendar));
    }
    this.emit({ value: formatTime(p, precision), precision });
  }

  /** Changes the calendar; a day the other calendar lacks (29 February) becomes the last one. */
  protected setCalendar(calendar: Calendar): void {
    const p = this.parts();
    if (p.year !== null && p.month && p.day && this.fine('day')) {
      const day = Math.min(p.day, daysInMonth(p.year, p.month, calendar));
      return this.emit({ calendar, value: formatTime({ ...p, day }, this.t().precision) });
    }
    this.emit({ calendar });
  }

  protected setYear(text: string): void {
    const n = Number(text);
    if (!text.trim() || !Number.isInteger(n) || n < 1) return this.emit({ value: '' });
    this.set({ year: fromEra(n, this.era().bce) });
  }

  protected setEra(bce: boolean): void {
    this.bce.set(bce);
    const e = this.era();
    if (e.year !== null) this.set({ year: fromEra(e.year, bce) });
  }

  protected setPrecision(precision: Precision): void {
    if (this.parts().year === null) return this.emit({ precision });
    this.set({}, precision);
  }

  protected setClock(text: string): void {
    const [h, m, s] = text.split(':').map(Number);
    this.set({ hour: h || 0, minute: m || 0, second: s || 0 });
  }

  protected setRaw(value: string): void {
    const precision = precisionOf(value);
    this.emit(precision ? { value, precision } : { value });
  }

  protected openPicker(): void {
    const el = this.picker()?.nativeElement;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  }

  protected picked(iso: string): void {
    const p = parseTime(iso);
    if (p.year === null) return;
    const precision = rank(this.t().precision) >= rank('day') ? this.t().precision : 'day';
    this.set({ year: p.year, month: p.month, day: p.day }, precision);
  }

  protected emit(change: Partial<Time>): void {
    this.edited.emit(change);
  }

  protected str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
