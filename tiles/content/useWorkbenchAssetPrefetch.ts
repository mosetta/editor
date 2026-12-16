// Shell-level hook wiring `WorkbenchAssetPrefetcher` to Workbench navigation, visibility, and catalog.
import { useEffect, useRef, useState } from 'react';
import type { IDistributionEntry } from '@mosetta/content';
import { useServerAction } from '@mosetta/react/server-action';
import { EServerActionStart } from '@mosetta/server-action/client';
import { listComponentsToken } from './contentCommon';
import {
  collectConnectedPaletteAssets,
  isDataSaverEnabled,
  primaryHostBaseOf,
  WorkbenchAssetPrefetcher,
} from './workbenchAssetPrefetcher';
import type { IPrefetchCatalogEntry } from './workbenchAssetPrefetcher';

const INITIAL_WARMUP_DELAY_MS = 600;

export interface IUseWorkbenchAssetPrefetchOptions {
  readonly enabled: boolean;
  readonly paused: boolean;
  readonly disabledDistributions: readonly string[];
}

/**
 * Quietly warms connected tile palettes' static JS/CSS files into the browser cache from the
 * Workbench shell while idle, pausing whenever navigation or another request is active.
 */
export function useWorkbenchAssetPrefetch(options: IUseWorkbenchAssetPrefetchOptions): void {
  const { enabled, paused, disabledDistributions } = options;
  const [warmCatalog, setWarmCatalog] = useState(false);
  const catalog = useServerAction({
    token: listComponentsToken,
    input: {},
    ...(warmCatalog ? {} : { start: EServerActionStart.START_MANUAL }),
  });
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const prefetcherRef = useRef<WorkbenchAssetPrefetcher | null>(null);

  // Create one session-scoped prefetcher for the Workbench shell lifetime.
  useEffect(() => {
    const prefetcher = new WorkbenchAssetPrefetcher({
      isPaused: () => pausedRef.current || (typeof document !== 'undefined' && document.visibilityState === 'hidden'),
    });
    prefetcherRef.current = prefetcher;
    const onVisibility = (): void => {
      if (typeof document === 'undefined') return;
      prefetcher.setPaused(pausedRef.current || document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      prefetcher.stop();
      prefetcherRef.current = null;
    };
  }, []);

  useEffect(() => {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    prefetcherRef.current?.setPaused(paused || hidden);
  }, [paused]);

  // Trigger a single idle catalog read after the shell settles (reused by Tile palettes & Block picker).
  useEffect(() => {
    if (!enabled || paused || warmCatalog || isDataSaverEnabled()) return undefined;
    if (catalog.isSuccess() || catalog.isLoading()) {
      setWarmCatalog(true);
      return undefined;
    }
    const timer = setTimeout(() => {
      if (pausedRef.current || isDataSaverEnabled()) return;
      setWarmCatalog(true);
    }, INITIAL_WARMUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [enabled, paused, warmCatalog, catalog]);

  // Feed connected palettes' JS/CSS URLs to the prefetcher once catalog arrives.
  useEffect(() => {
    if (!enabled || !catalog.isSuccess() || !catalog.serverData.ok) return;
    const primaryBase = primaryHostBaseOf();
    if (!primaryBase) return;
    const components = catalog.serverData.components as readonly IPrefetchCatalogEntry[];
    const distributions: readonly IDistributionEntry[] = catalog.serverData.distributions ?? [];
    const assets = collectConnectedPaletteAssets({
      components,
      distributions,
      disabledDistributions,
      primaryBase,
    });
    prefetcherRef.current?.setTargets(assets);
  }, [enabled, catalog, disabledDistributions]);
}
