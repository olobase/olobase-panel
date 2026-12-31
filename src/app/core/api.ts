import { HttpClient, HttpErrorResponse, HttpEventType, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, fromEvent, lastValueFrom, takeUntil, tap } from 'rxjs';

import {
  AiChoice,
  AiKey,
  AiLogLine,
  AiProvider,
  AiProviderInput,
  AiProviderList,
  AiProviderTest,
  ApiErrorBody,
  ApiKey,
  Member,
  AuthConfig,
  ChangesPage,
  ChatAnswer,
  ChatRequest,
  DataModel,
  Entity,
  EntityDiff,
  EntityKind,
  EntityRevision,
  Health,
  History,
  Identity,
  ListPage,
  OidcProvider,
  OidcProviderInput,
  OidcProviderList,
  ReportItem,
  SchemaReport,
  SearchPage,
  Session,
  SparqlHelp,
  SparqlHelpRequest,
  SparqlResults,
  Term,
  Violation,
} from './models';
import { Settings } from './settings';

/** An API error with the server's `{ error: { code, message, … } }` body. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody['error'],
  ) {
    super(body.message);
  }

  get code(): string {
    return this.body.code;
  }
}

type Params = Record<string, string | number | boolean | undefined | null>;

/** What a list can be sorted by. */
export type SortColumn = 'label' | 'key' | 'datatype' | 'description';

