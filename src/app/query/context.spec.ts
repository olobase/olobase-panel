import { describe, expect, it } from 'vitest';

import { contextAt, tokenize } from './context';

/** `|` marks the cursor. */
function at(text: string) {
  const pos = text.indexOf('|');
  return contextAt(text.replace('|', ''), pos);
}

describe('tokenize', () => {
  it('keeps strings, IRIs and names whole and drops comments', () => {
    const t = tokenize('?x <http://a/b> "a b"@en ; # note\n obd:P1 ?y.').map((t) => t.text);
    expect(t).toEqual(['?x', '<http://a/b>', '"a b"@en', ';', 'obd:P1', '?y', '.']);
  });
});

describe('contextAt', () => {
  it('predicate after a subject, with the earlier pattern as context', () => {
    const c = at('SELECT * WHERE { ?item obd:P1 obe:E5 . ?item |')!;
    expect(c.slot).toEqual({ kind: 'predicate', subject: '?item' });
    expect(c.word).toBe('');
    expect(c.query).toContain('?item obd:P1 obe:E5 .');
    expect(c.query).toContain('?item ?ob_c_value ?ob_c_o .');
  });

  it('the word being typed', () => {
    const c = at('SELECT * WHERE { ?item obd:P1 obe:E5 . ?item ob|')!;
    expect(c.word).toBe('ob');
    expect(c.slot.kind).toBe('predicate');
  });

  it('object after a predicate', () => {
    const c = at('SELECT * WHERE { ?item obd:P1 |')!;
    expect(c.slot).toEqual({ kind: 'object', subject: '?item', predicate: 'obd:P1' });
    expect(c.query).toContain('?item obd:P1 ?ob_c_value .');
  });

  it('after `;` and `,` the subject and predicate carry over', () => {
    expect(at('SELECT * WHERE { ?i obd:P1 obe:E5 ; |')!.slot).toEqual({ kind: 'predicate', subject: '?i' });
    expect(at('SELECT * WHERE { ?i obd:P1 obe:E5 , |')!.slot).toEqual({ kind: 'object', subject: '?i', predicate: 'obd:P1' });
  });

  it('closes open groups and keeps declared prefixes', () => {
    const c = at('PREFIX x: <http://x/>\nSELECT * WHERE { ?i x:p ?o . OPTIONAL { ?o |')!;
    expect(c.query.startsWith('PREFIX x: <http://x/>')).toBe(true);
    expect(c.query).toContain('OPTIONAL { }');
  });

  it('nothing to guess', () => {
    expect(at('SELECT * WHERE { |')).toBeNull();
    expect(at('SELECT * WHERE { ?i obd:P1 ?o |')).toBeNull();
    expect(at('SELECT * WHERE { FILTER(|')).toBeNull();
    expect(at('SELECT |')).toBeNull();
  });
});
