import { describe, expect, it } from 'vitest';

import { BuilderSpec, Condition, NAME, Op, buildQuery, emptySpec } from './builder';
import { readQuery } from './builder-read';
import { Model } from './model';

const model = new Model({
  properties: [
    { id: 'P1', key: 'instance_of', datatype: 'item' },
    { id: 'P2', key: 'start_date', datatype: 'time' },
    { id: 'P3', key: 'population', datatype: 'quantity' },
    { id: 'P4', key: 'nickname', datatype: 'text' },
    { id: 'P5', key: 'wikidata_id', datatype: 'external_id' },
    { id: 'P6', key: 'website', datatype: 'url' },
    { id: 'P7', key: 'location', datatype: 'item' },
    { id: 'P8', key: 'coordinates', datatype: 'globe_coordinate' },
  ],
  schemas: [
    { id: 'S1', applies_to: { P1: ['E3'] }, fields: [] },
    { id: 'S2', applies_to: { P1: ['E3', 'E4'] }, fields: [] },
  ],
});
let key = 0;
const cond = (property: string, op: Op, value = '', langs?: string[]): Condition => ({ key: ++key, property, op, value, ...(langs ? { langs } : {}) });
const spec = (s: Partial<BuilderSpec>): BuilderSpec => ({ ...emptySpec(), ...s });
const read = (q: string) => readQuery(q, model, [{ prefix: 'obd', iri: 'http://x/direct/' }]);

