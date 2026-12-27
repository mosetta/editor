// Shell-level component wiring `WorkbenchAssetPrefetcher` to Workbench load, idle, navigation, visibility, and catalog.
import { useEffect, useRef, useState } from 'react';
import type { IDistributionEntry } from '@mosetta/content';
import { useServerAction } from '@mosetta/react/server-action';
import { listComponentsToken } from './contentCommon';
import {
  collectConnectedPaletteAssets,
  isDataSaverEnabled,
  primaryHostBaseOf,
  schedulePoliteIdle,
  waitForWindowLoad,
  WorkbenchAssetPrefetcher,
} from './workbenchAssetPrefetcher';
import type { IPrefetchCatalogEntry } from './workbenchAssetPrefetcher';
import { scheduleAfterPaint } from './workbenchAssetTargets';

const ARM_BUSY_BACKOFF_MS = 450;

export interface IWorkbenchAssetPrefetchProps {
  readonly enabled: boolean;
  readonly paused: boolean;
  readonly isBusy: () => boolean;
  readonly disabledDistributions: readonly string[];
  readonly routeKey?: string;
  readonly routeYieldMs?: number;
  readonly isDataSaver?: () => boolean;
  readonly scheduleIdle?: (cb: () => void) => () => void;
  readonly fetchImpl?: typeof fetch;
}

interface IBridgeProps {
  readonly paused: boolean;
  readonly isBusy: () => boolean;
  readonly disabledDistributions: readonly string[];
  readonly routeKey?: string;
  readonly routeYieldMs?: number;
  readonly isDataSaver?: () => boolean;
  readonly scheduleIdle?: (cb: () => void) => () => void;
  readonly fetchImpl?: typeof fetch;
}

function isTabHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * Mounts only after the window finishes loading, the active tab paints and settles, and an idle
 * slice fires, so `listComponentsToken` shares the query cache without competing with cold load.
 */
function CatalogAssetPrefetchBridge({
  paused,
  isBusy,
  disabledDistributions,
  routeKey,
  routeYieldMs,
  isDataSaver,
  scheduleIdle,
  fetchImpl,
}: IBridgeProps): null {
  const catalog = useServerAction({ token: listComponentsToken, input: {} });
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const isDataSaverRef = useRef(isDataSaver);
  isDataSaverRef.current = isDataSaver;
  const scheduleIdleRef = useRef(scheduleIdle);
  scheduleIdleRef.current = scheduleIdle;
  const fetchImplRef = useRef(fetchImpl);
  fetchImplRef.current = fetchImpl;
  const prevRouteKeyRef = useRef(routeKey);
  const prefetcherRef = useRef<WorkbenchAssetPrefetcher | null>(null);

  useEffect(() => {
    const prefetcher = new WorkbenchAssetPrefetcher({
      isPaused: () => pausedRef.current || isBusyRef.current() || isTabHidden(),
      isWindowLoaded: () => true,
      ...(routeYieldMs !== undefined ? { routeYieldMs } : {}),
      ...(isDataSaverRef.current ? { isDataSaver: () => Boolean(isDataSaverRef.current?.()) } : {}),
      ...(scheduleIdleRef.current ? { scheduleIdle: scheduleIdleRef.current } : {}),
      ...(fetchImplRef.current ? { fetchImpl: fetchImplRef.current } : {}),
    });
    prefetcherRef.current = prefetcher;
    const onVisibility = (): void => {
      prefetcher.setPaused(pausedRef.current || isTabHidden());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      prefetcher.stop();
      prefetcherRef.current = null;
    };
  }, []);

  useEffect(() => {
    prefetcherRef.current?.setPaused(paused || isTabHidden());
  }, [paused]);

  useEffect(() => {
    if (prevRouteKeyRef.current === routeKey) return;
    prevRouteKeyRef.current = routeKey;
    prefetcherRef.current?.yieldForNavigation();
  }, [routeKey]);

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
 * Workbench shell only after window load, active tab paint/data settle, and browser idle,
 * yielding on navigation and disabling itself under `saveData`.
 */
export function WorkbenchAssetPrefetch({
  enabled,
  paused,
  isBusy,
  disabledDistributions,
  routeKey,
  routeYieldMs,
  isDataSaver,
  scheduleIdle,
  fetchImpl,
}: IWorkbenchAssetPrefetchProps): React.ReactElement | null {
  const [armed, setArmed] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const isDataSaverRef = useRef(isDataSaver);
  isDataSaverRef.current = isDataSaver;
  const scheduleIdleRef = useRef(scheduleIdle);
  scheduleIdleRef.current = scheduleIdle;
  const dataSaverActive = (): boolean => (isDataSaverRef.current ? isDataSaverRef.current() : isDataSaverEnabled());

  useEffect(() => {
    if (!enabled || paused || armed || dataSaverActive()) return undefined;
    let disposed = false;
    let cancelStep: (() => void) | null = null;

    const armWhenIdle = (): void => {
      if (disposed || pausedRef.current || dataSaverActive()) return;
      if (isBusyRef.current() || isTabHidden()) {
        const timer = setTimeout(armWhenIdle, ARM_BUSY_BACKOFF_MS);
        cancelStep = () => clearTimeout(timer);
        return;
      }
      const idle = scheduleIdleRef.current ?? ((cb: () => void) => schedulePoliteIdle(cb));
      cancelStep = idle(() => {
        if (disposed || pausedRef.current || dataSaverActive()) return;
        if (isBusyRef.current() || isTabHidden()) {
          armWhenIdle();
          return;
        }
        setArmed(true);
      });
    };

    cancelStep = waitForWindowLoad(() => {
      if (disposed) return;
      cancelStep = scheduleAfterPaint(armWhenIdle);
    });

    return () => {
      disposed = true;
      cancelStep?.();
      cancelStep = null;
    };
  }, [enabled, paused, armed, routeKey]);

  if (!enabled || !armed || dataSaverActive()) return null;
  return (
    <CatalogAssetPrefetchBridge paused={paused}
                                isBusy={isBusy}
                                disabledDistributions={disabledDistributions}
                                routeKey={routeKey}
                                routeYieldMs={routeYieldMs}
                                isDataSaver={isDataSaver}
                                scheduleIdle={scheduleIdle}
                                fetchImpl={fetchImpl} />
  );
}
