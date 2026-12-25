// Types of the Olobase REST API (see the API docs). Properties are named by
// key in responses (`instance_of`), as the server does by default.

export type EntityKind = 'item' | 'property' | 'schema';

export type Datatype =
  | 'item'
  | 'property'
  | 'string'
  | 'text'
  | 'external_id'
  | 'url'
  | 'quantity'
  | 'time'
  | 'globe_coordinate';

export type Rank = 'preferred' | 'normal' | 'deprecated';

export type Value =
  | { type: 'item'; value: string }
  | { type: 'property'; value: string }
  | { type: 'string'; value: string }
  | { type: 'external_id'; value: string }
  | { type: 'url'; value: string }
  | { type: 'text'; text: string; lang: string }
  | { type: 'quantity'; amount: string; unit?: string; bounds?: { lower: string; upper: string } }
  | { type: 'time'; value: string; precision: string; calendar: 'gregorian' | 'julian' }
  | { type: 'globe_coordinate'; lat: number; lon: number; precision: number; globe?: string };

/** A value, an unknown value or no value. */
export type Snak = Value | { type: 'somevalue' } | { type: 'novalue' };

export type SnakMap = Record<string, Snak[]>;

export interface Statement {
  id?: string;
  rank?: Rank;
  value: Snak;
  qualifiers?: SnakMap;
  references?: SnakMap[];
}

export interface SchemaField {
  property: string;
  type: Datatype;
  required?: boolean;
  multiple?: boolean;
  target?: Record<string, string[]>;
  qualifiers?: SchemaField[];
}

export interface Entity {
  id: string;
  rev: number;
  kind: EntityKind;
  datatype?: Datatype;
  key?: string;
  formatter_url?: string;
  equivalent_iri?: string;
  applies_to?: Record<string, string[]>;
  fields?: SchemaField[];
  labels?: Record<string, string>;
  descriptions?: Record<string, string>;
  aliases?: Record<string, string[]>;
  statements?: Record<string, Statement[]>;
  /** With `?resolve_labels=true`: one label per referenced entity or key. */
  referenced_labels?: Record<string, Term>;
  warnings?: Violation[];
}

export interface Term {
  lang: string;
  value: string;
}

export interface Violation {
  path: string;
  statement_id?: string;
  code: string;
  message: string;
  params?: Record<string, unknown>;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    violations?: Violation[];
    current_rev?: number;
    linked_from?: string[];
    [key: string]: unknown;
  };
}

export interface ListEntry {
  id: string;
  kind: EntityKind;
  rev: number;
  key?: string;
  datatype?: Datatype;
  label?: Term;
  description?: Term;
}

export interface ListPage {
  entities: ListEntry[];
  next: string | null;
}

export interface Change {
  seq: number;
  id: string;
  kind: EntityKind;
  rev: number;
  action: 'create' | 'edit' | 'delete' | 'restore';
  author: string;
  author_name?: string;
  comment?: string;
  created_at: string;
  label?: Term;
}

export interface ChangesPage {
  changes: Change[];
  next: number | null;
}

export interface SearchResult {
  id: string;
  kind: EntityKind;
  match: { type: 'label' | 'alias' | 'id' | 'key'; lang?: string; text: string };
  label?: Term;
  description?: Term;
}

export interface SearchPage {
  results: SearchResult[];
  next_offset: number | null;
}

export interface Revision {
  rev: number;
  author: string;
  author_name?: string;
  comment?: string;
  created_at: string;
  deleted?: boolean;
}

export interface Health {
  status: 'ok' | 'degraded';
  database: boolean;
  qlever: boolean | null;
  sync_lag: number | null;
  /** Whether the server has the admin password login. */
  login?: boolean;
}

/** One difference between two revisions (`GET /entities/{id}/diff`). */
export interface DiffChange {
  op: 'added' | 'removed' | 'changed';
  /** E.g. `labels.de`, `statements.P2[0].qualifiers.P3[1]`. */
  path: string;
  property?: string;
  statement?: string;
  old?: unknown;
  new?: unknown;
}

export interface EntityDiff {
  id: string;
  /** Absent when comparing with nothing (`from=0`). */
  from?: Revision | null;
  to: Revision;
  changes: DiffChange[];
  referenced_labels: Record<string, Term>;
}

/** A sign-in provider as `GET /auth/config` lists it (public settings only). */
export interface AuthProvider {
  id: string;
  name: string;
  issuer: string;
  client_id: string;
  scopes: string;
}

/** `GET /auth/config`: how people can sign in to this server. */
export interface AuthConfig {
  password_login: boolean;
  oidc: AuthProvider[];
}

/** A sign-in provider as the admin manages it (`/admin/oidc-providers`). */
export interface OidcProvider {
  id: string;
  name: string;
  issuer: string;
  audience: string;
  client_id: string;
  scopes: string;
  id_claim: string;
  name_claim: string;
  enabled: boolean;
  created_at?: string;
  updated_at?: string;
  /** Cached signing keys; null when disabled or not fetched yet. */
  keys?: { keys: number; error?: string } | null;
}

export type OidcProviderInput = Omit<OidcProvider, 'id' | 'created_at' | 'updated_at' | 'keys'>;
