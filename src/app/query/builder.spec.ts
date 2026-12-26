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
    expect(build({ conditions: [cond(NAME, 'contains', 'ist')] })).toContain('?item rdfs:label ?name .\n  FILTER(CONTAINS(LCASE(STR(?name)), LCASE("ist")))');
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
