import { describe, expect, it } from 'vitest';

import { reportRows } from './schema-report';

describe('reportRows', () => {
  it('gives ID, label and address, under the path of the panel', () => {
    expect(reportRows([{ id: 'E1', label: { lang: 'en', value: '=x' } }, { id: 'E2' }], 'https://example.org/olobase/')).toEqual([
      ['item', 'label', 'url'],
      ['E1', "'=x", 'https://example.org/olobase/entity/E1'],
      ['E2', '', 'https://example.org/olobase/entity/E2'],
    ]);
  });
  it('says who else has an external ID', () => {
    expect(reportRows([{ id: 'E1', value: 'Q1', same_as: [{ id: 'E2' }, { id: 'E3' }] }], 'http://localhost/')).toEqual([
      ['item', 'label', 'url', 'value', 'also'],
      ['E1', '', 'http://localhost/entity/E1', 'Q1', 'E2 E3'],
    ]);
  });
});
