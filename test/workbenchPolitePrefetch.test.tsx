// @vitest-environment jsdom
import { act, createElement } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IDistributionEntry } from '@mosetta/content';
import { DI_CONTAINER_TOKEN, DiContainer } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideNode } from '@mosetta/react/internal';
import { DefaultPageManager, PAGE_MANAGER_TOKEN } from '@mosetta/runtime/client';
import {
  CLIENT_SERIALIZER_TOKEN,
  JsonClientSerializer,
  SERVER_ACTION_EXECUTOR_TOKEN,
  ServerActionExecutor,
} from '@mosetta/server-action/core';
import type { IExecuteServerActionOptions, IServerActionResult } from '@mosetta/server-action/core';
import { ServerDataManager } from '@mosetta/server-action/client';
import { EXECUTION_ENV_TOKEN, SSR_ACTION_RECORDER_TOKEN } from '@mosetta/server-action/internal';
import { WorkbenchAssetPrefetch } from '../tiles/content/workbenchAssetPrefetch';
import {
  IDLE_FALLBACK_MS,
  PREFETCH_MAX_CONCURRENT,
  schedulePoliteIdle,
  WorkbenchAssetPrefetcher,
} from '../tiles/content/workbenchAssetPrefetcher';
import type { IPrefetchCatalogEntry } from '../tiles/content/workbenchAssetPrefetcher';
import { RouteWarmupCoordinator } from '../tiles/workbench/routeWarmup';
import { useWorkbenchNavigation } from '../tiles/workbench/workbenchNavigation';
import type { IWorkbenchNavigation } from '../tiles/workbench/workbenchNavigation';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface IDeferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

function createDeferred<T>(): IDeferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAbortError(): Error {
  const err = new Error('The operation was aborted');
  err.name = 'AbortError';
  return err;
}

function makeCatalog(): {
  readonly components: readonly IPrefetchCatalogEntry[];
  readonly distributions: readonly IDistributionEntry[];
} {
  const distributions: IDistributionEntry[] = [
    { id: 'd-telemetry', namespace: '@mosetta/telemetry', version: '0.0.12', title: 'Telemetry' },
    { id: 'd-uikit', namespace: '@mosetta/ui-kit-react', version: '0.0.17', title: 'UI Kit' },
  ];
  const components: IPrefetchCatalogEntry[] = [
    {
      id: '@mosetta/telemetry@0.0.12/telemetryWorkspace/component',
      reference: { namespace: '@mosetta/telemetry', name: 'telemetryWorkspace', type: 'component', version: '0.0.12' },
      hasEditor: false,
      assets: ['dockview.css'],
      integrity: 'sha256-telemetryWorkspaceHash',
    },
    {
      id: '@mosetta/telemetry@0.0.12/telemetryQueryBar/component',
      reference: { namespace: '@mosetta/telemetry', name: 'telemetryQueryBar', type: 'component', version: '0.0.12' },
      hasEditor: false,
      assets: [],
      integrity: 'sha256-telemetryQueryBarHash',
    },
    {
      id: '@mosetta/ui-kit-react@0.0.17/button/component',
      reference: { namespace: '@mosetta/ui-kit-react', name: 'button', type: 'component', version: '0.0.17' },
      hasEditor: true,
      assets: ['button.component.css'],
      integrity: 'sha256-buttonComponentHash',
      editorIntegrity: 'sha256-buttonEditorHash',
    },
  ];
  return { components, distributions };
}

class CatalogExecutor extends ServerActionExecutor {
  readonly calls: string[] = [];

  executeServerAction = <TOutput,>(options: IExecuteServerActionOptions): Promise<IServerActionResult<TOutput>> => {
    this.calls.push(options.request.actionName);
    const { components, distributions } = makeCatalog();
    return Promise.resolve({
      requestHash: options.requestHash,
      output: { ok: true, components, distributions } as TOutput,
    });
  };
}

function createEditorDi(executor: ServerActionExecutor): DiContainer {
  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  di.registerValueOfToken(EXECUTION_ENV_TOKEN, 'browser');
  di.registerValueOfToken(SSR_ACTION_RECORDER_TOKEN, null);
  di.registerValueOfToken(CLIENT_SERIALIZER_TOKEN, new JsonClientSerializer());
  di.registerValueOfToken(SERVER_ACTION_EXECUTOR_TOKEN, executor);
  di.registerServices(ServerDataManager);
  di.registerValueOfToken(
    PAGE_MANAGER_TOKEN,
    new DefaultPageManager({ id: 'workbench', reference: '@mosetta/editor@0.0.191/page', origin: 'page=workbench', children: [] } as never),
  );
  nodeStatesOf(di).set('platform-workbench', {
    node: { id: 'platform-workbench', reference: '@mosetta/editor@0.0.191/workbench/component', children: [] },
    ssrRendered: false,
    children: [],
  });
  return di;
}

