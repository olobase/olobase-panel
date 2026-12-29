import { Statement } from '../core/models';
import { findingText } from '../view/schema-report';
import { FormSchema, applicable, expectations, expectedLanguages, targets } from './schema-form';

const is = (id: string, rank: Statement['rank'] = 'normal'): Statement => ({ rank, value: { type: 'item', value: id } });

const schema = (over: Partial<FormSchema> = {}): FormSchema => ({
  id: 'S1',
  label: 'Event',
  appliesTo: { instance_of: ['E1'] },
  includeSubtypes: false,
  languages: [],
  fields: [{ property: 'location', type: 'item', target: { instance_of: ['E4'] } }],
  ...over,
});

describe('schemas in the item form', () => {
  it('does not count deprecated types, like the server', () => {
    expect(applicable([schema()], { instance_of: [is('E1')] }, {}).length).toBe(1);
    expect(applicable([schema()], { instance_of: [is('E1', 'deprecated')] }, {}).length).toBe(0);
  });

  it('sees subtypes only if the schema asks for them', () => {
    const statements = { instance_of: [is('E3')] };
    const up = { E3: ['E1', 'E2'] };
    expect(applicable([schema()], statements, up).length).toBe(0);
    expect(applicable([schema({ includeSubtypes: true })], statements, up).length).toBe(1);
    expect(applicable([schema({ includeSubtypes: true })], statements, {}).length).toBe(0);
  });

  it('merges what several schemas expect', () => {
    const a = schema({ languages: ['en', 'tr'] });
    const b = schema({ id: 'S2', label: 'Concert', languages: ['tr', 'de'], includeSubtypes: true, fields: [{ property: 'location', type: 'item', reference: true }] });
    expect(expectations([a, b]).get('location')).toEqual({ required: false, multiple: true, reference: true, schemas: ['Event', 'Concert'] });
    expect(expectedLanguages([a, b])).toEqual(['en', 'tr', 'de']);
  });

  it('suggests subtypes of a target if a schema that names it includes them', () => {
    expect(targets([schema()], 'location')).toEqual({ types: ['E4'], subtypes: false });
    expect(targets([schema({ includeSubtypes: true })], 'location')).toEqual({ types: ['E4'], subtypes: true });
    expect(targets([schema()], 'start')).toEqual({ types: [], subtypes: false });
  });
});

describe('report findings', () => {
  const label = (p: string) => ({ P2: 'start date', P3: 'location', P5: 'role' })[p] ?? p;
  it('are said in words', () => {
    expect(findingText({ id: 1, code: 'required_missing', property: 'P2', items: 3 }, label)).toBe('No start date');
    expect(findingText({ id: 1, code: 'required_missing', property: 'P3', qualifier: 'P5', items: 3 }, label)).toBe('location without role');
    expect(findingText({ id: 1, code: 'label_missing', lang: 'tr', items: 3 }, label)).toBe('No label in tr');
  });
});
