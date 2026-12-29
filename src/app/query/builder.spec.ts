import { describe, expect, it } from 'vitest';

import { BuilderSpec, Condition, NAME, Op, buildQuery, emptySpec, isEmpty, opsFor, valueProblem } from './builder';
import { Model, problems } from './model';

const model = new Model({
  properties: [
    { id: 'P1', key: 'instance_of', datatype: 'item' },
    { id: 'P2', key: 'date_of_birth', datatype: 'time' },
    { id: 'P3', key: 'population', datatype: 'quantity' },
    { id: 'P4', key: 'nickname', datatype: 'text' },
    { id: 'P5', key: 'wikidata_id', datatype: 'external_id' },
    { id: 'P6', key: 'website', datatype: 'url' },
    { id: 'P7', key: 'item', datatype: 'string' },
    { id: 'P8', key: 'coordinates', datatype: 'globe_coordinate' },
  ],
  schemas: [
    { id: 'S1', applies_to: { P1: ['E3'] }, fields: [] },
    { id: 'S2', applies_to: { P1: ['E3', 'E4'] }, fields: [] },
    { id: 'S3', applies_to: { P1: ['E3'], P7: ['E4'] }, fields: [] },
  ],
});
const cond = (property: string, op: Op, value = ''): Condition => ({ key: 0, property, op, value });
const build = (s: Partial<BuilderSpec>) => buildQuery({ ...emptySpec(), ...s }, model);

