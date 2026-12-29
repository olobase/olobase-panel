import { describe, expect, it } from 'vitest';

import { csv, plainCell } from './download';

describe('csv', () => {
  it('quotes only what needs it', () => {
    expect(csv([['item', 'label'], ['E1', 'Ada, "the" first\nx'], ['E2', 'Şehir']])).toBe('item,label\r\nE1,"Ada, ""the"" first\nx"\r\nE2,Şehir\r\n');
  });
  it('keeps formulas from running in a spreadsheet', () => {
    expect(['=1+1', '+49', '-5', '@x', 'a=b', ''].map(plainCell)).toEqual(["'=1+1", "'+49", "'-5", "'@x", 'a=b', '']);
  });
});