/**
 * The Olobase REST API. The panel uses nothing else: no private endpoints,
 * no database access (it is a client like any other).
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private readonly settings = inject(Settings);

  health(): Promise<Health> {
    return this.get('/health');
  }

  entity(id: string, params: Params = {}): Promise<Entity> {
    return this.get(`/entities/${encodeURIComponent(id)}`, params);
  }

  list(params: { kind?: EntityKind; type?: string; after?: string; limit?: number; sort?: SortColumn; order?: 'asc' | 'desc' }): Promise<ListPage> {
    return this.get('/entities', { lang: this.settings.lang(), ...params });
  }

  search(q: string, params: { kind?: EntityKind; type?: string; subtypes?: boolean; limit?: number; offset?: number } = {}): Promise<SearchPage> {
    return this.get('/search', { q, lang: this.settings.lang(), ...params });
  }

  /** Texts that complete the last word; empty if the search engine cannot. */
  complete(q: string, limit: number): Promise<{ completions: { text: string; word: string; count: number }[] }> {
    return this.get('/search/complete', { q, limit, lang: this.settings.lang() });
  }

  /** What types are subtypes of, all the way up; and the key of the property that says so. */
  supertypes(ids: string[]): Promise<{ property: string; type_property?: string; supertypes: Record<string, string[]> }> {
    return this.get('/supertypes', { ids: ids.join(',') });
  }

  /** The last check of all items a schema applies to, and the running one. */
  schemaReport(id: string): Promise<SchemaReport> {
    return this.get(`/entities/${encodeURIComponent(id)}/report`);
  }

  /** Starts a check; it runs on the server. */
  runSchemaReport(id: string): Promise<SchemaReport> {
    return this.send('POST', `/entities/${encodeURIComponent(id)}/report`);
  }

  /** The items of one finding, page by page. */
  schemaReportItems(id: string, finding: number, params: { after?: string; limit?: number }): Promise<{ items: ReportItem[]; next: string | null }> {
    return this.get(`/entities/${encodeURIComponent(id)}/report/items`, { finding, lang: this.settings.lang(), ...params });
  }

  /** One label per ID (at most 500), in the panel's language. */
  labels(ids: string[]): Promise<{ labels: Record<string, Term> }> {
    return this.get('/labels', { ids: ids.join(','), lang: this.settings.lang() });
  }

  /** Properties and schemas, for the query editor. */
  sparqlModel(): Promise<DataModel> {
    return this.get('/sparql/model', { lang: this.settings.lang() });
  }

  sparqlPrefixes(): Promise<{ prefixes: { prefix: string; iri: string }[] }> {
    return this.get('/sparql/prefixes');
  }

  /**
   * Runs a read-only SPARQL query. Errors from the query engine (syntax and
   * the like) come back as `sparql_error` with the engine's message. Aborting
   * `signal` stops the query; the promise is rejected.
   */
  async sparql(query: string, signal?: AbortSignal): Promise<SparqlResults> {
    signal?.throwIfAborted();
    try {
      const answer = this.http.post<SparqlResults>(this.settings.server() + '/sparql', new HttpParams().set('query', query), {
        headers: { Accept: 'application/sparql-results+json' },
        cache: 'no-cache',
      });
      // Unsubscribing closes the connection, which stops the query.
      return await firstValueFrom(signal ? answer.pipe(takeUntil(fromEvent(signal, 'abort'))) : answer);
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.error && typeof e.error === 'object' && !e.error.error) {
        const msg = e.error.exception ?? e.error.message ?? JSON.stringify(e.error);
        throw new ApiError(e.status, { code: 'sparql_error', message: String(msg) });
      }
      throw toApiError(e);
    }
  }

  /** Whose language models help with SPARQL, the default first; empty: nobody's. */
  aiProviders(): Promise<{ providers: AiChoice[] }> {
    return this.get('/ai/providers');
  }

  /** The models the user may choose at a provider, asked for with their own key. */
  aiProviderModels(id: string): Promise<{ models: string[]; default: string }> {
    return this.request('GET', `/ai/providers/${encodeURIComponent(id)}/models`, undefined, {}, this.settings.token());
  }

  /** Where the user needs an API key of their own, and whether they stored one. */
  aiKeys(): Promise<{ keys: AiKey[]; secrets: boolean }> {
    return this.request('GET', '/ai/keys', undefined, {}, this.settings.token());
  }

  putAiKey(baseUrl: string, key: string): Promise<void> {
    return this.send('PUT', '/ai/keys', { base_url: baseUrl, api_key: key });
  }

  deleteAiKey(baseUrl: string): Promise<void> {
    return this.send('DELETE', '/ai/keys', undefined, { base_url: baseUrl });
  }

  /** Asks a provider's default model one short question with the user's stored key. */
  testAiKey(provider: string): Promise<{ ok: boolean; ms?: number; error?: string }> {
    return this.send('POST', '/ai/keys/test', { provider });
  }

  /** Answers about the panel and the open page; may take a minute. Aborting `signal` stops it. */
  aiChat(body: ChatRequest, signal?: AbortSignal): Promise<ChatAnswer> {
    return this.request('POST', '/ai/chat', body, {}, undefined, signal);
  }

  /** Writes, corrects or explains a query; may take minutes. Aborting `signal` stops it. */
  aiSparql(body: SparqlHelpRequest, signal?: AbortSignal): Promise<SparqlHelp> {
    return this.request('POST', '/ai/sparql', body, {}, undefined, signal);
  }

  /** The model providers with their settings (admins only). */
  adminAiProviders(): Promise<AiProviderList> {
    return this.request('GET', '/admin/ai-providers', undefined, {}, this.settings.token());
  }

  createAiProvider(input: AiProviderInput): Promise<AiProvider> {
    return this.send('POST', '/admin/ai-providers', input);
  }

  updateAiProvider(id: string, input: AiProviderInput): Promise<AiProvider> {
    return this.send('PUT', `/admin/ai-providers/${encodeURIComponent(id)}`, input);
  }

  deleteAiProvider(id: string): Promise<void> {
    return this.send('DELETE', `/admin/ai-providers/${encodeURIComponent(id)}`);
  }

  /**
   * Sends a model one short question; saves nothing. `onLine` gets each line
   * of the log when the server writes it; aborting stops the question too.
   */
  async testAiProvider(input: AiProviderTest, onLine: (line: AiLogLine) => void, signal: AbortSignal): Promise<{ ok: boolean; ms?: number; error?: string }> {
    type Line = AiLogLine | { ok: boolean };
    let result: { ok: boolean } | undefined;
    let read = 0;
    const take = (text: string) => {
      // The last line may have arrived only in part.
      const end = text.lastIndexOf('\n') + 1;
      for (const line of text.slice(read, end).split('\n').filter(Boolean)) {
        const v = JSON.parse(line) as Line;
        if ('ok' in v) result = v;
        else onLine(v);
      }
      read = Math.max(read, end);
    };
    try {
      const events = this.http.post(this.settings.server() + '/admin/ai-providers/test', input, {
        headers: { Authorization: `Bearer ${this.settings.token()}`, Accept: 'application/x-ndjson' },
        responseType: 'text',
        observe: 'events',
        reportProgress: true,
      });
      await lastValueFrom(
        events.pipe(
          tap((e) => {
            if (e.type === HttpEventType.DownloadProgress && 'partialText' in e) take((e.partialText as string) ?? '');
            if (e.type === HttpEventType.Response) take(e.body ?? '');
          }),
          takeUntil(fromEvent(signal, 'abort')),
        ),
        { defaultValue: null },
      );
    } catch (e) {
      throw this.failed(e);
    }
    if (!result) throw new ApiError(0, { code: 'interrupted', message: signal.aborted ? 'Stopped.' : 'The connection to the server ended before the result.' });
    return result;
  }

  /** The names of the models a provider offers; `name` and `model` are not needed. */
  availableAiModels(input: Partial<AiProviderTest> & Pick<AiProviderTest, 'api'>): Promise<{ ok: boolean; models?: string[]; error?: string; log?: AiLogLine[] }> {
    return this.send('POST', '/admin/ai-providers/available', input);
  }

  recentChanges(params: { kind?: EntityKind; before?: number; limit?: number } = {}): Promise<ChangesPage> {
    return this.get('/recent-changes', { lang: this.settings.lang(), ...params });
  }

  history(id: string): Promise<History> {
    return this.get(`/entities/${encodeURIComponent(id)}/history`);
  }

  revision(id: string, rev: number): Promise<EntityRevision> {
    return this.get(`/entities/${encodeURIComponent(id)}/revisions/${rev}`);
  }

  /** What changed between two revisions; `from` defaults to the one before `to`. */
  diff(id: string, to: number, from?: number, lang?: string): Promise<EntityDiff> {
    const q = new URLSearchParams({ to: String(to) });
    if (from !== undefined) q.set('from', String(from));
    if (lang) q.set('lang', lang);
    return this.get(`/entities/${encodeURIComponent(id)}/diff?${q}`);
  }

  /** The admin's user name and password → a session token (`POST /auth/login`). */
  login(username: string, password: string): Promise<Session> {
    return this.send('POST', '/auth/login', { username, password });
  }

  /** A new admin password → a new session; every earlier admin session ends (`PUT /auth/password`). */
  changePassword(current: string, next: string): Promise<Session> {
    return this.send('PUT', '/auth/password', { current_password: current, new_password: next });
  }

  /** Who the current token belongs to; 401 if it is not valid. */
  whoami(token?: string): Promise<Identity> {
    return this.request('GET', '/auth/whoami', undefined, {}, token);
  }

  /** What the person who is signed in chose for themselves, by name. */
  preferences(): Promise<{ preferences: Record<string, unknown> }> {
    return this.request('GET', '/auth/preferences', undefined, {}, this.settings.token());
  }

  putPreference(name: string, value: unknown): Promise<void> {
    return this.send('PUT', `/auth/preferences/${encodeURIComponent(name)}`, { value });
  }

  /** How people can sign in: the admin password, sign-in providers. */
  authConfig(): Promise<AuthConfig> {
    return this.get('/auth/config');
  }

  /** Sign-in providers with the state of their keys (built-in admin only). */
  oidcProviders(): Promise<OidcProviderList> {
    return this.request('GET', '/admin/oidc-providers', undefined, {}, this.settings.token());
  }

  createOidcProvider(input: OidcProviderInput): Promise<OidcProvider> {
    return this.send('POST', '/admin/oidc-providers', input);
  }

  updateOidcProvider(id: string, input: OidcProviderInput): Promise<OidcProvider> {
    return this.send('PUT', `/admin/oidc-providers/${encodeURIComponent(id)}`, input);
  }

  deleteOidcProvider(id: string): Promise<void> {
    return this.send('DELETE', `/admin/oidc-providers/${encodeURIComponent(id)}`);
  }

  /** Members (admins only); `status` filters, e.g. `pending`. */
  members(status?: Member['status']): Promise<{ members: Member[] }> {
    return this.request('GET', '/admin/members', undefined, { status }, this.settings.token());
  }

  /** Approve, suspend, or change the role of a member. */
  updateMember(id: string, change: Partial<Pick<Member, 'status' | 'role'>>): Promise<Member> {
    return this.send('PUT', `/admin/members/${encodeURIComponent(id)}`, change);
  }

  deleteMember(id: string): Promise<void> {
    return this.send('DELETE', `/admin/members/${encodeURIComponent(id)}`);
  }

  /** API keys for scripts and bots (admins only). */
  apiKeys(): Promise<{ tokens: ApiKey[] }> {
    return this.request('GET', '/admin/api-tokens', undefined, {}, this.settings.token());
  }

  /** A new API key; the answer holds the key itself, shown only this once. */
  createApiKey(name: string, expiresAt: string | null): Promise<ApiKey> {
    return this.send('POST', '/admin/api-tokens', { name, expires_at: expiresAt });
  }

  deleteApiKey(id: string): Promise<void> {
    return this.send('DELETE', `/admin/api-tokens/${encodeURIComponent(id)}`);
  }

  /** Whether the server can fetch this issuer's discovery document and keys. */
  testOidcProvider(issuer: string): Promise<{ ok: boolean; keys?: number; error?: string }> {
    return this.send('POST', '/admin/oidc-providers/test', { issuer });
  }

  create(doc: object): Promise<Entity> {
    return this.send('POST', '/entities', doc);
  }

  update(id: string, doc: object): Promise<Entity> {
    return this.send('PUT', `/entities/${encodeURIComponent(id)}`, doc);
  }

  remove(id: string, baseRev: number, comment?: string): Promise<{ id: string; rev: number }> {
    return this.send('DELETE', `/entities/${encodeURIComponent(id)}`, undefined, {
      base_rev: baseRev,
      comment,
    });
  }

  /** The content of revision `toRev` as a new revision. */
  revert(id: string, toRev: number, baseRev: number, comment?: string): Promise<Entity> {
    return this.send('POST', `/entities/${encodeURIComponent(id)}/revert`, {
      to_rev: toRev,
      base_rev: baseRev,
      comment: comment || undefined,
    });
  }

  restore(id: string, baseRev: number, comment?: string): Promise<Entity> {
    return this.send('POST', `/entities/${encodeURIComponent(id)}/restore`, undefined, {
      base_rev: baseRev,
      comment,
    });
  }

  /** Checks a document without saving it; a 422 carries the violations. */
  validate(doc: Record<string, unknown>, forId?: string): Promise<{ valid: boolean; warnings?: Violation[] }> {
    return this.send('POST', '/validate', doc, forId ? { for: forId } : {});
  }

  /** Deletes every entity of a kind; `confirm` must be "delete all items" etc. */
  deleteAll(kind: EntityKind, confirm: string, comment?: string): Promise<{ deleted: number }> {
    return this.send('POST', '/entities/delete-all', { kind, confirm, comment });
  }

  private get<T>(path: string, params: Params = {}): Promise<T> {
    return this.request<T>('GET', path, undefined, params);
  }

  private send<T>(method: string, path: string, body?: object, params: Params = {}): Promise<T> {
    return this.request<T>(method, path, body, params);
  }

  private async request<T>(
    method: string,
    path: string,
    body: object | undefined,
    params: Params,
    /** Sends this token, also with GET (for `/auth/whoami`). */
    withToken?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    let httpParams = new HttpParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        httpParams = httpParams.set(k, String(v));
      }
    }
    const headers: Record<string, string> = {};
    const token = withToken ?? (method !== 'GET' ? this.settings.token() : '');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    try {
      signal?.throwIfAborted();
      const answer = this.http.request<T>(method, this.settings.server() + path, {
        body,
        headers,
        params: httpParams,
        // Always ask the server again: an entity can come back after a 410.
        cache: 'no-cache',
      });
      return await firstValueFrom(signal ? answer.pipe(takeUntil(fromEvent(signal, 'abort'))) : answer);
    } catch (e) {
      throw this.failed(e, withToken);
    }
  }

  private failed(e: unknown, withToken?: string): ApiError {
    const err = toApiError(e);
    // A session that the server no longer accepts (expired, or the server's
    // secret changed): sign out, so the panel shows it is read-only again.
    const signedIn = this.settings.token().startsWith('olobase-session.') || this.settings.viaProvider();
    // A suspended (or no longer approved) member: the same.
    const refused = err.status === 401 || err.code === 'member_suspended' || err.code === 'membership_pending';
    if (refused && signedIn && (!withToken || withToken === this.settings.token())) {
      this.settings.signOut();
    }
    return err;
  }
}

/** The error body of a request whose answer is read as text. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toApiError(e: unknown): ApiError {
  if (e instanceof HttpErrorResponse) {
    const body = (typeof e.error === 'string' ? parsed(e.error) : e.error) as Partial<ApiErrorBody> | null;
    if (body && typeof body === 'object' && body.error) {
      return new ApiError(e.status, body.error);
    }
    if (e.status === 0) {
      return new ApiError(0, {
        code: 'unreachable',
        message: 'The server cannot be reached. Check the address in Settings, and that the server allows this origin (OLOBASE_CORS_ORIGINS).',
      });
    }
    return new ApiError(e.status, { code: 'http_error', message: e.message });
  }
  return new ApiError(0, { code: 'unknown', message: String(e) });
}
