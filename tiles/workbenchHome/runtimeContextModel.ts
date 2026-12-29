// Pure helpers and same-origin client for /__mosetta__/runtime-context.
import type { ISelectOption, ITabItem } from '@mosetta/ui';

export type TContextPolicy = 'isolated' | 'reusable';
export type THandlerPolicy = TContextPolicy | 'inherit';
export type TFailureKind = 'owner-only' | 'unsupported' | 'unavailable';
export interface IRuntimeTarget { readonly kind: string; readonly id: string }
export interface IRuntimePolicyState { readonly contextPolicy: TContextPolicy; readonly handlerPolicy?: THandlerPolicy }
export type TRuntimeReply<T>
  = | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly kind: TFailureKind; readonly message: string; readonly traceId?: string };

export const PROJECT_KEY = '';
const isPolicy = (v: unknown): v is TContextPolicy => v === 'isolated' || v === 'reusable';
const isHandlerPolicy = (v: unknown): v is THandlerPolicy => v === 'inherit' || isPolicy(v);

export class RuntimeContextModel {
  static catalogUrl = (path: string): string => `${path}?catalog=1`;
  static policyUrl = (path: string, t: IRuntimeTarget | null): string => (
    t ? `${path}?kind=${encodeURIComponent(t.kind)}&id=${encodeURIComponent(t.id)}` : path
  );
  static encodeKey = (t: IRuntimeTarget | null): string => (t ? `${encodeURIComponent(t.kind)}:${encodeURIComponent(t.id)}` : PROJECT_KEY);

  static decodeKey(key: string): IRuntimeTarget | null {
    const i = key.indexOf(':');
    if (i <= 0) return null;
    try {
      const kind = decodeURIComponent(key.slice(0, i));
      const id = decodeURIComponent(key.slice(i + 1));
      return kind && id ? { kind, id } : null;
    } catch { return null; }
  }

  static policyLabel = (p: THandlerPolicy): string => (p === 'inherit' ? 'Inherit' : p === 'reusable' ? 'Reusable' : 'Isolated');

  static targetOptions(targets: readonly IRuntimeTarget[]): readonly ISelectOption[] {
    return [
      { value: PROJECT_KEY, label: 'Project default', description: 'Default for SSR and server actions' },
      ...targets.map((t): ISelectOption => ({
        value: RuntimeContextModel.encodeKey(t),
        label: t.id,
        description: t.kind === 'ssr' ? 'SSR' : t.kind === 'action' ? 'Server action' : t.kind,
        group: t.kind === 'ssr' ? 'SSR' : t.kind === 'action' ? 'Server actions' : t.kind,
      })),
    ];
  }

  static policyItems(hasTarget: boolean, disabled: boolean): readonly ITabItem<THandlerPolicy>[] {
    const values: readonly THandlerPolicy[] = hasTarget ? ['inherit', 'isolated', 'reusable'] : ['isolated', 'reusable'];
    return values.map((value) => ({ value, label: RuntimeContextModel.policyLabel(value), disabled }));
  }

  static parseCatalog(raw: unknown): readonly IRuntimeTarget[] | null {
    const list = (raw as { readonly targets?: unknown } | null)?.targets;
    if (!Array.isArray(list)) return null;
    const seen = new Set<string>();
    const out: IRuntimeTarget[] = [];
    for (const item of list) {
      const kind = typeof (item as { kind?: unknown })?.kind === 'string' ? (item as { kind: string }).kind.trim() : '';
      const id = typeof (item as { id?: unknown })?.id === 'string' ? (item as { id: string }).id.trim() : '';
      if (!kind || !id || seen.has(`${kind}\0${id}`)) continue;
      seen.add(`${kind}\0${id}`);
      out.push({ kind, id });
    }
    return out;
  }

  static parseState(raw: unknown, hasTarget: boolean): IRuntimePolicyState | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const { contextPolicy, handlerPolicy } = raw as { readonly contextPolicy?: unknown; readonly handlerPolicy?: unknown };
    if (!isPolicy(contextPolicy)) return null;
    if (!hasTarget) return { contextPolicy };
    if (handlerPolicy !== undefined && !isHandlerPolicy(handlerPolicy)) return null;
    return { contextPolicy, handlerPolicy: handlerPolicy ?? 'inherit' };
  }
}

async function fetchJson<T>(
  url: string,
  init: { readonly method: 'GET' | 'PUT'; readonly body?: unknown; readonly signal?: AbortSignal },
  parse: (raw: unknown) => T | null,
): Promise<TRuntimeReply<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method,
      credentials: 'same-origin',
      headers: init.body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch (caught: unknown) {
    if (caught instanceof Error && caught.name === 'AbortError') throw caught;
    return { ok: false, kind: 'unavailable', message: 'Could not reach the site host.' };
  }

  const trace = res.headers.get('x-mosetta-trace-id')?.trim() || undefined;
  const raw: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = raw as { readonly error?: { readonly code?: string; readonly message?: string; readonly traceId?: string }; readonly traceId?: string } | null;
    const code = err?.error?.code;
    const kind: TFailureKind = res.status === 403 || code === 'OWNER_ONLY'
      ? 'owner-only' : (res.status === 404 || res.status === 501 || code === 'CONTEXT_POLICY_UNSUPPORTED' ? 'unsupported' : 'unavailable');
    const fallback = kind === 'owner-only'
      ? 'Only a project owner can view or change runtime context settings.'
      : kind === 'unsupported' ? 'Runtime context settings are unavailable on this host.' : 'Runtime context settings are temporarily unavailable.';
    return { ok: false, kind, message: err?.error?.message ?? fallback, traceId: err?.error?.traceId ?? err?.traceId ?? trace };
  }

  const value = parse(raw);
  return value !== null ? { ok: true, value } : { ok: false, kind: 'unavailable', message: 'Unexpected runtime context response.', traceId: trace };
}

export const readRuntimeCatalog = (path: string, signal?: AbortSignal): Promise<TRuntimeReply<readonly IRuntimeTarget[]>> => (
  fetchJson(RuntimeContextModel.catalogUrl(path), { method: 'GET', signal }, RuntimeContextModel.parseCatalog)
);

export const readRuntimePolicy = (path: string, target: IRuntimeTarget | null, signal?: AbortSignal): Promise<TRuntimeReply<IRuntimePolicyState>> => (
  fetchJson(RuntimeContextModel.policyUrl(path, target), { method: 'GET', signal }, (raw) => RuntimeContextModel.parseState(raw, target !== null))
);

export async function writeRuntimePolicy(
  path: string,
  target: IRuntimeTarget | null,
  contextPolicy: THandlerPolicy,
  signal?: AbortSignal,
): Promise<TRuntimeReply<IRuntimePolicyState>> {
  const put = await fetchJson<THandlerPolicy>(
    RuntimeContextModel.policyUrl(path, target),
    { method: 'PUT', body: { contextPolicy }, signal },
    (raw): THandlerPolicy | null => {
      const chosen = (raw as { readonly contextPolicy?: unknown } | null)?.contextPolicy;
      return isPolicy(chosen) ? chosen : (target && chosen === 'inherit' ? 'inherit' : null);
    },
  );
  if (!put.ok) return put;
  if (put.value === 'inherit') return readRuntimePolicy(path, target, signal);
  return { ok: true, value: target ? { contextPolicy: put.value, handlerPolicy: put.value } : { contextPolicy: put.value } };
}
