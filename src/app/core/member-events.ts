import { Injectable, signal } from '@angular/core';

/** Tells the header's bell that members changed (approved, suspended, removed). */
@Injectable({ providedIn: 'root' })
export class MemberEvents {
  readonly version = signal(0);

  changed(): void {
    this.version.update((n) => n + 1);
  }
}
