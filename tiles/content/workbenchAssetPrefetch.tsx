// Shell-level component wiring `WorkbenchAssetPrefetcher` to Workbench navigation, visibility, and catalog.
import { useEffect, useRef, useState } from 'react';
import type { IDistributionEntry } from '@mosetta/content';
import { useServerAction } from '@mosetta/react/server-action';
import { listComponentsToken } from './contentCommon';
import {
  collectConnectedPaletteAssets,
  isDataSaverEnabled,
  primaryHostBaseOf,
  WorkbenchAssetPrefetcher,
} from './workbenchAssetPrefetcher';
import type { IPrefetchCatalogEntry } from './workbenchAssetPrefetcher';

const INITIAL_WARMUP_DELAY_MS = 600;

export interface IWorkbenchAssetPrefetchProps {
  readonly enabled: boolean;
  readonly paused: boolean;
  readonly isBusy: () => boolean;
  readonly disabledDistributions: readonly string[];
}

interface IBridgeProps {
  readonly paused: boolean;
  readonly isBusy: () => boolean;
  readonly disabledDistributions: readonly string[];
}

/**
 * Mounts only after the initial Workbench shell settles so `listComponentsToken` runs with the
 * default `START_FROM_CLIENT` mode, sharing the exact same query cache entry with Tile palettes
 * and the Block picker while feeding connected palettes' JS/CSS URLs to `WorkbenchAssetPrefetcher`.
 */
function CatalogAssetPrefetchBridge({ paused, isBusy, disabledDistributions }: IBridgeProps): null {
  const catalog = useServerAction({ token: listComponentsToken, input: {} });
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const prefetcherRef = useRef<WorkbenchAssetPrefetcher | null>(null);

  useEffect(() => {
    const prefetcher = new WorkbenchAssetPrefetcher({
      isPaused: () => pausedRef.current
        || isBusyRef.current()
        || (typeof document !== 'undefined' && document.visibilityState === 'hidden'),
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

  useEffect(() => {
    if (!catalog.isSuccess() || !catalog.serverData.ok) return;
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
  }, [catalog, disabledDistributions]);

  return null;
}

/**
 * Quietly warms connected tile palettes' static JS/CSS files into the browser cache from the
 * Workbench shell while idle, pausing during active navigation or inflight server actions.
 */
export function WorkbenchAssetPrefetch({
  enabled,
  paused,
  isBusy,
  disabledDistributions,
}: IWorkbenchAssetPrefetchProps): React.ReactElement | null {
  const [armed, setArmed] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    if (!enabled || paused || armed || isDataSaverEnabled()) return undefined;
    const timer = setTimeout(() => {
      if (pausedRef.current || isDataSaverEnabled()) return;
      setArmed(true);
    }, INITIAL_WARMUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [enabled, paused, armed]);

  if (!enabled || !armed) return null;
  return (
    <CatalogAssetPrefetchBridge paused={paused}
                                isBusy={isBusy}
                                disabledDistributions={disabledDistributions} />
  );
}
