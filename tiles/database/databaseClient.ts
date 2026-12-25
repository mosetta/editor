// Typed HTTP client for Workbench Database endpoints (`/__mosetta__/database/*`).
import { AppError, Errors } from '@mosetta/core';

export const DATABASE_API_BASE = '/__mosetta__/database';

export interface IBlobCell {
  readonly __mosettaType: 'blob';
  readonly byteLength: number;
  readonly previewHex: string;
}

export type TCellValue = string | number | boolean | null | IBlobCell;

export interface IDatabaseTableSummary {
  readonly name: string;
  readonly rowCount: number;
  readonly readOnly: boolean;
}

export interface IDatabaseMigrationRecord {
  readonly name: string;
  readonly appliedAt: string;
}

export interface IDatabaseTablesSnapshot {
  readonly available: boolean;
  readonly owner: boolean;
  readonly tables: readonly IDatabaseTableSummary[];
  readonly migrationsTable: {
    readonly exists: boolean;
    readonly count: number;
    readonly migrations: readonly IDatabaseMigrationRecord[];
  };
}

export interface IDatabaseColumnInfo {
  readonly cid: number;
  readonly name: string;
  readonly type: string;
  readonly notNull: boolean;
  readonly defaultValue: string | null;
  readonly pk: number;
}

export interface IDatabaseRowRecord {
  readonly pk: Readonly<Record<string, TCellValue>>;
  readonly values: Readonly<Record<string, TCellValue>>;
}

export interface IDatabaseTablePage {
  readonly table: string;
  readonly readOnly: boolean;
  readonly owner: boolean;
  readonly pkMode: 'pk' | 'rowid' | 'none';
  readonly pkColumns: readonly string[];
  readonly columns: readonly IDatabaseColumnInfo[];
  readonly rows: readonly IDatabaseRowRecord[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly sort: { readonly column: string; readonly direction: 'asc' | 'desc' } | null;
  readonly search: string;
}

export interface IDatabaseQueryResult {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly TCellValue[])[];
  readonly rowCount: number;
  readonly truncated: boolean;
  readonly limit: number;
  readonly durationMs: number;
}

export interface IReadTableParams {
  readonly name: string;
  readonly limit: number;
  readonly offset: number;
  readonly sort?: string | null;
  readonly dir?: 'asc' | 'desc';
  readonly q?: string;
  readonly signal?: AbortSignal;
}

/** Structured HTTP failure returned by `/__mosetta__/database/*`. */
export class DatabaseApiError extends AppError {
  readonly code: string;

  constructor(options: { readonly code: string; readonly status: number; readonly message: string; readonly parentError?: Error }) {
    super({
      appErrorType: 'DATABASE_API_ERROR',
      message: options.message,
      status: options.status,
      exposure: 'public',
      publicMessage: options.message,
      parentError: options.parentError,
    });
    this.code = options.code;
  }
}

export interface IDatabaseClient {
  listTables(signal?: AbortSignal): Promise<IDatabaseTablesSnapshot>;
  readTable(params: IReadTableParams): Promise<IDatabaseTablePage>;
  updateCell(input: { readonly table: string; readonly pk: Readonly<Record<string, TCellValue>>; readonly column: string; readonly value: unknown }): Promise<void>;
  insertRow(input: { readonly table: string; readonly values: Readonly<Record<string, unknown>> }): Promise<void>;
  deleteRow(input: { readonly table: string; readonly pk: Readonly<Record<string, TCellValue>> }): Promise<void>;
  runQuery(input: { readonly sql: string; readonly limit?: number; readonly signal?: AbortSignal }): Promise<IDatabaseQueryResult>;
}

interface IErrorEnvelope {
  readonly error?: { readonly code?: string; readonly message?: string };
}

async function requestJson<T>(fetchImpl: typeof fetch, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(path, {
      credentials: 'same-origin',
      ...init,
      headers: {
        accept: 'application/json',
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (caught) {
    const err = Errors.toError(caught);
    throw new DatabaseApiError({ code: 'NETWORK_ERROR', status: 0, message: err.message, parentError: err });
  }
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // fallback: non-JSON response text used as fallback message below
      parsed = null;
    }
  }
  if (!response.ok) {
    const env = (parsed ?? {}) as IErrorEnvelope;
    const code = typeof env.error?.code === 'string' ? env.error.code : `HTTP_${response.status}`;
    const message = typeof env.error?.message === 'string' ? env.error.message : (text || `Request failed (${response.status})`);
    throw new DatabaseApiError({ code, status: response.status, message });
  }
  return parsed as T;
}

/** Default HTTP client speaking to `/__mosetta__/database/*` on the current host. */
export class HostDatabaseClient implements IDatabaseClient {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  listTables(signal?: AbortSignal): Promise<IDatabaseTablesSnapshot> {
    return requestJson<IDatabaseTablesSnapshot>(this.fetchImpl, `${DATABASE_API_BASE}/tables`, { method: 'GET', signal });
  }

  readTable(params: IReadTableParams): Promise<IDatabaseTablePage> {
    const search = new URLSearchParams({
      name: params.name,
      limit: String(params.limit),
      offset: String(params.offset),
    });
    if (params.sort) {
      search.set('sort', params.sort);
      search.set('dir', params.dir ?? 'asc');
    }
    if (params.q && params.q.trim()) search.set('q', params.q.trim());
    return requestJson<IDatabaseTablePage>(this.fetchImpl, `${DATABASE_API_BASE}/table?${search.toString()}`, {
      method: 'GET',
      signal: params.signal,
    });
  }

  async updateCell(input: {
    readonly table: string;
    readonly pk: Readonly<Record<string, TCellValue>>;
    readonly column: string;
    readonly value: unknown;
  }): Promise<void> {
    await requestJson<{ readonly ok: true }>(this.fetchImpl, `${DATABASE_API_BASE}/row`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  async insertRow(input: { readonly table: string; readonly values: Readonly<Record<string, unknown>> }): Promise<void> {
    await requestJson<{ readonly ok: true }>(this.fetchImpl, `${DATABASE_API_BASE}/row`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async deleteRow(input: { readonly table: string; readonly pk: Readonly<Record<string, TCellValue>> }): Promise<void> {
    await requestJson<{ readonly ok: true }>(this.fetchImpl, `${DATABASE_API_BASE}/row`, {
      method: 'DELETE',
      body: JSON.stringify(input),
    });
  }

  runQuery(input: { readonly sql: string; readonly limit?: number; readonly signal?: AbortSignal }): Promise<IDatabaseQueryResult> {
    return requestJson<IDatabaseQueryResult>(this.fetchImpl, `${DATABASE_API_BASE}/query`, {
      method: 'POST',
      signal: input.signal,
      body: JSON.stringify({ sql: input.sql, ...(input.limit !== undefined ? { limit: input.limit } : {}) }),
    });
  }
}
