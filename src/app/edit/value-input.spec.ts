import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { Snak } from '../core/models';
import { ValueInput } from './value-input';

function edit(snak: Snak, selector: string, value: string, event: string): Snak {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient()] });
  const f = TestBed.createComponent(ValueInput);
  f.componentRef.setInput('snak', snak);
  f.componentRef.setInput('datatype', snak.type);
  f.detectChanges();
  const el = f.nativeElement.querySelector(selector) as HTMLInputElement;
  el.value = value;
  el.dispatchEvent(new Event(event, { bubbles: true }));
  // Leaving a text field sends `change` as well.
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return f.componentInstance.snak();
}

describe('ValueInput', () => {
  it('keeps the browser’s own events out of the value', () => {
    const time: Snak = { type: 'time', value: '1791-12-26', precision: 'day', calendar: 'gregorian' };
    expect(edit(time, '.precision', 'year', 'change')).toEqual({ ...time, value: '1791', precision: 'year' });
    TestBed.resetTestingModule();
    const quantity: Snak = { type: 'quantity', amount: '5' };
    expect(edit(quantity, 'input', '7', 'input')).toEqual({ ...quantity, amount: '7' });
  });
});
