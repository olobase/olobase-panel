// Names for the types of the Olobase REST API. They come from the server's
// OpenAPI document (`api.gen.ts`, written by `npm run api-types`), so a change
// in the API shows up here as a compile error. Properties are named by key in
// responses (`instance_of`), as the server does by default.

import type { components } from './api.gen';

type Schemas = components['schemas'];

export type EntityKind = Schemas['Kind'];
export type Datatype = Schemas['Datatype'];

/** A value, an unknown value or no value. */
export type Snak = Schemas['Value'];
/** A known value. */
export type Value = Exclude<Snak, { type: 'somevalue' | 'novalue' }>;
export type TimePrecision = Extract<Value, { type: 'time' }>['precision'];
export type SnakMap = Schemas['SnakMap'];
export type Statement = Schemas['Statement'];
export type Rank = NonNullable<Statement['rank']>;
export type SchemaField = Schemas['SchemaField'];
export type Entity = Schemas['Entity'];
/** The check of all items a schema applies to (`GET /entities/{id}/report`). */
export type SchemaReport = Schemas['SchemaReport'];
export type ReportFinding = Schemas['ReportFinding'];
export type ReportItem = Schemas['ReportItem'];
export type Term = Schemas['Label'];

export type Violation = Schemas['Violation'];
export type ApiErrorBody = Schemas['Error'];
/** One part both sides changed differently (`409 edit_conflict`). */
export type Conflict = Schemas['Conflict'];

export type ListEntry = Schemas['ListEntry'];
export type ListPage = Schemas['EntityList'];
export type Change = Schemas['Change'];
export type ChangesPage = Schemas['ChangeList'];
export type DataModel = Schemas['DataModel'];
export type ModelProperty = Schemas['ModelProperty'];
export type ModelSchema = Schemas['ModelSchema'];
export type SearchResult = Schemas['SearchResult'];
export type SearchPage = Schemas['SearchResults'];
export type History = Schemas['History'];
/** An entity as it was, with the revision's metadata. */
export type EntityRevision = Schemas['Revision'];
export type Revision = Schemas['RevisionMeta'];
export type Health = Schemas['Health'];

/** One difference between two revisions (`GET /entities/{id}/diff`). */
export type DiffChange = Schemas['DiffChange'];
export type EntityDiff = Schemas['Diff'];

/** A sign-in provider as `GET /auth/config` lists it (public settings only). */
export type AuthProvider = Schemas['SignInProvider'];
/** `POST /auth/login`: a session token. */
export type Session = Schemas['Session'];
/** `GET /auth/whoami`. */
export type Identity = Schemas['Identity'];
export type AuthConfig = Schemas['AuthConfig'];
export type ProviderKind = AuthProvider['kind'];
export type ProviderFlow = AuthProvider['flow'];
/** A sign-in provider as the admin manages it (`/admin/oidc-providers`). */
export type OidcProvider = Schemas['Provider'];
/** The form always sends an issuer, also for GitHub, where the API does not need one. */
export type OidcProviderInput = Schemas['ProviderInput'] & { issuer: string };
export type OidcProviderList = Schemas['ProviderList'];

/** An API key as the admin sees it; the key itself only once, on creation. */
export type ApiKey = Schemas['ApiToken'];
/** Someone who signed in through a provider (`/admin/members`). */
export type Member = Schemas['Member'];

/** A model provider, or a server with models of one's own, as the admin manages it (`/admin/ai-providers`). */
export type AiProvider = Schemas['AiProvider'];
export type AiProviderInput = Schemas['AiProviderInput'];
export type AiProviderTest = Schemas['AiProviderTest'];
export type AiProviderList = Schemas['AiProviderList'];
/** One step of trying a model out. */
export type AiLogLine = Schemas['AiLogLine'];
/** A model provider to choose from (`GET /ai/providers`). */
export type AiChoice = Schemas['AiChoice'];
/** An address that takes an API key of the user's own (`/ai/keys`); never the key. */
export type AiKey = Schemas['AiKey'];
/** `POST /ai/sparql`: a query written, corrected or explained. */
export type SparqlHelpRequest = Schemas['SparqlHelpRequest'];
export type SparqlHelp = Schemas['SparqlHelp'];
export type ChatRequest = Schemas['ChatRequest'];
export type ChatAnswer = Schemas['ChatAnswer'];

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
