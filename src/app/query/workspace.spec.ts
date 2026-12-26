import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api, ApiError } from '../core/api';
import { SparqlResults } from '../core/models';
import { Settings } from '../core/settings';
import { QueryWorkspace, nextTitle } from './workspace';

let server = 'https://a.example.org';
let answer: (query: string, signal?: AbortSignal) => Promise<SparqlResults>;

function open(): QueryWorkspace {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: Api, useValue: { sparql: (q: string, s?: AbortSignal) => answer(q, s) } },
      { provide: Settings, useValue: { server: () => server } },
    ],
  });
  const w = TestBed.inject(QueryWorkspace);
  w.open();
  return w;
}

describe('QueryWorkspace', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    server = 'https://a.example.org';
  });

  it('names tabs with the lowest free number', () => {
    expect(nextTitle([])).toBe('Query 1');
    expect(nextTitle(['Query 1', 'Cities', 'Query 3'])).toBe('Query 2');
  });

  it('keeps tabs over a reload, per server', () => {
    const w = open();
    w.patch(w.active()!.id, { text: 'ASK {}' });
    w.add({ text: 'SELECT 2' });
    expect(open().tabs().map((t) => t.text)).toEqual(['ASK {}', 'SELECT 2']);
    server = 'https://b.example.org';
    expect(open().tabs().map((t) => t.text)).toEqual(['']);
  });

  it('puts a closed tab back in its place', () => {
    const w = open();
    const first = w.active()!;
    w.patch(first.id, { text: 'one' });
    w.add({ text: 'two' });
    const undo = w.close(first.id);
    expect(w.tabs().map((t) => t.text)).toEqual(['two']);
    undo();
    expect(w.tabs().map((t) => t.text)).toEqual(['one', 'two']);
    expect(w.active()!.id).toBe(first.id);
  });

  it('closing the last tab leaves an empty one', () => {
    const w = open();
    w.close(w.active()!.id);
    expect(w.tabs().map((t) => t.text)).toEqual(['']);
    expect(w.activeId()).toBe(w.tabs()[0].id);
  });

  it('saves, notices changes, and saves over the same query', () => {
    const w = open();
    const id = w.active()!.id;
    w.patch(id, { text: 'one' });
    expect(w.save(w.active()!, 'Mine')).toBe(true);
    expect(w.active()!.title).toBe('Mine');
    w.patch(id, { text: 'two' });
    expect(w.changed(w.active()!)).toBe(true);
    w.save(w.active()!);
    expect(w.saved().map((s) => [s.name, s.text])).toEqual([['Mine', 'two']]);
    w.save(w.active()!, 'Copy');
    expect(w.saved().map((s) => s.name)).toEqual(['Copy', 'Mine']);
  });

  it('does not lose what another window saved', () => {
    const a = open();
    a.patch(a.active()!.id, { text: 'a' });
    const key = 'olobase-queries:https://a.example.org';
    localStorage.setItem(key, JSON.stringify([{ id: 'x', name: 'Other window', text: 'b', updated: '2026-01-01T00:00:00Z' }]));
    a.save(a.active()!, 'Mine');
    expect(a.saved().map((s) => s.name)).toEqual(['Mine', 'Other window']);
  });

  it('brings a deleted query back', () => {
    const w = open();
    w.patch(w.active()!.id, { text: 'one' });
    w.save(w.active()!, 'Mine');
    const undo = w.deleteSaved(w.saved()[0]);
    expect(w.saved()).toEqual([]);
    undo();
    expect(w.saved().map((s) => s.name)).toEqual(['Mine']);
  });

  it('opens a saved query once', () => {
    const w = open();
    w.patch(w.active()!.id, { text: 'one' });
    w.save(w.active()!, 'Mine');
    w.add();
    w.openSaved(w.saved()[0]);
    expect(w.tabs().length).toBe(2);
    expect(w.active()!.title).toBe('Mine');
  });

  it('keeps results per tab, reports errors and stops', async () => {
    const w = open();
    const first = w.active()!;
    w.patch(first.id, { text: 'one' });
    answer = async () => ({ head: { vars: ['x'] }, results: { bindings: [] } });
    await w.start(w.active()!);
    expect(w.run().result?.head.vars).toEqual(['x']);
    w.add({ text: 'two' });
    expect(w.run().result).toBeNull();
    answer = () => Promise.reject(new ApiError(400, { code: 'sparql_error', message: 'Bad query' }));
    await w.start(w.active()!);
    expect(w.run().error).toBe('Bad query');
    answer = (_, signal) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    const running = w.start(w.active()!);
    expect(w.run().busy).toBe(true);
    w.stop(w.activeId());
    await running;
    expect(w.run()).toMatchObject({ busy: false, stopped: true, error: '' });
    expect(w.runOf(first.id).result).not.toBeNull();
  });
});
