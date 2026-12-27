import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunningView } from './running-view';

describe('RunningView', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('waits a moment, counts, and gives a hint', () => {
    const f = TestBed.createComponent(RunningView);
    f.componentRef.setInput('started', Date.now());
    f.componentRef.setInput('query', 'SELECT * WHERE { ?s ?p ?o }');
    const after = (ms: number) => {
      vi.advanceTimersByTime(ms);
      f.detectChanges();
      return (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
    };
    f.detectChanges();
    expect(after(200)).toBe('');
    expect(after(200)).toContain('Running…0 s');
    expect(after(3000)).toContain('3 s');
    expect(after(0)).not.toContain('LIMIT');
    expect(after(8000)).toContain('LIMIT 100');
    f.componentRef.setInput('query', 'SELECT * WHERE { ?s ?p ?o } limit 5');
    expect(after(60_000)).toContain('1 min 11 s');
    expect(after(0)).not.toContain('LIMIT');
    let stopped = 0;
    f.componentInstance.stopped.subscribe(() => stopped++);
    f.nativeElement.querySelector('button').click();
    expect(stopped).toBe(1);
  });
});
