import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { Help } from './help';
import { TOPICS, Topic, guideUrl } from './topics';

describe('Help', () => {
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
  });

  it('stays short', () => {
    for (const [id, t] of Object.entries<Topic>(TOPICS)) expect(t.text.length, id).toBeLessThan(220);
  });
});
