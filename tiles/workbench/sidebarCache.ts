// Per-project SWR cache in sessionStorage for instant, zero-shift Workbench sidebar hydration (PM-0158).
import type { IScopesShown } from '../content/scopesRepository';
import type { IProjectInfo } from './projectInfo';

export interface ISidebarCacheSnapshot {
  readonly projectInfo?: IProjectInfo;
  readonly scopes?: IScopesShown;
  readonly hasAssistant?: boolean;
  readonly cachedAt: number;
}

const STORAGE_PREFIX = 'mosetta:wb:sidebar:v1:';
const CACHE_TTL_MS = 30 * 60 * 1000;

function storageKey(host: string): string {
  return `${STORAGE_PREFIX}${host.toLowerCase()}`;
}

function sessionStorageOf(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    // safe: storage may be blocked in private contexts or sandboxes
    return null;
  }
}

function currentHost(): string {
  return typeof window === 'undefined' ? '' : window.location.host;
}

/** Stale-while-revalidate cache for sidebar geometry (project capabilities, scopes, assistant link). */
export class SidebarCache {
  static read(host: string = currentHost()): ISidebarCacheSnapshot | null {
    if (!host) return null;
    const storage = sessionStorageOf();
    if (!storage) return null;
    try {
      const raw = storage.getItem(storageKey(host));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<ISidebarCacheSnapshot> | null;
      if (!parsed || typeof parsed.cachedAt !== 'number') return null;
      if (Date.now() - parsed.cachedAt > CACHE_TTL_MS) return null;
      return parsed as ISidebarCacheSnapshot;
    } catch {
      // safe: corrupted or inaccessible sessionStorage falls back to cold load
      return null;
    }
  }

  static write(patch: Omit<ISidebarCacheSnapshot, 'cachedAt'>, host: string = currentHost()): void {
    if (!host) return;
    const storage = sessionStorageOf();
    if (!storage) return;
    try {
      const existing = SidebarCache.read(host);
      const next: ISidebarCacheSnapshot = {
        ...(existing ?? {}),
        ...patch,
        cachedAt: Date.now(),
      };
      storage.setItem(storageKey(host), JSON.stringify(next));
    } catch {
      // safe: ignore storage quota or privacy-mode errors
    }
  }

  static clear(host?: string): void {
    const storage = sessionStorageOf();
    if (!storage) return;
    try {
      if (host) {
        storage.removeItem(storageKey(host));
        return;
      }
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
      }
      for (const key of keys) storage.removeItem(key);
    } catch {
      // safe: ignore storage access errors during test cleanup
    }
  }
}
