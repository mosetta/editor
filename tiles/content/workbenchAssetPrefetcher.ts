// Quiet shell-level background static prefetcher for connected tile palettes:
// waits for window load + active tab settle, warms JS and CSS artifacts in idle slices
// (at most 2 concurrent low-priority requests), yields on navigation/route changes and
// hidden tabs, respects `navigator.connection?.saveData`, and deduplicates across the session.
import { isDataSaverEnabled, isDocumentLoaded, loadedBrowserUrls, schedulePoliteIdle, waitForWindowLoad } from './workbenchAssetTargets';
import type { IPrefetchAsset } from './workbenchAssetTargets';

export {
  collectConnectedPaletteAssets, IDLE_FALLBACK_MS, isDataSaverEnabled, isDocumentLoaded,
  loadedBrowserUrls, primaryHostBaseOf, schedulePoliteIdle, waitForWindowLoad,
} from './workbenchAssetTargets';
export type { IPrefetchAsset, IPrefetchCatalogEntry } from './workbenchAssetTargets';

export const PREFETCH_MAX_CONCURRENT = 2;
const BUSY_BACKOFF_MS = 450;
const DEFAULT_ROUTE_YIELD_MS = 250;

export interface IPrefetcherSnapshot {
  readonly queued: number;
  readonly inflight: number;
  readonly warmed: number;
  readonly paused: boolean;
  readonly skippedSaveData: boolean;
}

export interface IWorkbenchAssetPrefetcherOptions {
  readonly maxConcurrent?: number;
  readonly routeYieldMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly isPaused?: () => boolean;
  readonly isDataSaver?: () => boolean;
  readonly isWindowLoaded?: () => boolean;
  readonly waitForLoad?: (onReady: () => void) => () => void;
  readonly scheduleIdle?: (cb: () => void) => () => void;
  readonly alreadyLoadedUrls?: () => ReadonlySet<string>;
}

function isAbortError(caught: unknown): boolean {
  return typeof caught === 'object' && caught !== null && (caught as { name?: unknown }).name === 'AbortError';
}

/**
 * Quiet background prefetcher owned by the Workbench shell.
 * Waits for document load, warms connected palettes' JS/CSS artifacts in idle slices
 * (1–2 concurrent low-priority requests), yields on navigation or hidden tabs, and disables
 * itself under `saveData`.
 */
export class WorkbenchAssetPrefetcher {
  private readonly maxConcurrent: number;
  private readonly routeYieldMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly isPausedCheck: () => boolean;
  private readonly isDataSaver: () => boolean;
  private readonly isWindowLoaded: () => boolean;
  private readonly waitForLoad: (onReady: () => void) => () => void;
  private readonly scheduleIdle: (cb: () => void) => () => void;
  private readonly alreadyLoadedUrls: () => ReadonlySet<string>;
  private readonly seen = new Set<string>();
  private readonly queue: IPrefetchAsset[] = [];
  private readonly activeControllers = new Set<AbortController>();
  private cancelLoadWait: (() => void) | null = null;
  private cancelIdle: (() => void) | null = null;
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  private yieldTimer: ReturnType<typeof setTimeout> | null = null;
  private inflight = 0;
  private warmed = 0;
  private loadEventFired = false;
  private paused = false;
  private yielding = false;
  private stopped = false;
  private skippedSaveData = false;

  constructor(options: IWorkbenchAssetPrefetcherOptions = {}) {
    const requested = options.maxConcurrent ?? PREFETCH_MAX_CONCURRENT;
    const finite = Number.isFinite(requested) ? Math.floor(requested) : PREFETCH_MAX_CONCURRENT;
    this.maxConcurrent = Math.max(1, Math.min(PREFETCH_MAX_CONCURRENT, finite));
    this.routeYieldMs = Math.max(0, Math.floor(options.routeYieldMs ?? DEFAULT_ROUTE_YIELD_MS));
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.isPausedCheck = options.isPaused ?? (() => false);
    this.isDataSaver = options.isDataSaver ?? (() => isDataSaverEnabled());
    this.isWindowLoaded = options.isWindowLoaded ?? (() => isDocumentLoaded());
    this.waitForLoad = options.waitForLoad ?? ((onReady) => waitForWindowLoad(onReady));
    this.scheduleIdle = options.scheduleIdle ?? ((cb) => schedulePoliteIdle(cb));
    this.alreadyLoadedUrls = options.alreadyLoadedUrls ?? (() => loadedBrowserUrls());
  }

  /** Enqueues new static assets for background warmup without duplicating previously seen or loaded URLs. */
  setTargets(assets: readonly IPrefetchAsset[]): void {
    if (this.stopped) return;
    if (this.isDataSaver()) {
      this.disableForDataSaver();
      return;
    }
    const loaded = this.alreadyLoadedUrls();
    for (const asset of assets) {
      if (!asset.url || this.seen.has(asset.url) || loaded.has(asset.url)) continue;
      this.seen.add(asset.url);
      this.queue.push(asset);
    }
    this.scheduleNext();
  }

