import { describe, expect, it } from 'vitest';

import { precisionForZoom, roundTo, zoomForPrecision } from './map-picker';

describe('map picker', () => {
  it('rounds to the precision', () => {
    expect(roundTo(41.0082376, 0.001)).toBe(41.008);
    expect(roundTo(28.97839, 0.0001)).toBe(28.9784);
    expect(roundTo(-12.46, 1)).toBe(-12);
  });
  it('zoom and precision go together', () => {
    for (const z of [2, 5, 8, 11, 14, 17]) {
      expect(precisionForZoom(zoomForPrecision(precisionForZoom(z)))).toBe(precisionForZoom(z));
    }
  });
});
