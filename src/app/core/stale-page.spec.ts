import { isMissingPart, mayReload } from './stale-page';

describe('stale page', () => {
  it('knows the error of a missing part in every browser', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x.org/chunk-A.js',
      'error loading dynamically imported module: https://x.org/chunk-A.js',
      'Importing a module script failed.',
    ])
      expect(isMissingPart(new TypeError(message))).toBe(true);
    expect(isMissingPart(new Error('Failed to fetch'))).toBe(false);
    expect(isMissingPart('text')).toBe(false);
  });

  it('does not load the page again in a loop', () => {
    const kept = new Map<string, string>();
    const store = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    };
    expect(mayReload(store, 1_000_000)).toBe(true);
    expect(mayReload(store, 1_005_000)).toBe(false);
    expect(mayReload(store, 1_040_000)).toBe(true);
  });
});
