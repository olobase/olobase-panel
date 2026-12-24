import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Read · History tabs of an entity page (Edit comes with the editors). */
@Component({
  selector: 'ob-entity-tabs',
  imports: [RouterLink],
  template: `
    <nav class="tabs" aria-label="Page">
      <a [routerLink]="['/entity', id()]" [class.current]="current() === 'read'">Read</a>
      <a [routerLink]="['/entity', id(), 'history']" [class.current]="current() === 'history'">History</a>
    </nav>
  `,
})
export class EntityTabs {
  readonly id = input.required<string>();
  readonly current = input<'read' | 'history'>('read');
}
