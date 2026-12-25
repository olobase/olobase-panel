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
  /** `oidc` or `github`. */
  kind: ProviderKind;
  /** `browser`: the panel gets the provider's token; `server`: the server signs in and returns its own session token. */
  flow: ProviderFlow;
  issuer: string;
  client_id: string;
  scopes: string;
}

export type ProviderKind = 'oidc' | 'github';
export type ProviderFlow = 'browser' | 'server';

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
  kind: ProviderKind;
  flow: ProviderFlow;
  /** First sign-in: `open` (can edit right away) or `approval` (waits for an admin). */
  signup: 'open' | 'approval';
  /** Whether a client secret is stored (it is never sent out). */
  has_secret?: boolean;
  created_at?: string;
  updated_at?: string;
  /** Cached signing keys; null when disabled or not fetched yet. */
  keys?: { keys: number; error?: string } | null;
}

export type OidcProviderInput = Omit<OidcProvider, 'id' | 'created_at' | 'updated_at' | 'keys' | 'has_secret'> & {
  /** Absent: unchanged; empty: removed. */
  client_secret?: string;
};

/** `GET /admin/oidc-providers`. */
export interface OidcProviderList {
  providers: OidcProvider[];
  /** The redirect URI to register for providers that sign in through the server. */
  callback_url: string;
  /** Whether the server can sign people in itself (it has a session secret). */
  server_sign_in: boolean;
  /** Whether the server can store client secrets (`OLOBASE_SECRET_KEY`). */
  secrets: boolean;
}

/** An API key as the admin sees it (`/admin/api-tokens`); the key itself only once, on creation. */
export interface ApiKey {
  id: string;
  name: string;
  /** The first characters of the key. */
  prefix: string;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
  /** Only in the answer to its creation. */
  token?: string;
}

/** Someone who signed in through a provider (`/admin/members`). No password: identity stays with the provider. */
export interface Member {
  id: string;
  /** The revision author, e.g. `oidc:orcid.org:0000-0002-1825-0097`. */
  identity: string;
  display_name: string;
  email: string | null;
  provider_id: string | null;
  role: 'editor' | 'admin';
  status: 'active' | 'pending' | 'disabled';
  created_at: string;
  last_seen_at: string | null;
}

/** A term in SPARQL 1.1 Query Results JSON. */
export interface SparqlTerm {
  type: 'uri' | 'literal' | 'bnode' | 'typed-literal';
  value: string;
  'xml:lang'?: string;
  datatype?: string;
}

export interface SparqlResults {
  head: { vars?: string[] };
  results?: { bindings: Record<string, SparqlTerm>[] };
  boolean?: boolean;
}
