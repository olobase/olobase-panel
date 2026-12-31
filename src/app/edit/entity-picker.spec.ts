import { TestBed } from '@angular/core/testing';

import { Api } from '../core/api';
import { EntityPicker } from './entity-picker';

describe('entity picker', () => {
  const results = [{ id: 'E1', kind: 'item', label: { lang: 'en', value: 'event' } }];

  /** Types a text, waits for the suggestions and takes the first. */
  async function choose(fixture: ReturnType<typeof create>): Promise<HTMLInputElement> {
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'eve';
    input.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 200));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    return input;
  }

  function create(adds: boolean) {
    TestBed.configureTestingModule({ providers: [{ provide: Api, useValue: { search: async () => ({ results }) } }] });
    const fixture = TestBed.createComponent(EntityPicker);
    fixture.componentRef.setInput('adds', adds);
    fixture.autoDetectChanges();
    return fixture;
  }

  it('keeps what was chosen', async () => {
    const fixture = create(false);
    expect((await choose(fixture)).value).toBe('event (E1)');
    expect(fixture.componentInstance.value()).toBe('E1');
  });

  it('is empty again when it adds to a list, and can add the same once more', async () => {
    const fixture = create(true);
    const added: string[] = [];
    fixture.componentInstance.value.subscribe((v) => v && added.push(v));
    expect((await choose(fixture)).value).toBe('');
    await choose(fixture);
    expect(added).toEqual(['E1', 'E1']);
  });
});
