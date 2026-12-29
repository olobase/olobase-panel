import { Injectable, inject } from '@angular/core';

import { Api } from '../core/api';
import { Datatype, ListEntry } from '../core/models';

/** One click that adds a line to a reference. */
export interface QuickAdd {
  label: string;
  property: string;
  datatype: Datatype;
}

const WEB = 'reference_url';
const SHOWN = 4;

/**
 * What to offer in a reference: a web address, then the properties used most
 * in references (`used`: their IDs, most used first).
 */
export function quickSources(used: string[], properties: ListEntry[]): QuickAdd[] {
  const known = used.flatMap((id) => properties.find((p) => p.id === id) ?? []);
  const web = properties.find((p) => p.key === WEB);
  const out: QuickAdd[] = [];
  // Unless another property has that job here.
  if (web || !known.some((p) => p.datatype === 'url')) out.push({ label: 'Web address', property: WEB, datatype: web?.datatype ?? 'url' });
  for (const p of known.filter((p) => p !== web).slice(0, SHOWN)) {
    out.push({ label: p.label?.value ?? p.key ?? p.id, property: p.key ?? p.id, datatype: p.datatype ?? 'string' });
  }
  return out;
}

/** The properties used most in references, by ID; asked once per session. */
@Injectable({ providedIn: 'root' })
export class ReferenceSuggestions {
  private readonly api = inject(Api);
  private asked?: Promise<string[]>;

  used(): Promise<string[]> {
    // Without SPARQL there is only the web address.
    return (this.asked ??= this.load().catch(() => []));
  }

  private async load(): Promise<string[]> {
    // Some of the references are enough, and quick in a large graph.
    const r = await this.api.sparql(
      `SELECT ?p (COUNT(?ref) AS ?n) WHERE {
        { SELECT ?ref WHERE { ?s ob:reference ?ref } LIMIT 10000 }
        ?ref ?p ?value .
      } GROUP BY ?p ORDER BY DESC(?n) LIMIT 20`,
    );
    return (r.results?.bindings ?? []).flatMap((b) => /\/prop\/reference\/(P\d+)$/.exec(b['p']?.value ?? '')?.[1] ?? []);
  }
}
