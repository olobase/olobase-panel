import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Read · Edit · History tabs of an entity page, like a wiki. */
@Component({
  selector: 'ob-entity-tabs',
  imports: [RouterLink],
  template: `
    <nav class="tabs" aria-label="Page">
      <a [routerLink]="['/entity', id()]" [class.current]="current() === 'read'">Read</a>
      <a [routerLink]="['/entity', id(), 'edit']" [class.current]="current() === 'edit'">Edit</a>
      <a [routerLink]="['/entity', id(), 'history']" [class.current]="current() === 'history'">History</a>
    </nav>
  `,
})
export class EntityTabs {
  readonly id = input.required<string>();
  readonly current = input<'read' | 'edit' | 'history'>('read');
}