const activeRoots: Array<{ root: Root; host: HTMLElement }> = [];
const originalReadyState = Object.getOwnPropertyDescriptor(document, 'readyState');
const originalConnection = Object.getOwnPropertyDescriptor(navigator, 'connection');

function setDocumentReadyState(state: DocumentReadyState): void {
  Object.defineProperty(document, 'readyState', { value: state, configurable: true });
}

function setNavigatorSaveData(saveData: boolean | undefined): void {
  Object.defineProperty(navigator, 'connection', {
    value: saveData === undefined ? undefined : { saveData, effectiveType: '4g' },
    configurable: true,
  });
}

function installPageContentBase(hostBase: string): void {
  document.getElementById('pageContent')?.remove();
  const script = document.createElement('script');
  script.id = 'pageContent';
  script.type = 'application/json';
  script.textContent = JSON.stringify({ hostBase });
  document.body.appendChild(script);
}

function mountInWorkbenchDi(di: DiContainer, element: ReactElement): { root: Root; host: HTMLElement } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  activeRoots.push({ root, host });
  act(() => {
    root.render(
      createElement(
        ProvideDi,
        { di },
        createElement(ProvideNode, { value: { id: 'platform-workbench' } }, element),
      ),
    );
  });
  return { root, host };
}

afterEach(() => {
  while (activeRoots.length > 0) {
    const mounted = activeRoots.pop();
    if (!mounted) continue;
    act(() => mounted.root.unmount());
    mounted.host.remove();
  }
  document.getElementById('pageContent')?.remove();
  if (originalReadyState) Object.defineProperty(document, 'readyState', originalReadyState);
  else delete (document as unknown as Record<string, unknown>).readyState;
  if (originalConnection) Object.defineProperty(navigator, 'connection', originalConnection);
  else delete (navigator as unknown as Record<string, unknown>).connection;
  delete (globalThis as Record<string, unknown>).__mosettaModules__;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PM-0166 polite Workbench prefetch', () => {
  it('waits for window load, active tab settle, and idle before making any background fetch', async () => {
    vi.useFakeTimers();
    setDocumentReadyState('loading');
    setNavigatorSaveData(false);
    installPageContentBase('https://code.mosetta.link/projects/site/');

    const executor = new CatalogExecutor();
    const di = createEditorDi(executor);
    const idleCallbacks: Array<() => void> = [];
    const fetched: Array<{ url: string; priority?: string }> = [];
    let activeTabBusy = true;

    const scheduleIdle = (cb: () => void): (() => void) => {
      idleCallbacks.push(cb);
      return () => {
        const idx = idleCallbacks.indexOf(cb);
        if (idx >= 0) idleCallbacks.splice(idx, 1);
      };
    };

    const fetchImpl: typeof fetch = (input, init) => {
      const typedInit = init as (RequestInit & { priority?: string }) | undefined;
      fetched.push({ url: String(input), priority: typedInit?.priority });
      return Promise.resolve(new Response('/* warmed */'));
    };

    mountInWorkbenchDi(
      di,
      createElement(WorkbenchAssetPrefetch, {
        enabled: true,
        paused: false,
        isBusy: () => activeTabBusy,
        disabledDistributions: [],
        routeKey: 'api::/workbench/api',
        scheduleIdle,
        fetchImpl,
      }),
    );

    // Before window load: no catalog call, no idle scheduling, and zero background fetches even after timers.
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(executor.calls).toEqual([]);
    expect(idleCallbacks).toHaveLength(0);
    expect(fetched).toHaveLength(0);

    // Window finishes loading while active tab's initial requests are still busy: still zero background fetches.
    setDocumentReadyState('complete');
    await act(async () => {
      window.dispatchEvent(new Event('load'));
      vi.advanceTimersByTime(1000);
    });
    expect(executor.calls).toEqual([]);
    expect(idleCallbacks).toHaveLength(0);
    expect(fetched).toHaveLength(0);

    // Active tab finishes initial render and data fetches: arming waits for the idle callback.
    activeTabBusy = false;
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(executor.calls).toEqual([]);
    expect(fetched).toHaveLength(0);
    expect(idleCallbacks).toHaveLength(1);

    // First idle slice arms the catalog bridge, which schedules asset warmup strictly in the next idle slice.
    await act(async () => {
      idleCallbacks.shift()!();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(executor.calls).toEqual(['listComponents']);
    expect(fetched).toHaveLength(0);
    expect(idleCallbacks).toHaveLength(1);

    // Next idle slice starts at most 2 low-priority fetches (never flooding the HTTP/2 connection).
    await act(async () => {
      idleCallbacks.shift()!();
    });
    expect(fetched).toHaveLength(2);
    expect(fetched.every((req) => req.priority === 'low')).toBe(true);
  });

  it('uses requestIdleCallback when available and falls back to setTimeout(..., 1500) otherwise', () => {
    vi.useFakeTimers();

    const ricCalls: Array<{ cb: () => void; timeout?: number }> = [];
    const cancelledIds: number[] = [];
    const fakeRicWindow = {
      requestIdleCallback: (cb: () => void, opts?: { timeout?: number }) => {
        ricCalls.push({ cb, timeout: opts?.timeout });
        return 42;
      },
      cancelIdleCallback: (id: number) => cancelledIds.push(id),
    } as unknown as Window;

    const onRic = vi.fn();
    const cancelRic = schedulePoliteIdle(onRic, fakeRicWindow);
    expect(ricCalls).toHaveLength(1);
    expect(onRic).not.toHaveBeenCalled();
    cancelRic();
    expect(cancelledIds).toEqual([42]);

    const fakeNoRicWindow = {} as unknown as Window;
    const onFallback = vi.fn();
    schedulePoliteIdle(onFallback, fakeNoRicWindow);
    expect(IDLE_FALLBACK_MS).toBe(1500);
    vi.advanceTimersByTime(1499);
    expect(onFallback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it('strictly enforces concurrency <= 2 and priority: low even when callers request higher concurrency', async () => {
    const idleCallbacks: Array<() => void> = [];
    const inflight: Array<{ url: string; deferred: IDeferred<Response> }> = [];
    let currentInflight = 0;
    let peakInflight = 0;
    const priorities: Array<string | undefined> = [];

    const prefetcher = new WorkbenchAssetPrefetcher({
      maxConcurrent: 8,
      isWindowLoaded: () => true,
      isDataSaver: () => false,
      alreadyLoadedUrls: () => new Set(),
      scheduleIdle: (cb) => {
        idleCallbacks.push(cb);
        return () => {
          const idx = idleCallbacks.indexOf(cb);
          if (idx >= 0) idleCallbacks.splice(idx, 1);
        };
      },
      fetchImpl: (input, init) => {
        currentInflight += 1;
        peakInflight = Math.max(peakInflight, currentInflight);
        priorities.push((init as RequestInit & { priority?: string } | undefined)?.priority);
        const deferred = createDeferred<Response>();
        inflight.push({ url: String(input), deferred });
        return deferred.promise.finally(() => {
          currentInflight -= 1;
        });
      },
    });

    const targets = [
      'telemetryWorkspace.component.js',
      'dockview.css',
      'telemetryQueryBar.component.js',
      'canvas.component.js',
      'button.component.js',
      'card.component.js',
    ].map((file) => ({
      url: `https://code.mosetta.link/assets/${file}`,
      kind: file.endsWith('.css') ? ('style' as const) : ('script' as const),
    }));

    prefetcher.setTargets(targets);
    expect(inflight).toHaveLength(0);

    while (idleCallbacks.length > 0 || inflight.length > 0) {
      while (idleCallbacks.length > 0) idleCallbacks.shift()!();
      expect(currentInflight).toBeLessThanOrEqual(PREFETCH_MAX_CONCURRENT);
      const next = inflight.shift();
      if (!next) break;
      next.deferred.resolve(new Response('ok'));
      await new Promise((r) => setTimeout(r, 0));
    }

    expect(peakInflight).toBe(2);
    expect(priorities).toHaveLength(targets.length);
    expect(priorities.every((p) => p === 'low')).toBe(true);
    expect(prefetcher.snapshot()).toMatchObject({ queued: 0, inflight: 0, warmed: targets.length });
  });

  it('completely disables background asset prefetch and route warmup when navigator.connection.saveData is true', async () => {
    vi.useFakeTimers();
    setDocumentReadyState('complete');
    setNavigatorSaveData(true);
    installPageContentBase('https://code.mosetta.link/projects/site/');

    const executor = new CatalogExecutor();
    const di = createEditorDi(executor);
    const assetFetch = vi.fn();
    const idleCallbacks: Array<() => void> = [];

    mountInWorkbenchDi(
      di,
      createElement(WorkbenchAssetPrefetch, {
        enabled: true,
        paused: false,
        isBusy: () => false,
        disabledDistributions: [],
        routeKey: 'api::/workbench/api',
        scheduleIdle: (cb) => {
          idleCallbacks.push(cb);
          return () => undefined;
        },
        fetchImpl: assetFetch,
      }),
    );

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(executor.calls).toEqual([]);
    expect(idleCallbacks).toHaveLength(0);
    expect(assetFetch).not.toHaveBeenCalled();

    const routeFetch = vi.fn();
    const coordinator = new RouteWarmupCoordinator({ fetchImpl: routeFetch });
    coordinator.warm({ href: '/workbench/pages', key: 'list', shouldContinue: () => true });
    expect(routeFetch).not.toHaveBeenCalled();
  });

  it('yields and aborts in-flight background fetches on route change, re-queuing them once the new active tab settles', async () => {
    vi.useFakeTimers();
    setDocumentReadyState('complete');
    setNavigatorSaveData(false);
    installPageContentBase('https://code.mosetta.link/projects/site/');

    const executor = new CatalogExecutor();
    const di = createEditorDi(executor);
    const idleCallbacks: Array<() => void> = [];
    const requests: Array<{ url: string; signal?: AbortSignal; deferred: IDeferred<Response> }> = [];
    let activeTabBusy = false;

    const scheduleIdle = (cb: () => void): (() => void) => {
      idleCallbacks.push(cb);
      return () => {
        const idx = idleCallbacks.indexOf(cb);
        if (idx >= 0) idleCallbacks.splice(idx, 1);
      };
    };

    const fetchImpl: typeof fetch = (input, init) => {
      const deferred = createDeferred<Response>();
      const signal = init?.signal ?? undefined;
      if (signal) {
        signal.addEventListener('abort', () => deferred.reject(makeAbortError()), { once: true });
      }
      requests.push({ url: String(input), signal, deferred });
      return deferred.promise;
    };

    const mounted = mountInWorkbenchDi(
      di,
      createElement(WorkbenchAssetPrefetch, {
        enabled: true,
        paused: false,
        isBusy: () => activeTabBusy,
        disabledDistributions: [],
        routeKey: 'api::/workbench/api',
        routeYieldMs: 250,
        scheduleIdle,
        fetchImpl,
      }),
    );

    // Advance past paint + arm idle + first prefetch idle slice.
    await act(async () => {
      vi.advanceTimersByTime(50);
    });
    await act(async () => {
      idleCallbacks.shift()!();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      idleCallbacks.shift()!();
    });
    expect(requests).toHaveLength(2);
    const initialUrls = requests.map((r) => r.url);

    // User switches to /workbench/actions whose initial server actions are in-flight.
    activeTabBusy = true;
    await act(async () => {
      mounted.root.render(
        createElement(
          ProvideDi,
          { di },
          createElement(
            ProvideNode,
            { value: { id: 'platform-workbench' } },
            createElement(WorkbenchAssetPrefetch, {
              enabled: true,
              paused: false,
              isBusy: () => activeTabBusy,
              disabledDistributions: [],
              routeKey: 'actions::/workbench/actions',
              routeYieldMs: 250,
              scheduleIdle,
              fetchImpl,
            }),
          ),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // Both in-flight low-priority fetches were aborted immediately so the new tab has zero contention.
    expect(requests[0].signal?.aborted).toBe(true);
    expect(requests[1].signal?.aborted).toBe(true);
    expect(idleCallbacks).toHaveLength(0);

    // While the new tab is busy, no new background fetches are started.
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(requests).toHaveLength(2);
    expect(idleCallbacks).toHaveLength(0);

    // Once the new tab finishes its work and the next idle slice arrives, the re-queued assets resume warming.
    activeTabBusy = false;
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(idleCallbacks).toHaveLength(1);
    await act(async () => {
      idleCallbacks.shift()!();
    });
    expect(requests).toHaveLength(4);
    expect(new Set(requests.slice(2).map((r) => r.url))).toEqual(new Set(initialUrls));
  });

  it('defers hover route warmup until load and aborts in-flight hover warmup when user navigates', async () => {
    setDocumentReadyState('loading');
    setNavigatorSaveData(false);
    const prepareSpy = vi.fn(() => Promise.resolve());
    (globalThis as Record<string, unknown>).__mosettaModules__ = { prepare: prepareSpy };

    const hoverDeferred = createDeferred<Response>();
    const signals: Array<AbortSignal | undefined> = [];
    const priorities: Array<string | undefined> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      const typed = init as (RequestInit & { priority?: string }) | undefined;
      signals.push(typed?.signal ?? undefined);
      priorities.push(typed?.priority);
      return hoverDeferred.promise;
    });

    let nav: IWorkbenchNavigation | null = null;
    const di = createEditorDi(new CatalogExecutor());

    function NavProbe(): ReactElement {
      nav = useWorkbenchNavigation({
        route: { pattern: '/workbench/api/{...rest}', path: '/workbench/api', params: {}, search: {} },
        view: { view: 'api' },
        router: {
          active: true,
          snapshot: () => ({ pending: false, href: '/workbench/api' }),
          subscribe: () => () => undefined,
          navigate: () => Promise.resolve(true),
          back: () => undefined,
        },
        prefetchReady: true,
        isBusy: () => false,
      });
      return createElement('div');
    }

    mountInWorkbenchDi(di, createElement(NavProbe));

    // Before window load: hover prefetch is suppressed.
    nav!.prefetch('/workbench/pages', { view: 'list', kind: 'pages' });
    expect(fetchSpy).not.toHaveBeenCalled();

    // After window load: hover prefetch runs with priority: 'low' and an AbortSignal.
    setDocumentReadyState('complete');
    nav!.prefetch('/workbench/pages', { view: 'list', kind: 'pages' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(priorities).toEqual(['low']);
    expect(signals[0]?.aborted).toBe(false);

    // User clicks another tab: in-flight hover warmup is aborted and never invokes prepare(doc).
    await act(async () => {
      await nav!.navigate('/workbench/actions', { view: 'actions' });
    });
    expect(signals[0]?.aborted).toBe(true);

    hoverDeferred.resolve(new Response(JSON.stringify({ id: 'list' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('defers WorkbenchAssetPrefetcher until window load event and aborts mid-flight if saveData turns on', async () => {
    setDocumentReadyState('loading');
    const idleCallbacks: Array<() => void> = [];
    const requests: Array<{ url: string; signal?: AbortSignal; deferred: IDeferred<Response> }> = [];
    let dataSaver = false;

    const prefetcher = new WorkbenchAssetPrefetcher({
      isDataSaver: () => dataSaver,
      alreadyLoadedUrls: () => new Set(),
      scheduleIdle: (cb) => {
        idleCallbacks.push(cb);
        return () => {
          const idx = idleCallbacks.indexOf(cb);
          if (idx >= 0) idleCallbacks.splice(idx, 1);
        };
      },
      fetchImpl: (input, init) => {
        const deferred = createDeferred<Response>();
        const signal = init?.signal ?? undefined;
        if (signal) signal.addEventListener('abort', () => deferred.reject(makeAbortError()), { once: true });
        requests.push({ url: String(input), signal, deferred });
        return deferred.promise;
      },
    });

    prefetcher.setTargets([
      { url: 'https://code.mosetta.link/telemetryWorkspace.component.js', kind: 'script' },
      { url: 'https://code.mosetta.link/dockview.css', kind: 'style' },
      { url: 'https://code.mosetta.link/telemetryQueryBar.component.js', kind: 'script' },
    ]);

    // Before load event: neither idle nor fetch is scheduled.
    expect(idleCallbacks).toHaveLength(0);
    expect(requests).toHaveLength(0);

    // Dispatching window load schedules idle without starting fetches synchronously.
    window.dispatchEvent(new Event('load'));
    expect(idleCallbacks).toHaveLength(1);
    expect(requests).toHaveLength(0);

    // Running idle starts 2 fetches; flipping saveData on aborts them and empties the queue.
    idleCallbacks.shift()!();
    expect(requests).toHaveLength(2);
    dataSaver = true;
    prefetcher.setTargets([{ url: 'https://code.mosetta.link/extra.js', kind: 'script' }]);
    expect(requests[0].signal?.aborted).toBe(true);
    expect(requests[1].signal?.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(prefetcher.snapshot()).toMatchObject({ queued: 0, inflight: 0, skippedSaveData: true });
  });
});
