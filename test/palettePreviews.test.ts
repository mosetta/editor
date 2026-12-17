// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IDistributionEntry } from '@mosetta/content';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { TILES_HOLDER_TOKEN } from '@mosetta/runtime/client';
import type { ITilesHolder } from '@mosetta/runtime/client';
import { PreviewMountQueue } from '../tiles/content/previewMountQueue';
import { PreviewSize, SPECIMEN_VIEWPORT_HEIGHT } from '../tiles/content/previewSize';
import { SpecimenCard } from '../tiles/content/specimenCard';
import { PreviewZoomModal } from '../tiles/content/previewZoomModal';
import type { IZoomedSpecimen } from '../tiles/content/previewZoomModal';
import {
  collectConnectedPaletteAssets,
  isDataSaverEnabled,
  WorkbenchAssetPrefetcher,
} from '../tiles/content/workbenchAssetPrefetcher';
import type { IPrefetchCatalogEntry } from '../tiles/content/workbenchAssetPrefetcher';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const activeRoots: Array<{ root: Root; host: HTMLElement }> = [];

afterEach(() => {
  while (activeRoots.length > 0) {
    const item = activeRoots.pop();
    if (!item) continue;
    act(() => item.root.unmount());
    item.host.remove();
  }
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeCatalogEntry(name: string, extra: Partial<IPrefetchCatalogEntry & { previewSize?: unknown }> = {}): IPrefetchCatalogEntry {
  const ns = extra.reference?.namespace ?? '@mosetta/ui-kit-react';
  const ver = extra.reference?.version ?? '0.0.15';
  return {
    id: `${ns}@${ver}/${name}/component`,
    reference: { namespace: ns, name, type: 'component', version: ver },
    hasEditor: true,
    assets: [`${name}.component.css`],
    dependencies: ['deps/@mosetta/ui@0.0.60/css/base.css'],
    integrity: `sha256-${name}ComponentHash`,
    editorIntegrity: `sha256-${name}EditorHash`,
    editorAssets: [],
    editorDependencies: ['deps/@mosetta/ui@0.0.60/css/base.css', 'deps/@mosetta/ui@0.0.60/css/form.css'],
    ...extra,
  };
}

function mountInEditorDi(holder: ITilesHolder, element: React.ReactElement): HTMLDivElement {
  const di = new DiContainer();
  if (!di.hasByToken(DI_CONTAINER_TOKEN, GlobalScope.singleton())) {
    di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  }
  di.registerValueOfToken(TILES_HOLDER_TOKEN, holder);
  nodeStatesOf(di).set('editor-node', {
    node: { id: 'editor-node', reference: '@mosetta/editor@0.0.141/workbench/component', settings: {}, children: [] },
    ssrRendered: false,
    children: [],
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  activeRoots.push({ root, host });
  act(() => {
    root.render(
      createElement(
        ProvideDi,
        { di },
        createElement(
          ProvideDiScope,
          { scope: GlobalScope.singleton() },
          createElement(ProvideNode, { value: { id: 'editor-node' } }, element),
        ),
      ),
    );
  });
  return host;
}

describe('PM-0010 PreviewSize resolution', () => {
  it('reserves grid space from the manifest, including the custom width boundary and height cap', () => {
    const grid = (hint: unknown) => PreviewSize.grid(PreviewSize.resolve(hint));
    expect(grid('compact')).toEqual({ wide: false, viewportHeight: 112 });
    expect(grid(undefined)).toEqual({ wide: false, viewportHeight: 172 });
    expect(grid('wide')).toEqual({ wide: true, viewportHeight: 276 });
    expect(grid({ width: 767 })).toEqual(grid('card'));
    expect(grid({ width: 768 })).toEqual(grid('wide'));
    expect(grid({ width: 900, height: 900 }).viewportHeight).toBe(420);
    expect(grid({ width: 600, height: 250 }).viewportHeight).toBe(250);
  });

  it('resolves presets, custom dimensions, and defaults to card (520px)', () => {
    expect(PreviewSize.resolve(undefined)).toMatchObject({ width: 520, preset: 'card' });
    expect(PreviewSize.resolve('compact')).toMatchObject({ width: 320, preset: 'compact' });
    expect(PreviewSize.resolve('card')).toMatchObject({ width: 520, preset: 'card' });
    expect(PreviewSize.resolve('wide')).toMatchObject({ width: 1024, preset: 'wide' });
    expect(PreviewSize.resolve({ width: 800, height: 320 })).toMatchObject({ width: 800, height: 320, preset: 'custom' });
    expect(PreviewSize.resolve({ width: 50 })).toMatchObject({ width: 240, preset: 'custom' });
    expect(PreviewSize.resolve({ width: 9999 })).toMatchObject({ width: 1440, preset: 'custom' });
    expect(PreviewSize.resolve('unknown')).toMatchObject({ width: 520, preset: 'card' });
    expect(SPECIMEN_VIEWPORT_HEIGHT).toBe(200);
  });
});

describe('PM-0010 PreviewMountQueue bounded viewport-first scheduler', () => {
  it('limits concurrent mounts, prioritizes visible cards over offscreen buffer, and cleans up on clear', () => {
    const queue = new PreviewMountQueue(2);
    const granted: string[] = [];

    queue.enqueue('a', { order: 0, visible: true, onGrant: () => granted.push('a') });
    queue.enqueue('b', { order: 1, visible: true, onGrant: () => granted.push('b') });
    queue.enqueue('offscreen-first', { order: 2, visible: false, onGrant: () => granted.push('offscreen-first') });
    queue.enqueue('visible-later', { order: 5, visible: true, onGrant: () => granted.push('visible-later') });
    queue.enqueue('offscreen-second', { order: 3, visible: false, onGrant: () => granted.push('offscreen-second') });

    expect(granted).toEqual(['a', 'b']);
    expect(queue.snapshot()).toEqual({ active: 2, queued: 3, activeIds: ['a', 'b'] });

    // Releasing 'a' must grant 'visible-later' before 'offscreen-first'.
    queue.release('a');
    expect(granted).toEqual(['a', 'b', 'visible-later']);

    // Promoting 'offscreen-second' to visible makes it win over 'offscreen-first'.
    queue.updateVisibility('offscreen-second', true);
    queue.release('b');
    expect(granted).toEqual(['a', 'b', 'visible-later', 'offscreen-second']);

    // Clearing (palette switch) drops queued items and active slots cleanly.
    queue.clear();
    expect(queue.snapshot()).toEqual({ active: 0, queued: 0, activeIds: [] });
  });
});

describe('PM-0010 WorkbenchAssetPrefetcher', () => {
  it('collects only connected non-internal latest palette JS/CSS assets without duplicates', () => {
    const distributions: IDistributionEntry[] = [
      { id: 'd1', namespace: '@mosetta/ui-kit-react', version: '0.0.14', title: 'UI Kit' },
      { id: 'd2', namespace: '@mosetta/ui-kit-react', version: '0.0.15', title: 'UI Kit' },
      { id: 'd3', namespace: '@mosetta/blog-kit', version: '0.0.13', title: 'Blog' },
      { id: 'd4', namespace: '@mosetta/editor', version: '0.0.141', title: 'Editor', internal: true },
    ];
    const components: IPrefetchCatalogEntry[] = [
      makeCatalogEntry('button'),
      makeCatalogEntry('card'),
      makeCatalogEntry('oldButton', { reference: { namespace: '@mosetta/ui-kit-react', name: 'oldButton', type: 'component', version: '0.0.14' } }),
      makeCatalogEntry('post', { reference: { namespace: '@mosetta/blog-kit', name: 'post', type: 'component', version: '0.0.13' } }),
      makeCatalogEntry('shell', { reference: { namespace: '@mosetta/editor', name: 'shell', type: 'component', version: '0.0.141' }, internal: true }),
    ];

    const assets = collectConnectedPaletteAssets({
      components,
      distributions,
      disabledDistributions: ['@mosetta/blog-kit'],
      primaryBase: 'https://code.mosetta.dev/projects/platform/',
    });

    const urls = assets.map((a) => a.url);
    expect(new Set(urls).size).toBe(urls.length);
    // Includes ui-kit-react@0.0.15 only, excludes disabled blog-kit, internal editor, and older 0.0.14.
    expect(urls.some((u) => u.includes('@mosetta/ui-kit-react@0.0.15/button/button.component.js?v='))).toBe(true);
    expect(urls.some((u) => u.includes('@mosetta/ui-kit-react@0.0.15/button/button.editor.js?v='))).toBe(true);
    expect(urls.some((u) => u.includes('deps/@mosetta/ui@0.0.60/css/base.css'))).toBe(true);
    expect(urls.filter((u) => u.includes('base.css')).length).toBe(1);
    expect(urls.some((u) => u.includes('blog-kit'))).toBe(false);
    expect(urls.some((u) => u.includes('0.0.14'))).toBe(false);
    expect(urls.some((u) => u.includes('@mosetta/editor'))).toBe(false);
  });

  it('warms at most 2 assets in idle, pauses during navigation, deduplicates loaded URLs, and honors saveData', async () => {
    const idleCallbacks: Array<() => void> = [];
    const inflight: Array<ReturnType<typeof createDeferred<Response>>> = [];
    const fetched: Array<{ url: string; mode?: RequestMode; credentials?: RequestCredentials }> = [];
    let paused = false;

    const loadedSet = new Set(['https://code.mosetta.dev/already.css']);
    const prefetcher = new WorkbenchAssetPrefetcher({
      maxConcurrent: 2,
      isPaused: () => paused,
      isDataSaver: () => false,
      alreadyLoadedUrls: () => loadedSet,
      scheduleIdle: (cb) => {
        idleCallbacks.push(cb);
        return () => {
          const idx = idleCallbacks.indexOf(cb);
          if (idx >= 0) idleCallbacks.splice(idx, 1);
        };
      },
      fetchImpl: (input, init) => {
        const d = createDeferred<Response>();
        inflight.push(d);
        fetched.push({ url: String(input), mode: init?.mode, credentials: init?.credentials });
        return d.promise;
      },
    });

    prefetcher.setTargets([
      { url: 'https://code.mosetta.dev/already.css', kind: 'style' },
      { url: 'https://code.mosetta.dev/a.css', kind: 'style' },
      { url: 'https://code.mosetta.dev/a.js', kind: 'script' },
      { url: 'https://code.mosetta.dev/loaded-later.js', kind: 'script' },
      { url: 'https://code.mosetta.dev/b.js', kind: 'script' },
      { url: 'https://code.mosetta.dev/a.js', kind: 'script' },
    ]);

    expect(fetched).toHaveLength(0);
    expect(idleCallbacks).toHaveLength(1);

    // First idle slice starts strictly 2 fetches (skipping already.css and duplicate a.js)
    // with exact browser cache-key mode/credentials matching `<link>` and `<script crossOrigin="anonymous">`.
    idleCallbacks.shift()!();
    expect(fetched).toEqual([
      { url: 'https://code.mosetta.dev/a.css', mode: 'no-cors', credentials: 'include' },
      { url: 'https://code.mosetta.dev/a.js', mode: 'cors', credentials: 'same-origin' },
    ]);

    // Simulate `loaded-later.js` getting loaded on demand before the next idle slice.
    loadedSet.add('https://code.mosetta.dev/loaded-later.js');

    // Pause during active navigation: settling an in-flight request does not schedule the next one.
    paused = true;
    prefetcher.setPaused(true);
    inflight[0].resolve(new Response('body{}'));
    inflight[1].reject(new Error('transient network error'));
    await new Promise((r) => setTimeout(r, 0));
    expect(idleCallbacks).toHaveLength(0);
    expect(fetched).toHaveLength(2);

    // Resuming schedules the remaining asset cleanly despite the earlier error.
    paused = false;
    prefetcher.setPaused(false);
    expect(idleCallbacks).toHaveLength(1);
    idleCallbacks.shift()!();
    expect(fetched.map((f) => f.url)).toEqual([
      'https://code.mosetta.dev/a.css',
      'https://code.mosetta.dev/a.js',
      'https://code.mosetta.dev/b.js',
    ]);
    inflight[2].resolve(new Response('/* js */'));
    await new Promise((r) => setTimeout(r, 0));
    expect(prefetcher.snapshot()).toMatchObject({ queued: 0, inflight: 0, warmed: 2 });

    // Data saver disables prefetching completely.
    const saverFetch = vi.fn();
    const saverPrefetcher = new WorkbenchAssetPrefetcher({
      isDataSaver: () => true,
      fetchImpl: saverFetch,
    });
    saverPrefetcher.setTargets([{ url: 'https://code.mosetta.dev/c.js', kind: 'script' }]);
    expect(saverFetch).not.toHaveBeenCalled();
    expect(saverPrefetcher.snapshot().skippedSaveData).toBe(true);
    expect(isDataSaverEnabled({ connection: { saveData: true } } as unknown as Navigator)).toBe(true);
    expect(isDataSaverEnabled({ connection: { effectiveType: '2g' } } as unknown as Navigator)).toBe(true);
    expect(isDataSaverEnabled({ connection: { saveData: false, effectiveType: '4g' } } as unknown as Navigator)).toBe(false);
  });
});

describe('PM-0010 SpecimenCard & PreviewZoomModal UI resilience', () => {
  it('applies manifest previewSize before JS loads, isolates a failing block with Retry, and opens full-width zoom modal', async () => {
    let failBroken = true;
    const mountCalls: string[] = [];
    const holder: ITilesHolder = {
      getModule: () => undefined,
      prepare: async () => undefined,
      loadModule: async (ref) => {
        if (ref.includes('/broken/') && failBroken) {
          return { reference: ref, module: undefined, error: new Error('simulated chunk failure') };
        }
        if (ref.endsWith('/editor')) {
          return { reference: ref, module: { preview: 'self' } };
        }
        if (ref.endsWith('/page/component') || ref.endsWith('/page')) {
          return {
            reference: ref,
            module: {
              Component: () => null,
              mount: (el: HTMLElement) => {
                mountCalls.push(ref);
                el.innerHTML = '<div data-rendered-specimen="true">Specimen rendered</div>';
                return { render: () => undefined, unmount: () => { el.innerHTML = ''; } };
              },
            },
          };
        }
        return { reference: ref, module: { defaultSettings: () => ({}) } };
      },
    };

    const queue = new PreviewMountQueue(3);
    const wideCard = makeCatalogEntry('hero', { previewSize: 'wide' });
    const brokenCard = makeCatalogEntry('broken', { previewSize: 'compact' });
    const zoomed: IZoomedSpecimen[] = [];

    const host = mountInEditorDi(
      holder,
      createElement(
        'div',
        null,
        createElement(SpecimenCard, {
          component: wideCard,
          order: 0,
          queue,
          libraryRoot: undefined,
          latest: () => undefined,
          onOpen: vi.fn(),
          onZoom: (payload) => zoomed.push(payload),
        }),
        createElement(SpecimenCard, {
          component: brokenCard,
          order: 1,
          queue,
          libraryRoot: undefined,
          latest: () => undefined,
          onOpen: vi.fn(),
          onZoom: (payload) => zoomed.push(payload),
        }),
      ),
    );

    const frames = () => [...host.querySelectorAll<HTMLElement>('.distributions__specimen-view')].map((el) => el.style.height);
    expect(frames()).toEqual(['276px', '112px']);
    expect(host.querySelectorAll('[data-wide]')).toHaveLength(1);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    const heroEl = host.querySelector('[data-component="@mosetta/ui-kit-react@0.0.15/hero/component"]');
    const brokenEl = host.querySelector('[data-component="@mosetta/ui-kit-react@0.0.15/broken/component"]');
    expect(frames()).toEqual(['276px', '112px']);
    expect(heroEl?.querySelector('.distributions__specimen-head')?.lastElementChild?.previousElementSibling?.textContent).toBe('Open ›');
    expect(heroEl?.getAttribute('data-stage-width')).toBe('1024');
    expect(heroEl?.getAttribute('data-preview-size')).toBe('wide');
    expect(heroEl?.getAttribute('data-specimen')).toBe('ready');

    // Broken card fails cleanly without affecting sibling hero card, and exposes Retry.
    expect(brokenEl?.getAttribute('data-stage-width')).toBe('320');
    expect(brokenEl?.getAttribute('data-specimen')).toBe('failed');
    const retryBtn = brokenEl?.querySelector<HTMLButtonElement>('[data-test-id="specimen-retry"]');
    expect(retryBtn).toBeTruthy();

    // Clicking Retry recovers the broken card once the network recovers.
    failBroken = false;
    await act(async () => {
      retryBtn!.click();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(brokenEl?.getAttribute('data-specimen')).toBe('ready');

    // Clicking the zoom trigger on hero captures a valid zoom payload and PreviewZoomModal works with Escape & width presets.
    const zoomBtn = heroEl?.querySelector<HTMLButtonElement>('[data-test-id="specimen-zoom-button"]');
    expect(zoomBtn).toBeTruthy();
    act(() => zoomBtn!.click());
    expect(zoomed).toHaveLength(1);

    const onClose = vi.fn();
    const onOpenBlock = vi.fn();
    mountInEditorDi(
      holder,
      createElement(PreviewZoomModal, { item: zoomed[0], onClose, onOpenBlock }),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const modal = document.body.querySelector('[data-test-id="specimen-zoom-modal"]');
    expect(modal).toBeTruthy();
    expect(document.body.querySelector('[data-test-id="specimen-zoom-size"]')?.textContent).toContain('1024px');

    const compactChoice = document.body.querySelector<HTMLButtonElement>('[data-test-id="specimen-zoom-width"][data-width="compact"]');
    act(() => compactChoice!.click());
    expect(document.body.querySelector('[data-test-id="specimen-zoom-size"]')?.textContent).toContain('320px');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mountCalls.length).toBeGreaterThanOrEqual(2);
  });
});

it('holds the mount slot while a card is loading and releases it on settlement', async () => {
  const first = createDeferred<void>();
  const requested: string[] = [];
  const holder = {
    getModule: () => undefined,
    async loadModule(ref: string) {
      requested.push(ref);
      if (ref.includes('/slow/')) await first.promise;
      return { module: {} };
    },
  };
  const queue = new PreviewMountQueue(1);
  const cards = ['slow', 'next'].map((name, order) => createElement(SpecimenCard, {
    key: name, component: makeCatalogEntry(name), order, queue, libraryRoot: undefined,
    latest: () => undefined, onOpen: vi.fn(), onZoom: vi.fn(),
  }));
  mountInEditorDi(holder, createElement('div', null, ...cards));
  expect(queue.snapshot()).toMatchObject({ active: 1, queued: 1 });
  expect(requested.some((ref) => ref.includes('/next/'))).toBe(false);
  await act(async () => first.resolve());
  expect(requested.some((ref) => ref.includes('/next/'))).toBe(true);
  expect(queue.snapshot()).toMatchObject({ active: 0, queued: 0 });
});
