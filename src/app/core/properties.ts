import { Injectable, inject, signal } from '@angular/core';

import { Api } from './api';
import { ListEntry } from './models';
import { Settings } from './settings';

/**
 * Every property (key, datatype, label), for the editors: a statement's value
 * editor depends on its property's datatype. Loaded page by page from
 * `GET /entities?kind=property` and kept until {@link refresh}.
 */
@Injectable({ providedIn: 'root' })
export class Properties {
  private readonly api = inject(Api);
  private readonly settings = inject(Settings);

  readonly all = signal<ListEntry[]>([]);
  private loading: Promise<void> | null = null;
  private loadedFor = '';

  /** Loads the list once per server and language; later calls wait for the same load. */
  ensure(): Promise<void> {
    const wanted = `${this.settings.server()} ${this.settings.lang()}`;
    if (this.loadedFor !== wanted) {
      this.loadedFor = wanted;
      this.loading = this.load();
    }
    return this.loading!;
  }

  /** Forgets the list, e.g. after a save that may have created properties. */
  refresh(): Promise<void> {
    this.loadedFor = '';
    return this.ensure();
  }

  /** By key, or by ID (`P3`). */
  find(keyOrId: string): ListEntry | undefined {
    return this.all().find((p) => p.key === keyOrId || p.id === keyOrId);
  }

  /** A message of the server for people: "P2" becomes "date of birth (P2)". */
  named(message: string): string {
    return message.replaceAll('`', '').replace(/\b(P[1-9]\d*)\b/g, (id) => {
      const p = this.find(id);
      const label = p?.label?.value ?? p?.key;
      return label ? `${label} (${id})` : id;
    });
  }

  private async load(): Promise<void> {
    const out: ListEntry[] = [];
    let after: string | undefined;
    try {
      do {
        const page = await this.api.list({ kind: 'property', limit: 500, after });
        out.push(...page.entities);
        after = page.next ?? undefined;
      } while (after);
      this.all.set(out);
    } catch (e) {
      this.loadedFor = '';
      throw e;
    }
  }
}
