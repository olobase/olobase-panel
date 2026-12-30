import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { AiAccess } from '../core/ai';
import { Api, ApiError } from '../core/api';
import { ChatAnswer, ChatRequest } from '../core/models';
import { PageContext } from '../core/page-context';
import { Settings } from '../core/settings';
import { Chat } from './chat';
import { richText } from './rich-text';

const said = (text: string, sources: ChatAnswer['sources'] = []): ChatAnswer => ({ text, sources, provider: { id: 'p', name: 'P' }, model: 'm', usage: { input_tokens: 1, output_tokens: 1 } });

describe('Chat', () => {
  let chat: Chat;
  let asked: ChatRequest[];
  let answer: (signal: AbortSignal) => Promise<ChatAnswer>;
  const token = signal('t');

  beforeEach(() => {
    localStorage.clear();
    asked = [];
    token.set('t');
    answer = async () => said('It is a name.');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: Api, useValue: { aiChat: (r: ChatRequest, s: AbortSignal) => (asked.push(r), answer(s)) } },
        { provide: Settings, useValue: { server: signal('https://a.example.org'), canWrite: computed(() => !!token()), lang: () => 'tr' } },
        { provide: AiAccess, useValue: { providers: signal([{}]), provider: () => ({ id: 'p' }), model: () => 'm', ready: () => true, refresh: () => undefined } },
        { provide: PageContext, useValue: { read: () => ({ document: { kind: 'item' }, notes: ['born is expected'] }) } },
      ],
    });
    chat = TestBed.inject(Chat);
    TestBed.inject(ApplicationRef).tick();
  });

  const ask = (text: string) => {
    chat.draft.set(text);
    return chat.ask('Ada');
  };

  it('sends the page with each question, unless the user switched that off', async () => {
    await ask(' What is a label? ');
    expect(asked[0]).toEqual({
      messages: [{ role: 'user', text: 'What is a label?' }],
      page: { name: 'Ada', document: { kind: 'item' }, notes: ['born is expected'] },
      lang: 'tr', provider: 'p', model: 'm',
    });
    expect(chat.messages().at(-1)).toEqual({ role: 'assistant', text: 'It is a name.', sources: [] });
    chat.sendPage(false);
    await ask('And an alias?');
    expect(asked[1].page).toBeUndefined();
    expect(asked[1].messages).toHaveLength(3);
    expect(localStorage.getItem('olobase-chat-page')).toBe('off');
    // Nothing that was said is stored.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('label');
  });

  it('keeps what the model read beside the answer, and does not send it back', async () => {
    const source = { path: 'guide/concepts/schemas#subtypes', page: 'Schemas', title: 'Subtypes' };
    answer = async () => said('Yes.', [source]);
    await ask('Is a concert an event?');
    expect(chat.messages().at(-1)?.sources).toEqual([source]);
    await ask('Why?');
    expect(asked[1].messages[1]).toEqual({ role: 'assistant', text: 'Yes.' });
  });

  it('keeps to what the server takes in a long conversation', async () => {
    for (let i = 0; i < 12; i++) await ask(`q${i}`);
    const { messages } = asked.at(-1)!;
    expect(messages.length).toBeLessThanOrEqual(20);
    expect(messages[0].role).toBe('user');
    expect(messages.at(-1)).toEqual({ role: 'user', text: 'q11' });
    expect(chat.messages()).toHaveLength(24);
  });

  it('gives the question back after an error', async () => {
    answer = async () => { throw new ApiError(502, { code: 'model_error', message: 'the model is busy' }); };
    await ask('x');
    expect(chat.error()).toBe('The model is busy');
    expect(chat.draft()).toBe('x');
    expect(chat.messages()).toEqual([]);
    expect(chat.busy()).toBe(false);
  });

  it('forgets everything when the user signs out, also an answer under way', async () => {
    await ask('x');
    let done!: (a: ChatAnswer) => void;
    answer = () => new Promise((r) => (done = r));
    const p = ask('y');
    token.set('');
    TestBed.inject(ApplicationRef).tick();
    done(said('late'));
    await p;
    expect(chat.messages()).toEqual([]);
    expect(chat.busy()).toBe(false);
  });
});

describe('richText', () => {
  const short = (t: string) => richText(t).map((b) => `${b.kind}: ${b.lines.map((l) => l.map((p) => (p.kind === 'text' ? p.text : `<${p.kind} ${p.text}>`)).join('')).join(' | ')}`);

  it('reads paragraphs, lists, bold and code', () => {
    expect(short('Click **Save**.\nThen `P1`.\n\n1. one\n\n2. two\n- a\n- b\n\nEnd')).toEqual([
      'text: Click <bold Save>. | Then <code P1>.', 'numbers: one | two', 'bullets: a | b', 'text: End',
    ]);
    expect(short('## Title\n```json\n{ "a": **1** }\n\n- b\n```')).toEqual(['text: <bold Title>', 'code: <code { "a": **1** }> | <code > | <code - b>']);
    expect(richText('3. c')[0].start).toBe(3);
  });

  it('leaves HTML and links as text', () => {
    const t = '<img src=x onerror=alert(1)> [here](javascript:alert(1))';
    expect(richText(t)).toEqual([{ kind: 'text', start: 1, lines: [[{ kind: 'text', text: t }]] }]);
  });
});
