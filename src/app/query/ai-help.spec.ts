import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { AiAccess } from '../core/ai';
import { Api, ApiError } from '../core/api';
import { AiChoice, AiKey, SparqlHelp, SparqlHelpRequest } from '../core/models';
import { Settings } from '../core/settings';
import { AiHelp, titleFrom } from './ai-help';
import { lineDiff } from './line-diff';
import { QueryWorkspace } from './workspace';

let answer: (r: SparqlHelpRequest, signal?: AbortSignal) => Promise<SparqlHelp>;
const said = (query: string | null): SparqlHelp => ({
  query, explanation: 'x', check: query ? { ok: true } : null, provider: { id: 'p', name: 'P' }, model: 'm', usage: { input_tokens: 1, output_tokens: 1 },
});

describe('AiHelp', () => {
  let work: QueryWorkspace;
  let ai: AiHelp;
  let asked: SparqlHelpRequest[];
  let providers: AiChoice[];
  let keys: AiKey[];

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    asked = [];
    providers = [];
    keys = [];
    answer = async () => said('SELECT 2');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: Api, useValue: { aiProviders: async () => ({ providers }), aiKeys: async () => ({ keys, secrets: true }), aiSparql: (r: SparqlHelpRequest, s?: AbortSignal) => (asked.push(r), answer(r, s)) } },
        { provide: Settings, useValue: { server: signal('https://a.example.org'), token: signal('t'), lang: () => 'tr' } },
      ],
    });
    work = TestBed.inject(QueryWorkspace);
    work.open();
    ai = TestBed.inject(AiHelp);
  });

  it('writes straight into an empty tab', async () => {
    await ai.write(work.active(), 'all cities', false);
    expect(asked[0]).toMatchObject({ task: 'write', question: 'all cities', query: undefined, lang: 'tr' });
    expect(work.active()).toMatchObject({ title: 'all cities', text: 'SELECT 2' });
    expect(ai.current()?.query).toBe('applied');
  });

  it('never replaces a query without asking', async () => {
    const tab = work.active();
    work.patch(tab.id, { text: 'SELECT 1' });
    await ai.fix(work.active(), 'bad');
    expect(asked[0]).toMatchObject({ task: 'fix', query: 'SELECT 1', error: 'bad' });
    expect(work.active().text).toBe('SELECT 1');
    ai.apply(tab.id);
    expect(work.active().text).toBe('SELECT 2');
    // A new query goes to a tab of its own.
    await ai.write(work.active(), 'more', false);
    expect(work.tabs().map((t) => t.title)).toEqual(['Query 1', 'more']);
  });

  it('saves the question with the query', async () => {
    await ai.write(work.active(), 'all cities', false);
    expect(work.active().question).toBe('all cities');
    await ai.write(work.active(), 'only large ones', true);
    // Not used yet, so not part of it.
    expect(work.active().question).toBe('all cities');
    answer = async () => said('SELECT 3');
    await ai.write(work.active(), 'only large ones', true);
    ai.apply(work.activeId());
    await ai.fix(work.active(), 'bad', 'typed meanwhile');
    ai.apply(work.activeId());
    expect(work.active().question).toBe('all cities\nonly large ones');
    work.save(work.active(), 'Mine');
    expect(work.saved()[0].question).toBe('all cities\nonly large ones');
    work.close(work.activeId());
    work.openSaved(work.saved()[0]);
    expect(work.active().question).toBe('all cities\nonly large ones');
    // Another query in the same tab does not inherit it.
    work.patch(work.activeId(), { text: '', saved: undefined });
    work.openText('ASK {}');
    expect(work.active()).toMatchObject({ text: 'ASK {}', question: undefined });
  });

  it('keeps what was typed while the model was writing', async () => {
    let done!: (h: SparqlHelp) => void;
    answer = () => new Promise((r) => (done = r));
    const p = ai.write(work.active(), 'x', false);
    work.patch(work.active().id, { text: 'typed' });
    done(said('SELECT 2'));
    await p;
    expect(work.active().text).toBe('typed');
    expect(ai.current()?.query).toBe('shown');
  });

  it('explains errors and stops', async () => {
    answer = async () => { throw new ApiError(429, { code: 'too_many_requests', message: 'm', retry_after: 90 }); };
    await ai.explain(work.active());
    expect(ai.current()?.error).toContain('2 minutes');
    answer = (_, s) => new Promise((_r, no) => s!.addEventListener('abort', () => no(new Error('aborted'))));
    const p = ai.explain(work.active());
    ai.stop(work.active().id);
    await p;
    expect(ai.current()).toMatchObject({ busy: false, error: 'Stopped.' });
  });

  it('prefers a provider the user can use, and says when a key is missing', async () => {
    providers.push({ id: 'a', name: 'A', needs_key: true, model: 'a1' }, { id: 'b', name: 'B', needs_key: true, model: 'b1' });
    keys.push(
      { base_url: 'https://a', providers: [{ id: 'a', name: 'A' }], has_key: false, key_hint: null },
      { base_url: 'https://b', providers: [{ id: 'b', name: 'B' }], has_key: true, key_hint: null },
    );
    const access = TestBed.inject(AiAccess);
    access.refresh();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(access.provider()?.id).toBe('b');
    expect(access.model()).toBe('b1');
    expect(access.keyMissing()).toBe(false);
    expect(access.ready()).toBe(true);
    access.choose('a');
    expect(access.keyMissing()).toBe(true);
    await ai.write(work.active(), 'x', false);
    expect(asked[0]).toMatchObject({ provider: 'a', model: 'a1' });
    // The picked model belongs to its provider.
    access.pick('a2');
    expect(access.model()).toBe('a2');
    access.choose('b');
    expect(access.model()).toBe('b1');
    access.choose('a');
    expect(access.model()).toBe('a2');
  });

  it('shortens titles', () => {
    expect(titleFrom('  a \n b ')).toBe('a b');
    expect(titleFrom('x'.repeat(60))).toHaveLength(40);
  });
});

describe('lineDiff', () => {
  it('finds changed lines', () => {
    expect(lineDiff('a\nb\nc\n', 'a\nB\nc\nd').map((l) => l.kind[0] + l.text)).toEqual(['sa', 'rb', 'aB', 'sc', 'ad']);
    expect(lineDiff('a', 'a\n').every((l) => l.kind === 'same')).toBe(true);
  });
});