  /** Pauses or resumes idle prefetching (for example while Workbench navigation is pending). */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.cancelScheduled();
      this.abortInflight();
      return;
    }
    this.scheduleNext();
  }

  /**
   * Yields the background queue on active route changes: cancels pending idle slices, aborts
   * in-flight low-priority requests (re-queuing aborted assets), and waits before resuming.
   */
  yieldForNavigation(delayMs: number = this.routeYieldMs): void {
    this.cancelScheduled();
    this.clearYieldTimer();
    this.abortInflight();
    if (this.stopped) return;
    if (delayMs <= 0) {
      this.yielding = false;
      this.scheduleNext();
      return;
    }
    this.yielding = true;
    this.yieldTimer = setTimeout(() => {
      this.yieldTimer = null;
      this.yielding = false;
      this.scheduleNext();
    }, delayMs);
  }

  /** Stops all future scheduling and aborts any in-flight background requests. */
  stop(): void {
    this.stopped = true;
    this.haltQueue();
  }

  snapshot(): IPrefetcherSnapshot {
    return {
      queued: this.queue.length,
      inflight: this.inflight,
      warmed: this.warmed,
      paused: this.paused || this.yielding || this.isPausedCheck(),
      skippedSaveData: this.skippedSaveData,
    };
  }

  private disableForDataSaver(): void {
    this.skippedSaveData = true;
    this.haltQueue();
  }

  private haltQueue(): void {
    this.yielding = false;
    this.cancelScheduled();
    this.clearYieldTimer();
    this.cancelLoadWait?.();
    this.cancelLoadWait = null;
    this.abortInflight();
    this.queue.length = 0;
  }

  private cancelScheduled(): void {
    if (this.cancelIdle) {
      this.cancelIdle();
      this.cancelIdle = null;
    }
    if (this.busyTimer !== null) {
      clearTimeout(this.busyTimer);
      this.busyTimer = null;
    }
  }

  private clearYieldTimer(): void {
    if (this.yieldTimer !== null) {
      clearTimeout(this.yieldTimer);
      this.yieldTimer = null;
    }
  }

  private abortInflight(): void {
    for (const controller of [...this.activeControllers]) {
      controller.abort();
    }
  }

  private hasWindowLoaded(): boolean {
    return this.loadEventFired || this.isWindowLoaded();
  }

  private canRun(): boolean {
    if (this.stopped || this.paused || this.yielding || this.isPausedCheck()) return false;
    if (!this.hasWindowLoaded()) return false;
    if (this.isDataSaver()) {
      this.disableForDataSaver();
      return false;
    }
    return this.queue.length > 0 && this.inflight < this.maxConcurrent;
  }

  private scheduleNext(): void {
    if (this.cancelIdle || this.busyTimer !== null || this.stopped || this.paused || this.yielding) return;
    if (this.queue.length === 0 || this.inflight >= this.maxConcurrent) return;
    if (this.isDataSaver()) {
      this.disableForDataSaver();
      return;
    }
    if (!this.hasWindowLoaded()) {
      if (!this.cancelLoadWait) {
        this.cancelLoadWait = this.waitForLoad(() => {
          this.loadEventFired = true;
          this.cancelLoadWait = null;
          this.scheduleNext();
        });
      }
      return;
    }
    if (this.isPausedCheck()) {
      this.busyTimer = setTimeout(() => {
        this.busyTimer = null;
        this.scheduleNext();
      }, BUSY_BACKOFF_MS);
      return;
    }
    this.cancelIdle = this.scheduleIdle(() => {
      this.cancelIdle = null;
      this.pump();
    });
  }

  private pump(): void {
    if (!this.canRun()) {
      this.scheduleNext();
      return;
    }
    const loaded = this.alreadyLoadedUrls();
    while (this.canRun()) {
      const asset = this.queue.shift();
      if (!asset) break;
      if (loaded.has(asset.url)) continue;
      this.warmOne(asset);
    }
    if (this.queue.length === 0) return;
    this.scheduleNext();
  }

  private warmOne(asset: IPrefetchAsset): void {
    this.inflight += 1;
    // Match the exact fetch mode and credentials used by `<script crossOrigin="anonymous">`
    // (`cors` + `same-origin`) and `<link rel="stylesheet">` (`no-cors` + `include`) so
    // warmed responses hit the browser HTTP cache without duplicate network transfers.
    const useCors = asset.cors ?? asset.kind === 'script';
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) this.activeControllers.add(controller);
    const init: RequestInit & { priority?: 'low' } = {
      mode: useCors ? 'cors' : 'no-cors',
      credentials: useCors ? 'same-origin' : 'include',
      cache: 'force-cache',
      priority: 'low',
      ...(controller ? { signal: controller.signal } : {}),
    };
    let pending: Promise<Response>;
    try {
      pending = Promise.resolve(this.fetchImpl(asset.url, init));
    } catch (caught: unknown) {
      pending = Promise.reject(caught);
    }
    void pending
      .then(async (res) => {
        // Read the body so Chromium commits the immutable response bytes into the HTTP cache.
        await res.arrayBuffer();
        this.warmed += 1;
      })
      .catch((caught: unknown) => {
        // safe: aborted prefetches yield to navigation and return to the queue for a later idle slice;
        // transient network failures are left to on-demand tile loading.
        if (controller?.signal.aborted && isAbortError(caught) && !this.stopped && !this.skippedSaveData) {
          this.queue.unshift(asset);
        }
      })
      .finally(() => {
        if (controller) this.activeControllers.delete(controller);
        this.inflight = Math.max(0, this.inflight - 1);
        this.scheduleNext();
      });
  }
}
