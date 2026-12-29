import { describe, expect, it } from 'vitest';

import { ListEntry } from '../core/models';
import { quickSources } from './reference-suggestions';

const p = (id: string, key: string, datatype: ListEntry['datatype'], label = key.replaceAll('_', ' ')) =>
  ({ id, key, kind: 'property', datatype, label: { lang: 'en', value: label } }) as ListEntry;

describe('quickSources', () => {
  const all = [p('P10', 'page', 'string'), p('P11', 'stated_in', 'item'), p('P9', 'official_website', 'url')];
  it('offers a web address, creating its property, then what is used most', () => {
    expect(quickSources(['P11', 'P10', 'P99'], all)).toEqual([
      { label: 'Web address', property: 'reference_url', datatype: 'url' },
      { label: 'stated in', property: 'stated_in', datatype: 'item' },
      { label: 'page', property: 'page', datatype: 'string' },
    ]);
    expect(quickSources([], all).map((q) => q.property)).toEqual(['reference_url']);
  });
  it('names the web address once', () => {
    const web = p('P20', 'reference_url', 'url');
    expect(quickSources(['P20', 'P10'], [...all, web]).map((q) => q.property)).toEqual(['reference_url', 'page']);
    // This installation uses another property for it.
    expect(quickSources(['P9'], all).map((q) => q.property)).toEqual(['official_website']);
  });
});
