import { Injectable, inject } from '@angular/core';

import { Api } from '../core/api';

export interface UnitUse {
  id: string;
  label: string;
  count: number;
}

/**
 * The units a quantity property is used with, most frequent first, from
 * SPARQL (`ob:unit` of its value nodes). Cached per property for the session.
 */
@Injectable({ providedIn: 'root' })
export class UnitSuggestions {
  private readonly api = inject(Api);
  private keys?: Promise<Map<string, string>>;
  private readonly cache = new Map<string, Promise<UnitUse[]>>();

  /** `property`: an ID (`P4`) or a key (`population`). */
  units(property: string): Promise<UnitUse[]> {
    let p = this.cache.get(property);
    if (!p) {
      p = this.load(property).catch(() => []);
      this.cache.set(property, p);
    }
    return p;
  }

  private async load(property: string): Promise<UnitUse[]> {
    const id = /^P\d+$/.test(property) ? property : (await this.byKey()).get(property);
    if (!id) return [];
    const r = await this.api.sparql(
      `SELECT ?unit (COUNT(?unit) AS ?n) WHERE {
        VALUES ?via { obvn:${id} obqn:${id} obrn:${id} }
        ?s ?via ?node . ?node ob:unit ?unit .
      } GROUP BY ?unit ORDER BY DESC(?n) LIMIT 8`,
    );
    const rows = (r.results?.bindings ?? [])
      .map((b) => ({ id: /\/(E\d+)$/.exec(b['unit']?.value ?? '')?.[1], count: Number(b['n']?.value ?? 0) }))
      .filter((u): u is { id: string; count: number } => !!u.id);
    if (!rows.length) return [];
    const { labels } = await this.api.labels(rows.map((u) => u.id));
    return rows.map((u) => ({ ...u, label: labels[u.id]?.value ?? u.id }));
  }

  private byKey(): Promise<Map<string, string>> {
    this.keys ??= this.api
      .sparqlModel()
      .then((m) => new Map(m.properties.filter((p) => p.key).map((p) => [p.key!, p.id])))
      .catch(() => new Map());
    return this.keys;
  }
}