describe('buildQuery', () => {
  it('starts from all items', () => {
    expect(isEmpty(emptySpec())).toBe(true);
    expect(build({})).toBe('SELECT ?item WHERE {\n  ?item a ob:Item .\n}\nLIMIT 100\n');
  });

  it('restricts to a schema', () => {
    expect(build({ schema: 'S1' })).toContain('{\n  ?item obd:P1 obe:E3 .\n}');
    expect(build({ schema: 'S2' })).toContain('SELECT DISTINCT ?item WHERE {\n  VALUES ?type { obe:E3 obe:E4 }\n  ?item obd:P1 ?type .');
    expect(build({ schema: 'S3' })).toContain('{ ?item obd:P1 obe:E3 . } UNION { ?item obd:P7 obe:E4 . }');
  });

  it('includes subtypes if the schema does', () => {
    const schemas = [
      { id: 'S1', applies_to: { P1: ['E3'] }, include_subtypes: true, fields: [] },
      { id: 'S2', applies_to: { P1: ['E3', 'E4'] }, include_subtypes: true, fields: [] },
    ];
    const q = (schema: string, subtype_property?: string) =>
      buildQuery({ ...emptySpec(), schema }, new Model({ ...model.data, schemas, subtype_property }));
    expect(q('S1', 'P9')).toContain('SELECT DISTINCT ?item WHERE {\n  ?item obd:P1/obd:P9* obe:E3 .\n}');
    expect(q('S2', 'P9')).toContain('?item obd:P1/obd:P9* ?type .');
    // No such property yet, so there are no subtypes.
    expect(q('S1')).toContain('SELECT ?item WHERE {\n  ?item obd:P1 obe:E3 .\n}');
  });

  it('makes a range of two tests on one property and shows the value that passed', () => {
    const q = build({ conditions: [cond('P3', 'ge', '1000'), cond('P3', 'lt', '5000')], columns: ['P3'], sort: 'P3', descending: true });
    expect(q).toBe(
      'SELECT ?item ?population WHERE {\n  ?item obd:P3 ?population .\n  FILTER(?population >= 1000)\n  FILTER(?population < 5000)\n}\nORDER BY DESC(?population)\nLIMIT 100\n',
    );
  });

  it('writes values by datatype', () => {
    expect(build({ conditions: [cond('P1', 'is', 'E3')] })).toContain('?item obd:P1 obe:E3 .');
    expect(build({ conditions: [cond('P5', 'is', 'Q"4\\2')] })).toContain('?item obd:P5 "Q\\"4\\\\2" .');
    expect(build({ conditions: [cond('P6', 'is', 'https://a.org/x')] })).toContain('?item obd:P6 <https://a.org/x> .');
    expect(build({ conditions: [cond('P4', 'is', 'Ada')] })).toContain('FILTER(STR(?nickname) = "Ada")');
    expect(build({ conditions: [cond('P2', 'before', '1900')] })).toContain('?date_of_birth < "1900"^^xsd:gYear');
    expect(build({ conditions: [cond('P2', 'from', '1815-12')] })).toContain('>= "1815-12"^^xsd:gYearMonth');
    expect(build({ conditions: [cond('P2', 'in', '-0044-03-05')] })).toContain('YEAR(?date_of_birth) = -44 && MONTH(?date_of_birth) = 3 && DAY(?date_of_birth) = 5');
    expect(build({ conditions: [cond(NAME, 'contains', 'ist')] })).toContain('?item rdfs:label ?name .\n  FILTER(CONTAINS(REPLACE(LCASE(STR(?name)), "i\\u0307|ı", "i"), "ist"))');
  });

  it('treats the Turkish letters i as one', () => {
    const filter = (v: string) => /FILTER.*/.exec(build({ conditions: [cond(NAME, 'contains', v)] }))![0];
    for (const v of ['İSTANBUL', 'ISTANBUL', 'ıstanbul', 'İstanbul'.normalize('NFD')]) expect(filter(v)).toBe(filter('istanbul'));
    // No i, no need for the longer test.
    expect(filter('Ada')).toBe('FILTER(CONTAINS(LCASE(STR(?name)), "ada"))');
  });

  it('keeps labels and texts in the chosen languages', () => {
    const inLangs = (c: Condition, ...langs: string[]) => ({ ...c, langs });
    expect(build({ conditions: [inLangs(cond(NAME, 'contains', 'ada'), 'tr', 'en')] })).toBe(
      'SELECT DISTINCT ?item WHERE {\n  ?item rdfs:label ?name .\n  FILTER(LANGMATCHES(LANG(?name), "tr") || LANGMATCHES(LANG(?name), "en"))\n  FILTER(CONTAINS(LCASE(STR(?name)), "ada"))\n}\nLIMIT 100\n',
    );
    // Two languages in two conditions are about two labels of the item.
    const two = build({ conditions: [inLangs(cond(NAME, 'is', 'şehir'), 'tr'), inLangs(cond(NAME, 'is', 'city'), 'en')] });
    expect(two).toContain('?item rdfs:label ?name .');
    expect(two).toContain('?item rdfs:label ?name_en .\n  FILTER(LANGMATCHES(LANG(?name_en), "en"))\n  FILTER(STR(?name_en) = "city")');
    expect(build({ conditions: [inLangs(cond(NAME, 'none'), 'de')] })).toContain(
      '?item a ob:Item .\n  FILTER NOT EXISTS { ?item rdfs:label ?no_name . FILTER(LANGMATCHES(LANG(?no_name), "de")) }',
    );
    expect(build({ conditions: [inLangs(cond('P4', 'any'), 'tr')], columns: ['P4'] })).toContain('SELECT ?item ?nickname WHERE {\n  ?item obd:P4 ?nickname .\n  FILTER(LANGMATCHES');
    // Not a language, or a datatype without one.
    expect(build({ conditions: [inLangs(cond(NAME, 'is', 'x'), '") . }')] })).not.toContain('LANG');
    expect(build({ conditions: [inLangs(cond('P5', 'contains', 'x'), 'tr')] })).not.toContain('LANG');
  });

  it('has languages for each column', () => {
    const q = build({ columns: ['P1', 'P4', 'P3'], columnLangs: { [NAME]: ['de'], P1: [], P4: ['tr', 'en'], P3: ['de'] } });
    expect(q).toBe(
      'SELECT ?item ?itemLabel ?instance_of ?nickname ?population WHERE {\n  ?item a ob:Item .\n' +
        '  OPTIONAL { ?item rdfs:label ?itemLabel . FILTER(LANG(?itemLabel) = "de") }\n' +
        '  OPTIONAL { ?item obd:P1 ?instance_of }\n' +
        '  OPTIONAL { ?item obd:P4 ?nickname . FILTER(LANGMATCHES(LANG(?nickname), "tr")) }\n' +
        '  OPTIONAL { ?item obd:P4 ?nickname . FILTER(LANGMATCHES(LANG(?nickname), "en")) }\n' +
        '  OPTIONAL { ?item obd:P3 ?population }\n}\nLIMIT 100\n',
    );
    expect(build({ columns: ['P1'], columnLangs: { P1: ['tr'] } })).toContain('SELECT ?item ?instance_of ?instance_ofLabel WHERE');
    expect(isEmpty({ ...emptySpec(), columnLangs: { [NAME]: [] } })).toBe(true);
    expect(isEmpty({ ...emptySpec(), columnLangs: { [NAME]: ['de'] } })).toBe(false);
  });

  it('leaves items without a name in the language out when asked to', () => {
    const one = build({ columnLangs: { [NAME]: ['fr'] }, required: [NAME] });
    expect(one).toBe('SELECT ?item ?itemLabel WHERE {\n  ?item a ob:Item .\n  ?item rdfs:label ?itemLabel .\n  FILTER(LANG(?itemLabel) = "fr")\n}\nLIMIT 100\n');
    // The first language that has one still wins.
    const two = build({ columnLangs: { [NAME]: ['fr', 'de'] }, required: [NAME] });
    expect(two).toContain('FILTER(LANG(?itemLabel) = "fr") }\n  OPTIONAL { ?item rdfs:label ?itemLabel . FILTER(LANG(?itemLabel) = "de") }\n  FILTER(BOUND(?itemLabel))');
    const others = build({ columns: ['P1', 'P4'], columnLangs: { P1: ['fr'], P4: ['tr'] }, required: ['P1', 'P4'] });
    expect(others).toContain('?item obd:P1 ?instance_of .\n  ?instance_of rdfs:label ?instance_ofLabel .\n  FILTER(LANG(?instance_ofLabel) = "fr")');
    expect(others).toContain('?item obd:P4 ?nickname .\n  FILTER(LANGMATCHES(LANG(?nickname), "tr"))');
    // Without a language the box has no meaning.
    expect(build({ required: [NAME] })).toBe(build({}));
  });

  it('fills name columns from the next language', () => {
    expect(build({ labels: 'tr,en' })).toContain(
      'OPTIONAL { ?item rdfs:label ?itemLabel . FILTER(LANG(?itemLabel) = "tr") }\n  OPTIONAL { ?item rdfs:label ?itemLabel . FILTER(LANG(?itemLabel) = "en") }',
    );
  });

  it('keeps items without the value for negative conditions', () => {
    const q = build({ conditions: [cond('P1', 'is_not', 'E3'), cond('P8', 'none')] });
    expect(q).toContain('?item a ob:Item .\n  FILTER NOT EXISTS { ?item obd:P1 obe:E3 }\n  FILTER NOT EXISTS { ?item obd:P8 ?no_P8 }');
  });

  it('leaves out conditions that are not finished', () => {
    const conditions = [cond('P1', 'is'), cond('', 'any'), cond('P3', 'gt', 'many'), cond('P2', 'in', '2023-02-30'), cond('P6', 'is', 'a> . ?s ?p <b')];
    expect(build({ conditions })).toBe(build({}));
    expect(valueProblem(cond('P2', 'in', '2024-02-29'), model)).toBe('');
  });

  it('adds labels, counts, and keeps variable names apart', () => {
    const q = build({ columns: ['P1', 'P7'], labels: 'en', sort: NAME });
    expect(q).toContain('SELECT ?item ?itemLabel ?instance_of ?instance_ofLabel ?item_P7 WHERE');
    expect(q).toContain('ORDER BY ?itemLabel');
    // Outside, an item without a value would get every label there is.
    expect(q).toContain('OPTIONAL { ?item obd:P1 ?instance_of . OPTIONAL { ?instance_of rdfs:label ?instance_ofLabel . FILTER(LANG(?instance_ofLabel) = "en") } }');
    expect(build({ schema: 'S1', count: true, columns: ['P3'], sort: 'P3' })).toBe(
      'SELECT (COUNT(DISTINCT ?item) AS ?count) WHERE {\n  ?item obd:P1 obe:E3 .\n}\n',
    );
    expect(problems(q, model)).toEqual([]);
  });

  it('offers only presence tests for unknown datatypes', () => {
    expect(opsFor(undefined)).toEqual(['any', 'none']);
    expect(opsFor('globe_coordinate')).toEqual(['any', 'none']);
  });
});
