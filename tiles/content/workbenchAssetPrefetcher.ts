// Quiet shell-level background static prefetcher for connected tile palettes:
// warms JS and CSS artifacts in idle slices (1–2 files at a time), pauses during active navigation
// or hidden tabs, respects `navigator.connection?.saveData`, and deduplicates across the session.
import { isDataSaverEnabled, loadedBrowserUrls } from './workbenchAssetTargets';
import type { IPrefetchAsset } from './workbenchAssetTargets';

export {
  collectConnectedPaletteAssets,
  isDataSaverEnabled,
  loadedBrowserUrls,
  primaryHostBaseOf,
} from './workbenchAssetTargets';
export type { IPrefetchAsset, IPrefetchCatalogEntry } from './workbenchAssetTargets';

export const PREFETCH_MAX_CONCURRENT = 2;
const IDLE_FALLBACK_MS = 280;
const IDLE_TIMEOUT_MS = 2500;
const BUSY_BACKOFF_MS = 450;

export interface IPrefetcherSnapshot {
  readonly queued: number;
  readonly inflight: number;
  readonly warmed: number;
  readonly paused: boolean;
  readonly skippedSaveData: boolean;
}

export interface IWorkbenchAssetPrefetcherOptions {
  readonly maxConcurrent?: number;
  readonly fetchImpl?: typeof fetch;
  readonly isPaused?: () => boolean;
  readonly isDataSaver?: () => boolean;
  readonly scheduleIdle?: (cb: () => void) => () => void;
  readonly alreadyLoadedUrls?: () => ReadonlySet<string>;
}

function defaultIdleScheduler(cb: () => void): () => void {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(() => cb(), { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback?.(id);
  }
  const timer = setTimeout(cb, IDLE_FALLBACK_MS);
  return () => clearTimeout(timer);
}

/**
 * Quiet background prefetcher owned by the Workbench shell.
 * Warms connected palettes' JS/CSS artifacts in idle slices (1–2 concurrent requests), pausing on
 * active navigation or hidden tabs and disabling itself under `saveData`.
 */
export class WorkbenchAssetPrefetcher {
  private readonly maxConcurrent: number;

  private readonly fetchImpl: typeof fetch;

  private readonly isPausedCheck: () => boolean;

  private readonly isDataSaver: () => boolean;

  private readonly scheduleIdle: (cb: () => void) => () => void;

  private readonly alreadyLoadedUrls: () => ReadonlySet<string>;

  private readonly seen = new Set<string>();

  private readonly queue: IPrefetchAsset[] = [];

  private cancelIdle: (() => void) | null = null;

  private busyTimer: ReturnType<typeof setTimeout> | null = null;

  private inflight = 0;

  private warmed = 0;

  private paused = false;

  private stopped = false;

  private skippedSaveData = false;

  constructor(options: IWorkbenchAssetPrefetcherOptions = {}) {
    this.maxConcurrent = Math.max(1, Math.min(2, Math.floor(options.maxConcurrent ?? PREFETCH_MAX_CONCURRENT)));
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.isPausedCheck = options.isPaused ?? (() => false);
    this.isDataSaver = options.isDataSaver ?? (() => isDataSaverEnabled());
    this.scheduleIdle = options.scheduleIdle ?? defaultIdleScheduler;
    this.alreadyLoadedUrls = options.alreadyLoadedUrls ?? (() => loadedBrowserUrls());
  }

  /** Enqueues new static assets for background warmup without duplicating previously seen or loaded URLs. */
  setTargets(assets: readonly IPrefetchAsset[]): void {
    if (this.stopped) return;
    if (this.isDataSaver()) {
      this.skippedSaveData = true;
      this.queue.length = 0;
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
      return;
    }
    this.scheduleNext();
  }

  /** Stops all future scheduling (in-flight requests finish harmlessly without re-scheduling). */
  stop(): void {
    this.stopped = true;
    this.cancelScheduled();
    this.queue.length = 0;
  }

  snapshot(): IPrefetcherSnapshot {
    return {
      queued: this.queue.length,
      inflight: this.inflight,
      warmed: this.warmed,
      paused: this.paused || this.isPausedCheck(),
      skippedSaveData: this.skippedSaveData,
    };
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

  private canRun(): boolean {
    if (this.stopped || this.paused || this.isPausedCheck()) return false;
    if (this.isDataSaver()) {
      this.skippedSaveData = true;
      this.queue.length = 0;
      return false;
    }
    return this.queue.length > 0 && this.inflight < this.maxConcurrent;
  }

  private scheduleNext(): void {
    if (this.cancelIdle || this.busyTimer !== null || this.stopped || this.paused) return;
    if (this.queue.length === 0 || this.inflight >= this.maxConcurrent) return;
    if (this.isDataSaver()) {
      this.skippedSaveData = true;
      this.queue.length = 0;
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
    const init: RequestInit & { priority?: 'low' } = {
      mode: useCors ? 'cors' : 'no-cors',
      credentials: useCors ? 'same-origin' : 'include',
      cache: 'force-cache',
      priority: 'low',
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
      .catch(() => {
        // safe: best-effort idle cache warmup; on-demand tile load handles retries
      })
      .finally(() => {
        this.inflight = Math.max(0, this.inflight - 1);
        this.scheduleNext();
      });
  }
}
