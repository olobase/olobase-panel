import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Chat } from '../chat/chat';
import { Help } from './help';
import { TOPICS, Topic, docsUrl, guideUrl } from './topics';

describe('Help', () => {
  const chat = { available: signal(false), show: vi.fn() };
  beforeEach(() => TestBed.configureTestingModule({ providers: [{ provide: Chat, useValue: chat }] }));

  it('leads to the chat only where there is a model to ask', () => {
    const f = TestBed.createComponent(Help);
    f.componentRef.setInput('topic', 'source');
    f.detectChanges();
    const ask = () => (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.more button');
    expect(ask()).toBeNull();
    chat.available.set(true);
    f.detectChanges();
    ask()!.click();
    expect(chat.show).toHaveBeenCalledWith('What does “Source expected” mean here?');
  });

  it('names its button after the term and shows the explanation', () => {
    const f = TestBed.createComponent(Help);
    f.componentRef.setInput('topic', 'source');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('button')!.getAttribute('aria-label')).toBe('Help: Source expected');
    expect(el.querySelector('button')!.getAttribute('popovertarget')).toBe(el.querySelector('.bubble')!.id);
    expect(el.querySelector('.bubble')!.textContent).toContain('at least one reference');
  });

  it('links to the page and heading of the guide', () => {
    expect(guideUrl(TOPICS.rank)).toMatch(/\/docs-guide\/concepts\/statements\.md#ranks$/);
    expect(guideUrl(TOPICS.datatype)).toMatch(/\/concepts\/values\.md$/);
    expect(docsUrl('api/entities/list')).toMatch(/\/docs-api\/entities\/list\.md$/);
    expect(docsUrl('api')).toMatch(/\/docs-api\/index\.md$/);
  });

  it('stays short', () => {
    for (const [id, t] of Object.entries<Topic>(TOPICS)) expect(t.text.length, id).toBeLessThan(220);
  });
});
