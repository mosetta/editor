// Client for project allowed redirect origins (/__mosetta__/redirect-origins).
import { Errors } from '@mosetta/core';

export const REDIRECT_ORIGINS_PATH = '/__mosetta__/redirect-origins';

export interface IRedirectOriginsSnapshot {
  readonly origins: readonly string[];
  readonly canManage: boolean;
}

const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_LABEL_RE = /^[a-z]{2,63}$/;
const PORT_RE = /^:\d{1,5}$/;

function isValidBaseDomain(host: string): boolean {
  if (!host || host.length > 253 || host.includes('*')) return false;
  const labels = host.split('.');
  if (labels.length < 2) return false;
  return labels.every((label) => DOMAIN_LABEL_RE.test(label)) && TLD_LABEL_RE.test(labels[labels.length - 1]);
}

function isValidPort(port: string): boolean {
  if (!port) return true;
  if (!PORT_RE.test(port)) return false;
  const num = Number(port.slice(1));
  return Number.isInteger(num) && num >= 1 && num <= 65535;
}

/** Validates and normalizes an exact HTTPS origin or `https://*.domain.tld` wildcard rule. */
export function normalizeRedirectOriginRule(raw: string): string | null {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 253 || /\s/.test(trimmed) || !trimmed.startsWith('https://')) return null;
  if (trimmed.startsWith('https://*.')) {
    const rest = trimmed.slice('https://*.'.length);
    if (!rest || /[/?#@\\]/.test(rest)) return null;
    const colon = rest.lastIndexOf(':');
    const host = colon === -1 ? rest : rest.slice(0, colon);
    const port = colon === -1 ? '' : rest.slice(colon);
    if (!isValidPort(port) || !isValidBaseDomain(host)) return null;
    return `https://*.${host}${port === ':443' ? '' : port}`;
  }
  if (trimmed.includes('*') || trimmed.endsWith('/')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    if (parsed.search || parsed.hash || (parsed.pathname !== '' && parsed.pathname !== '/')) return null;
    if (!isValidBaseDomain(parsed.hostname.toLowerCase())) return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isWildcardOriginRule(rule: string): boolean {
  return rule.startsWith('https://*.');
}

function parseSnapshot(body: unknown): IRedirectOriginsSnapshot {
  const rec = (body && typeof body === 'object' ? body : {}) as {
    origins?: unknown;
    canManage?: unknown;
    owner?: unknown;
  };
  const origins = Array.isArray(rec.origins) ? rec.origins.filter((item): item is string => typeof item === 'string') : [];
  return { origins, canManage: rec.canManage === true || rec.owner === true };
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown };
    if (typeof body.error === 'string' && body.error) return body.error;
    if (body.error && typeof body.error === 'object') {
      const nested = (body.error as { message?: unknown }).message;
      if (typeof nested === 'string' && nested) return nested;
    }
    if (typeof body.message === 'string' && body.message) return body.message;
  } catch {
    // ignore non-JSON body
  }
  return `Request failed (${response.status}).`;
}

export type TLoadRedirectOriginsResult
  = | { readonly supported: false }
    | { readonly supported: true; readonly snapshot: IRedirectOriginsSnapshot };

export async function fetchRedirectOrigins(fetchImpl: typeof fetch = fetch): Promise<TLoadRedirectOriginsResult> {
  const res = await fetchImpl(REDIRECT_ORIGINS_PATH, { headers: { accept: 'application/json' } });
  if (res.status === 404) return { supported: false };
  if (!res.ok) throw Errors.toError(await readErrorMessage(res));
  return { supported: true, snapshot: parseSnapshot(await res.json()) };
}

export async function saveRedirectOrigins(
  origins: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<IRedirectOriginsSnapshot> {
  const res = await fetchImpl(REDIRECT_ORIGINS_PATH, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ origins }),
  });
  if (!res.ok) throw Errors.toError(await readErrorMessage(res));
  return parseSnapshot(await res.json());
}
