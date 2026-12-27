// Low-priority cross-page hover route warmup with abort-on-navigation and data-saver protection.
import { DOCUMENT_QUERY_PARAM } from '@mosetta/core/internal';
import { isDataSaverEnabled, isDocumentLoaded } from '../content/workbenchAssetTargets';

interface IModulesHolder {
  prepare?(tree: unknown): Promise<void>;
}

function modulesHolderOf(): IModulesHolder | null {
  const host = globalThis as Record<string, unknown>;
  const candidate = host.__mosettaModules__ as IModulesHolder | undefined;
  return candidate && typeof candidate.prepare === 'function' ? candidate : null;
}

export interface IRouteWarmupRequest {
  readonly href: string;
  readonly key: string;
  readonly shouldContinue: () => boolean;
}

/**
 * Coordinates best-effort cross-page hover route warmups (`?__mosetta_doc=1` + module prepare),
 * enforcing document-load/saveData gates, `priority: 'low'`, and immediate abort on navigation.
 */
export class RouteWarmupCoordinator {
  private readonly warmed = new Set<string>();
  private readonly controllers = new Set<AbortController>();
  private readonly fetchImpl: typeof fetch;
  private readonly isWindowLoaded: () => boolean;
  private readonly isDataSaver: () => boolean;

  constructor(options: {
    readonly fetchImpl?: typeof fetch;
    readonly isWindowLoaded?: () => boolean;
    readonly isDataSaver?: () => boolean;
  } = {}) {
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.isWindowLoaded = options.isWindowLoaded ?? (() => isDocumentLoaded());
    this.isDataSaver = options.isDataSaver ?? (() => isDataSaverEnabled());
  }

  /** Starts a low-priority route warmup when the page is loaded, data-saver is off, and the key is unwarmed. */
  warm({ href, key, shouldContinue }: IRouteWarmupRequest): void {
    if (!this.isWindowLoaded() || this.isDataSaver() || this.warmed.has(key)) return;
    if (typeof window === 'undefined') return;
    this.warmed.add(key);
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) {
        this.warmed.delete(key);
        return;
      }
      url.hash = '';
      url.searchParams.set(DOCUMENT_QUERY_PARAM, '1');
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      if (controller) this.controllers.add(controller);
      const init: RequestInit & { priority?: 'low' } = {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        priority: 'low',
        ...(controller ? { signal: controller.signal } : {}),
      };
      void Promise.resolve(this.fetchImpl(url.href, init))
        .then(async (res) => {
          if (controller?.signal.aborted || !shouldContinue() || this.isDataSaver()) {
            this.warmed.delete(key);
            return;
          }
          if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return;
          const doc: unknown = await res.json();
          if (controller?.signal.aborted || !shouldContinue() || this.isDataSaver()) {
            this.warmed.delete(key);
            return;
          }
          await modulesHolderOf()?.prepare?.(doc);
        })
        .catch(() => {
          // safe: best-effort hover warmup; next click performs standard navigation
          this.warmed.delete(key);
        })
        .finally(() => {
          if (controller) this.controllers.delete(controller);
        });
    } catch {
      // safe: ignore invalid href during hover warmup
      this.warmed.delete(key);
    }
  }

  /** Aborts every in-flight hover route warmup so active navigation has uncontested bandwidth. */
  cancelAll(): void {
    for (const controller of [...this.controllers]) controller.abort();
    this.controllers.clear();
  }
}
