import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { snakText } from '../core/format';
import { Snak, Term } from '../core/models';

/** One value: entities as links with their label, URLs as links. */
@Component({
  selector: 'ob-value',
  imports: [RouterLink],
  template: `
    @switch (snak().type) {
      @case ('item') {
        <a [routerLink]="['/entity', ref()]">{{ text() }}</a>
      }
      @case ('property') {
        <a [routerLink]="['/entity', ref()]">{{ text() }}</a>
      }
      @case ('url') {
        <a [href]="ref()" target="_blank" rel="noopener noreferrer">{{ text() }}</a>
      }
      @case ('external_id') {
        <span class="mono">{{ text() }}</span>
      }
      @case ('somevalue') {
        <em class="muted">unknown value</em>
      }
      @case ('novalue') {
        <em class="muted">no value</em>
      }
      @default {
        {{ text() }}
      }
    }
  `,
})
export class ValueView {
  readonly snak = input.required<Snak>();
  readonly labels = input<Record<string, Term>>({});

  protected readonly text = computed(() => snakText(this.snak(), this.labels()));
  protected readonly ref = computed(() => {
    const s = this.snak();
    return 'value' in s ? s.value : '';
  });
  protected readonly hasLabel = computed(() => this.ref() in this.labels());
}
