// Cross-release bridge for HTTP_RESPONSE_TOKEN ('@mosetta/runtime/http-response') and SSR
// workbench auth/canonical-host context carried on SSR_RENDER_CHANNEL_TOKEN.
import { SingleDiToken } from '@mosetta/di';
import { useDiOptional } from '@mosetta/react';
import { SSR_RENDER_CHANNEL_TOKEN } from '@mosetta/runtime/client';

export type TRedirectStatus = 301 | 302 | 303 | 307 | 308;

export interface IHttpResponseControl {
  redirect(location: string, status?: TRedirectStatus): void;
  setStatus(status: number): void;
}

export interface ISsrWorkbenchCaller {
  readonly id: string;
  readonly via?: string;
  readonly login?: string;
  readonly may?: readonly { readonly projectId: string; readonly permission: string; readonly scopeId: string }[];
}

export interface ISsrWorkbenchChannel {
  readonly requestOrigin?: string;
  readonly canonicalOrigin?: string | null;
  readonly authConfigured?: boolean;
  readonly caller?: ISsrWorkbenchCaller | null;
}

export type TWorkbenchSsrGate
  = | { readonly action: 'allow' }
    | { readonly action: 'redirect'; readonly location: string; readonly status: TRedirectStatus }
    | { readonly action: 'forbidden'; readonly status: 403 };

// mosetta-allow-di-token: cross-release bridge matching @mosetta/runtime/client HTTP_RESPONSE_TOKEN
export const WORKBENCH_HTTP_RESPONSE_TOKEN = new SingleDiToken<IHttpResponseControl>('@mosetta/runtime/http-response');

function isSafeFallbackUrl(raw: string): boolean {
  if (!raw || raw.length > 4096) return false;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

const FALLBACK_HTTP_RESPONSE: IHttpResponseControl = {
  redirect(location: string): void {
    if (typeof window === 'undefined' || !isSafeFallbackUrl(location)) return;
    window.location.assign(location);
  },
  setStatus(): void {
    // no-op outside SSR
  },
};

export function useWorkbenchHttpResponse(): IHttpResponseControl {
  return useDiOptional(WORKBENCH_HTTP_RESPONSE_TOKEN) ?? FALLBACK_HTTP_RESPONSE;
}

export function useWorkbenchSsrContext(): ISsrWorkbenchChannel | null {
  return (useDiOptional(SSR_RENDER_CHANNEL_TOKEN) as ISsrWorkbenchChannel | null | undefined) ?? null;
}

export function buildWorkbenchReturnPath(
  pathname: string | undefined,
  search: string | Readonly<Record<string, string>> | undefined,
): string {
  const path = pathname && pathname.startsWith('/') ? pathname : '/workbench';
  if (!search) return path;
  if (typeof search === 'string') {
    return search.startsWith('?') ? `${path}${search}` : `${path}?${search}`;
  }
  const serialized = new URLSearchParams(search).toString();
  return serialized ? `${path}?${serialized}` : path;
}

export function evaluateWorkbenchSsrGate(options: {
  readonly channel: ISsrWorkbenchChannel | null;
  readonly returnPath: string;
}): TWorkbenchSsrGate {
  const { channel, returnPath } = options;
  if (!channel) return { action: 'allow' };

  if (channel.canonicalOrigin && channel.requestOrigin) {
    try {
      const canonical = new URL(channel.canonicalOrigin);
      const current = new URL(channel.requestOrigin);
      if (canonical.host.toLowerCase() !== current.host.toLowerCase()) {
        return {
          action: 'redirect',
          location: new URL(returnPath, canonical.origin).toString(),
          status: 302,
        };
      }
    } catch {
      // ignore malformed origin metadata
    }
  }

  if (channel.authConfigured === true) {
    if (!channel.caller) {
      return {
        action: 'redirect',
        location: `/__mosetta__/identity/start?return=${encodeURIComponent(returnPath)}`,
        status: 302,
      };
    }
    if (Array.isArray(channel.caller.may) && channel.caller.may.length === 0) {
      return { action: 'forbidden', status: 403 };
    }
  }

  return { action: 'allow' };
}
