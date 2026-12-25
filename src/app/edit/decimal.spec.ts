import { describe, expect, it } from 'vitest';

import { add, compare, parseDecimal, sub, tolerance } from './decimal';

describe('decimal', () => {
  it('parses, with a comma as decimal mark', () => {
    expect(parseDecimal(' 1,5 ')).toBe('1.5');
    expect(parseDecimal('-12.50')).toBe('-12.50');
    expect(parseDecimal('1.000,5')).toBeUndefined();
    expect(parseDecimal('abc')).toBeUndefined();
  });
  it('adds and subtracts exactly', () => {
    expect(add('0.1', '0.2')).toBe('0.3');
    expect(sub('1.50', '0.05')).toBe('1.45');
    expect(sub('0.05', '1')).toBe('-0.95');
    expect(add('-0.5', '0.5')).toBe('0');
    expect(compare('1.0', '1')).toBe(0);
  });
  it('finds a symmetric tolerance', () => {
    expect(tolerance('1.50', '1.45', '1.55')).toBe('0.05');
    expect(tolerance('1.50', '1.40', '1.55')).toBeUndefined();
  });
});