describe('readQuery', () => {
  it('reads what the builder writes', () => {
    const specs: Partial<BuilderSpec>[] = [
      {},
      { schema: 'S1', limit: 0 },
      { schema: 'S2', columns: ['P7'] },
      { schema: 'S1', count: true, conditions: [cond('P3', 'gt', '5')] },
      { conditions: [cond('P3', 'ge', '1000'), cond('P3', 'lt', '-2.5')], columns: ['P3'], sort: 'P3', descending: true },
      { conditions: [cond('P1', 'is', 'E9'), cond('P5', 'is', 'Q"4\\2'), cond('P6', 'is', 'https://a.org/x')] },
      { conditions: [cond('P5', 'starts', 'q4'), cond('P6', 'contains', 'example.org')] },
      { conditions: [cond('P2', 'from', '1815'), cond('P2', 'before', '1900-02')] },
      { conditions: [cond('P2', 'in', '2027')], sort: 'P2' },
      { conditions: [cond('P2', 'in', '-0044-03-05')], columns: ['P2'] },
      { conditions: [cond(NAME, 'contains', 'istanbul'), cond(NAME, 'starts', 'ada')] },
      { conditions: [cond(NAME, 'contains', 'ada', ['tr', 'en'])], sort: NAME },
      { conditions: [cond(NAME, 'is', 'şehir', ['tr']), cond(NAME, 'is', 'City', ['en'])] },
      { conditions: [cond('P4', 'any', '', ['tr'])], columns: ['P4'] },
      { conditions: [cond('P1', 'is_not', 'E3'), cond('P8', 'none'), cond(NAME, 'none', '', ['de'])] },
      { columnLangs: { [NAME]: ['fr'] }, required: [NAME], sort: NAME },
      { columnLangs: { [NAME]: ['fr', 'de'] }, required: [NAME] },
      { schema: 'S1', columns: ['P7', 'P4', 'P3'], columnLangs: { [NAME]: ['de'], P7: ['tr', 'en'], P4: ['tr', 'en'] } },
      { schema: 'S1', columns: ['P7', 'P4'], columnLangs: { P7: ['fr'], P4: ['tr'] }, required: ['P7', 'P4'] },
      { schema: 'S1', columns: ['P7'], columnLangs: { P7: ['fr', 'en'] }, required: ['P7'] },
      { conditions: [cond('P7', 'any')], columns: ['P7'], columnLangs: { P7: ['fr'] } },
      { schema: 'S1', sort: NAME },
      { schema: 'S1', sort: 'P2' },
    ];
    for (const s of specs) {
      const text = buildQuery(spec(s), model);
      const back = read(text);
      expect(back, text).not.toBeNull();
      // The same lines: required ones in any order, OPTIONAL in the same one. A
      // value to sort by comes back as a column, so its rows need no DISTINCT.
      const lines = (q: string) => q.replace('SELECT DISTINCT', 'SELECT').split('\n');
      const again = lines(buildQuery(back!, model));
      expect([...again].sort()).toEqual(lines(text).sort());
      expect(again.filter((l) => l.includes('OPTIONAL'))).toEqual(lines(text).filter((l) => l.includes('OPTIONAL')));
    }
  });

  it('reads subtypes only for a schema that includes them', () => {
    const sub = new Model({
      properties: [...model.data.properties, { id: 'P9', key: 'subclass_of', datatype: 'item' }],
      schemas: [
        { id: 'S1', applies_to: { P1: ['E3'] }, include_subtypes: true, fields: [] },
        { id: 'S2', applies_to: { P1: ['E3', 'E4'] }, include_subtypes: true, fields: [] },
        { id: 'S3', applies_to: { P1: ['E5'] }, fields: [] },
      ],
      subtype_property: 'P9',
    });
    const back = (q: string) => readQuery(q, sub);
    for (const s of ['S1', 'S2', 'S3']) expect(back(buildQuery(spec({ schema: s, columns: ['P7'] }), sub))).toMatchObject({ schema: s, columns: ['P7'], conditions: [] });
    // The exact type is a condition, not the schema.
    expect(back('SELECT ?item WHERE { ?item obd:P1 obe:E3 }')).toMatchObject({ schema: '', conditions: [{ property: 'P1', op: 'is', value: 'E3' }] });
    for (const path of ['obd:P1/obd:P9* obe:E5', 'obd:P1/obd:P7* obe:E3', 'obd:P1/obd:P9 obe:E3', 'obd:P7/obd:P9* obe:E3', 'obd:P1/obd:P9* ?t'])
      expect(back(`SELECT ?item WHERE { ?item ${path} }`), path).toBeNull();
  });

  it('fills the form as it was: boxes stay boxes', () => {
    const forms: Partial<BuilderSpec>[] = [
      { schema: 'S1', columns: ['P2', 'P4', 'P7'], columnLangs: { P4: ['en'], P7: ['en'] }, required: ['P4', 'P7'] },
      { schema: 'S1', columns: ['P7'], columnLangs: { [NAME]: ['tr'], P7: ['fr', 'en'] }, required: ['P7'] },
      { columns: ['P4', 'P7'], columnLangs: { P4: ['en'], P7: ['en'] }, required: ['P4', 'P7'] },
      { schema: 'S1', conditions: [{ key: 1, property: 'P7', op: 'any', value: '' }], columns: ['P7'], columnLangs: { P7: ['en'] } },
    ];
    for (const f of forms) {
      const back = read(buildQuery(spec(f), model))!;
      expect({ ...back, required: [...(back.required ?? [])].sort() }).toEqual({ ...spec(f), required: f.required ?? [] });
    }
  });

  it('reads a query written by hand', () => {
    const q = 'SELECT ?item ?itemLabel WHERE {\n  ?item obd:P1 obe:E3 .\n  ?item rdfs:label ?itemLabel .\n  FILTER(LANG(?itemLabel) = "fr")\n}\nLIMIT 100';
    expect(read(q)).toEqual(spec({ schema: 'S1', columnLangs: { [NAME]: ['fr'] }, required: [NAME] }));
    // Other names, shorthand, comments, a known prefix, a value on the left.
    const other = read(`PREFIX obd: <http://x/direct/>
      # Events
      select distinct ?event ?where ?date where {
        ?event obd:P1 obe:E3 ; obd:P2 ?date ; obd:P7 ?where
        filter (YEAR(?date) = 2027 && MONTH(?date) = 5)
        optional { ?event obd:P3 ?n . }
        filter contains(lcase(?name), 'ada') ?event rdfs:label ?name .
      } order by ?n`);
    expect(other).toMatchObject({ schema: 'S1', columns: ['P7', 'P2'], sort: 'P3', limit: 0 });
    expect(other!.conditions.map((c) => [c.property, c.op, c.value])).toEqual([['P2', 'in', '2027-05'], ['P7', 'any', ''], [NAME, 'contains', 'ada']]);
    expect(read('SELECT ?x WHERE { ?x obd:P3 ?n . FILTER(1000 < ?n) }')!.conditions).toMatchObject([{ property: 'P3', op: 'gt', value: '1000' }]);
  });

  it('reads nothing when a part does not fit', () => {
    const bad = [
      '', 'SELECT', 'ASK { ?item obd:P1 obe:E3 }', 'SELECT * WHERE { ?item obd:P1 obe:E3 }',
      // Two steps, paths, qualifiers, an unknown property
      'SELECT ?item WHERE { ?item obd:P7 ?w . ?w obd:P7 obe:E6 }',
      'SELECT ?item WHERE { ?item obd:P1/obd:P7 obe:E3 }',
      'SELECT ?item WHERE { ?item obp:P1 ?s . ?s obv:P1 obe:E3 }',
      'SELECT ?item WHERE { ?item obd:P99 ?x }',
      // Grouping, OFFSET, UNION, MINUS, BIND
      'SELECT ?w (COUNT(?item) AS ?n) WHERE { ?item obd:P7 ?w } GROUP BY ?w',
      'SELECT ?item WHERE { ?item obd:P1 obe:E3 } LIMIT 5 OFFSET 5',
      'SELECT ?item WHERE { { ?item obd:P1 obe:E3 } UNION { ?item obd:P1 obe:E4 } }',
      'SELECT ?item WHERE { ?item obd:P1 obe:E3 MINUS { ?item obd:P7 obe:E4 } }',
      // Tests the form does not have
      'SELECT ?item WHERE { ?item obd:P3 ?n . FILTER(?n > 5 || ?n < 2) }',
      'SELECT ?item WHERE { ?item obd:P3 ?n . FILTER(?n != 5) }',
      'SELECT ?item WHERE { ?item obd:P2 ?d . FILTER(YEAR(?d) > 2026) }',
      'SELECT ?item WHERE { ?item obd:P2 ?d . FILTER(?d > "2026"^^xsd:gYear) }',
      'SELECT ?item WHERE { ?item rdfs:label ?l . FILTER(CONTAINS(?l, "Ada")) }',
      'SELECT ?item WHERE { ?item rdfs:label ?l . FILTER(CONTAINS(LCASE(?l), "Ada")) }',
      // Two values of one property; one value for two properties
      'SELECT ?item WHERE { ?item obd:P3 ?a . ?item obd:P3 ?b . FILTER(?a > 5) FILTER(?b < 2) }',
      'SELECT ?item WHERE { ?item obd:P1 ?a . ?item obd:P7 ?a }',
      // A name in any language as a column; the name of a missing value
      'SELECT ?item ?l WHERE { ?item rdfs:label ?l }',
      'SELECT ?item ?wl WHERE { ?item obd:P1 obe:E3 . OPTIONAL { ?item obd:P7 ?w } OPTIONAL { ?w rdfs:label ?wl . FILTER(LANG(?wl) = "en") } }',
      // OPTIONAL first means something else
      'SELECT ?item ?n WHERE { OPTIONAL { ?item obd:P3 ?n } ?item obd:P1 obe:E3 }',
      // A prefix with another meaning
      'PREFIX obd: <http://y/> SELECT ?item WHERE { ?item obd:P1 obe:E3 }',
      // Something left over
      'SELECT ?item ?gone WHERE { ?item obd:P1 obe:E3 }',
      'SELECT ?item WHERE { ?item obd:P1 obe:E3 . OPTIONAL { ?item obd:P3 ?n } }',
      'SELECT ?item WHERE { ?item obd:P1 obe:E3 . FILTER(?x > 5) }',
      'SELECT ?item WHERE { ?item a ob:Item . ?item obd:P1 obe:E3 }',
      // Properties have names too; the form would ask for items only
      'SELECT ?item ?l WHERE { ?item rdfs:label ?l . FILTER(LANG(?l) = "en") }',
    ];
    for (const q of bad) expect(read(q), q).toBeNull();
  });
});
