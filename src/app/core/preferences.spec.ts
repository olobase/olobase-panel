import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { Api } from './api';
import { Preferences } from './preferences';
import { Settings, Theme } from './settings';

describe('Preferences', () => {
  let stored: unknown;
  let puts: unknown[];
  let answer: () => Promise<void>;
  const token = signal('');
  const theme = signal<Theme>('light');
  const app = () => TestBed.inject(ApplicationRef).whenStable();

  beforeEach(() => {
    stored = undefined;
    puts = [];
    answer = async () => undefined;
    token.set('');
    theme.set('light');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: Api, useValue: { preferences: async () => (await answer(), { preferences: { theme: stored } }), putPreference: async (n: string, v: unknown) => void puts.push([n, v]) } },
        { provide: Settings, useValue: { server: signal('s'), who: signal('ada'), canWrite: computed(() => !!token()), theme, setTheme: (t: Theme) => theme.set(t) } },
      ],
    });
  });

  it('takes the theme of the person who signs in', async () => {
    TestBed.inject(Preferences);
    stored = 'dark';
    await app();
    expect(theme()).toBe('light');
    token.set('t');
    await app();
    await new Promise((r) => setTimeout(r));
    expect(theme()).toBe('dark');
    expect(puts).toEqual([]);
  });

  it('keeps the browser’s theme if there is none, or nonsense, on the server', async () => {
    stored = 'pink';
    token.set('t');
    TestBed.inject(Preferences);
    await app();
    await new Promise((r) => setTimeout(r));
    expect(theme()).toBe('light');
  });

  it('saves a choice only for those who are signed in', async () => {
    const p = TestBed.inject(Preferences);
    p.setTheme('dark');
    expect(theme()).toBe('dark');
    token.set('t');
    p.setTheme('auto');
    p.setTheme('light');
    await new Promise((r) => setTimeout(r));
    expect(puts).toEqual([['theme', 'auto'], ['theme', 'light']]);
  });

  it('does not undo a choice made while the server was answering', async () => {
    let done!: () => void;
    answer = () => new Promise((r) => (done = r));
    stored = 'light';
    token.set('t');
    const p = TestBed.inject(Preferences);
    await app();
    p.setTheme('dark');
    done();
    await new Promise((r) => setTimeout(r));
    expect(theme()).toBe('dark');
  });
});
