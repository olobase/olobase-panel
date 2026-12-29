import { describe, expect, it } from 'vitest';

import { Model, keyHints, problems, triples } from './model';

const model = new Model({
  properties: [
    { id: 'P1', key: 'instance_of', datatype: 'item', label: { lang: 'en', value: 'instance of' } },
    { id: 'P2', key: 'start_date', datatype: 'time' },
    { id: 'P3', key: 'location', datatype: 'item' },
    { id: 'P4', key: 'role', datatype: 'string' },
  ],
  schemas: [
    {
      id: 'S1',
      label: { lang: 'en', value: 'Event' },
      applies_to: { P1: ['E3'] },
      fields: [
        { property: 'P2', type: 'time', required: true },
        { property: 'P3', type: 'item', qualifiers: [{ property: 'P4', type: 'string' }] },
      ],
    },
  ],
});

describe('subtypes', () => {
  const schema = { ...model.data.schemas[0], include_subtypes: true, fields: [{ property: 'P3', type: 'item' as const, target: { P1: ['E4'] } }] };
  const sub = new Model({ ...model.data, schemas: [schema], subtype_property: 'P9' });
  it('knows the schema of a type stated with its subtypes', () => {
    for (const p of ['obd:P1', 'obd:P1/obd:P9*']) expect(sub.schemasFor(`SELECT * WHERE { ?e ${p} obe:E3 . ?e `, '?e')).toHaveLength(1);
    expect(sub.schemasFor('SELECT * WHERE { ?e obd:P1/obd:P3* obe:E3 . ?e ', '?e')).toEqual([]);
    expect(sub.targetsOf('P3')).toEqual({ targets: ['E4'], subtypes: true });
  });
});

describe('triples', () => {
  it('follows ; and , and skips filters', () => {
    expect(triples('SELECT * WHERE { ?e obd:P1 obe:E3 ; obp:P3 ?st , ?st2 . FILTER(?x = 1) ?st obv:P3 ?o }')).toEqual([
      ['?e', 'obd:P1', 'obe:E3'],
      ['?e', 'obp:P3', '?st'],
      ['?e', 'obp:P3', '?st2'],
      ['?st', 'obv:P3', '?o'],
    ]);
  });
});

describe('keyHints', () => {
  it('names the properties of a query, but not in strings or for unknown ones', () => {
    const q = 'SELECT * { ?e obd:P1/obd:P3* ?x ; obp:P2 ?s ; obd:P99 ?y ; rdfs:label "obd:P1" }';
    const hints = keyHints(q, model);
    expect(hints.map((h) => h.key)).toEqual(['instance_of', 'location', 'start_date']);
    expect(q.slice(0, hints[2].at).endsWith('obp:P2')).toBe(true);
  });
});

describe('Model', () => {
  const q = 'SELECT * WHERE { ?e obd:P1 obe:E3 ; obp:P3 ?st . ?st ob:reference ?ref . ';
  it('finds the schemas stated for a subject', () => {
    expect(model.schemasFor(q, '?e').map((s) => s.id)).toEqual(['S1']);
    expect(model.schemasFor(q, '?st')).toEqual([]);
  });
  it('knows statement and reference nodes', () => {
    expect(model.nodeOf(q, '?st')).toEqual({ property: 'P3', reference: false });
    expect(model.nodeOf(q, '?ref')).toEqual({ property: 'P3', reference: true });
    expect(model.nodeOf(q, '?e')).toBeNull();
  });
  it('describes properties', () => {
    expect(model.describe('P1')).toBe('instance of (instance_of) · item');
  });
});

describe('problems', () => {
  it('flags keys, unknown IDs and non-property IDs', () => {
    const p = problems('SELECT * WHERE { ?e obd:instance_of obe:E3 ; obd:P99 ?x ; obv:E3 ?y ; obd:P1 ?z }', model);
    expect(p.map((x) => [x.severity, x.fix ?? ''])).toEqual([
      ['error', 'obd:P1'],
      ['warning', ''],
      ['error', ''],
    ]);
  });
});
