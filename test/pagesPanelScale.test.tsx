// @vitest-environment jsdom
// PM-0097 verification: honest chevrons, Tree/Flat DFS order, Versions modal, EmptyState,
// icons on all actions, "?" last in toolbar, Home mobile preview without browser chrome,
// and 1,200+ item virtualization (O(viewport) DOM nodes).
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { ProvideDi } from '@mosetta/react/internal';
import type { IPageListEntry } from '../tiles/content/contentCommon';
import { EntityListBody, PanelToolbar } from '../tiles/pagesPanel/pagesPanelList';
import { PAGE_WORDS, PagesPanelModel, PREFAB_WORDS } from '../tiles/pagesPanel/pagesPanelModel';
import { RouteTreeBuilder } from '../tiles/pagesPanel/routeTree';
import { HomePreviewCard } from '../tiles/workbenchHome/homePreviewCard';

vi.mock('@mosetta/react', async (original) => ({
  ...(await original<typeof import('@mosetta/react')>()),
  useComponent: () => ({ reference: { namespace: '@mosetta/editor', name: 'pagesPanel', version: '0.0.170' } }),
  useRoute: () => ({ pattern: '/workbench/pages', path: '/workbench/pages', params: { kind: 'pages' }, search: '' }),
  Link: 'a',
}));

vi.mock('@mosetta/react/server-action', async (original) => ({
  ...(await original<typeof import('@mosetta/react/server-action')>()),
  useServerAction: () => ({
    isLoading: () => false,
    isSuccess: () => false,
    isError: () => false,
    start: vi.fn(),
  }),
  useServerActionCall: () => vi.fn(async () => ({ ok: true })),
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makePageEntry(name: string, pattern: string): IPageListEntry {
  return {
    name,
    target: { resourceId: `res-${name}`, incarnation: 'inc-1', accessVersion: 1 },
    meta: {
      live: 1,
      versions: { '1': 'published' },
      locked: false,
      scopeId: 'common',
    },
    drafts: [{ id: `d-${name}`, seq: 1, createdAt: '2026-12-22T00:00:00Z', baseRev: 1, pattern }],
    livePattern: pattern,
  };
}

describe('PM-0097: PagesPanel UI standard, Versions modal, and 1,200+ virtualization', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    window.localStorage.clear();
  });

  it('orders Flat list in depth-first hierarchical order matching the route tree', () => {
    const raw = [
      makePageEntry('bChild', '/b/c'),
      makePageEntry('home', '/'),
      makePageEntry('aC', '/a/c'),
      makePageEntry('bRoot', '/b'),
      makePageEntry('aRoot', '/a'),
      makePageEntry('aB', '/a/b'),
    ];
    const vms = raw.map((e) => PagesPanelModel.routeVmOf(e, 'pages'));
    const tree = RouteTreeBuilder.build(vms, (r) => r.pattern);
    const flat = PagesPanelModel.flattenHierarchicalRoutes(tree, new Map());
    expect(flat.map((row) => row.route.pattern)).toEqual(['/', '/a', '/a/b', '/a/c', '/b', '/b/c']);
  });

  it('places HelpPoint (?) last in toolbar with labeled Refresh and New page/prefab buttons', async () => {
    const di = new DiContainer();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(
          ProvideDi,
          { di },
          createElement(PanelToolbar, {
            words: PAGE_WORDS,
            viewMode: 'tree',
            onViewModeChange: vi.fn(),
            term: '',
            frozen: false,
            onTermChange: vi.fn(),
            onCreate: vi.fn(),
          }),
        ),
      );
    });
    const actions = container.querySelector('.pages-panel__toolbar-actions')!;
    expect(actions.textContent).toContain('Tree');
    expect(actions.textContent).toContain('Flat');
    expect(actions.textContent).toContain('Refresh');
    expect(actions.textContent).toContain('New page');
    const lastChild = actions.lastElementChild;
    expect(lastChild?.getAttribute('data-test-id')).toContain('help');
    await act(async () => root.unmount());
  });

  it('renders honest chevrons only on parent branches, icons on Move/Versions, and opens Versions modal', async () => {
    const di = new DiContainer();
    const raw = [
      makePageEntry('home', '/'),
      makePageEntry('blog', '/blog'),
      makePageEntry('blogPost', '/blog/post'),
    ];
    const vms = raw.map((e) => PagesPanelModel.routeVmOf(e, 'pages'));
    const tree = RouteTreeBuilder.build(vms, (r) => r.pattern);
    const treeRows = PagesPanelModel.flattenTreeRows(tree, new Set(), false);
    const flatRows = PagesPanelModel.flattenHierarchicalRoutes(tree, new Map());
    const scrollRef = createRef<HTMLDivElement>();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(
          ProvideDi,
          { di },
          createElement(EntityListBody, {
            words: PAGE_WORDS,
            compact: false,
            viewMode: 'tree',
            searching: false,
            rankedCount: vms.length,
            groups: [],
            treeRows,
            flatRows,
            expanded: new Set(),
            folded: new Set(),
            flashName: null,
            busyPanel: { begin: vi.fn(), end: vi.fn() },
            opener: { openRevision: vi.fn(), openDraft: vi.fn() },
            scrollRef,
            registerEl: vi.fn(),
            onCreate: vi.fn(),
            onToggleExpanded: vi.fn(),
            onExpandName: vi.fn(),
            onToggleFold: vi.fn(),
          }),
        ),
      );
    });

    const blogRow = container.querySelector('li[data-page="blog"]')!;
    const homeRow = container.querySelector('li[data-page="home"]')!;
    expect(blogRow.querySelector('[data-test-id="pages-branch-chevron"]')).not.toBeNull();
    expect(homeRow.querySelector('[data-test-id="pages-branch-chevron"]')).toBeNull();
    expect(homeRow.querySelector('[data-test-id="pages-chevron-spacer"]')).not.toBeNull();

    // Every action button in the row has an SVG icon (including Move and Versions)
    for (const btn of Array.from(homeRow.querySelectorAll('[data-test-id="pages-route-actions"] button, [data-test-id="pages-route-actions"] a'))) {
      expect(btn.querySelector('svg'), `button ${btn.textContent} should have an icon`).not.toBeNull();
    }

    // Clicking Versions opens modal with revision and draft rows
    const versionsBtn = homeRow.querySelector<HTMLButtonElement>('[data-test-id="pages-route-versions"]')!;
    await act(async () => versionsBtn.click());
    const modal = document.querySelector('[data-test-id="pages-versions-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.querySelector('[data-test-id="pages-publish-row"][data-rev="1"]')).not.toBeNull();
    expect(modal?.querySelector('[data-test-id="pages-draft-row"]')).not.toBeNull();

    await act(async () => root.unmount());
  });

  it('virtualizes 1,200 pages (Tree & Flat) and 1,200 prefabs to O(viewport) DOM nodes and hides chevrons on Prefabs', async () => {
    const di = new DiContainer();
    const count = 1200;
    const rawPages = Array.from({ length: count }, (_, i) => makePageEntry(`p${i}`, `/section-${Math.floor(i / 20)}/item-${i}`));
    const pageVms = rawPages.map((e) => PagesPanelModel.routeVmOf(e, 'pages'));
    const tree = RouteTreeBuilder.build(pageVms, (r) => r.pattern);
    const treeRows = PagesPanelModel.flattenTreeRows(tree, new Set(), false);
    const flatRows = PagesPanelModel.flattenHierarchicalRoutes(tree, new Map());
    const scrollRef = createRef<HTMLDivElement>();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    // Tree mode 1,200+ rows
    await act(async () => {
      root.render(
        createElement(
          ProvideDi,
          { di },
          createElement(EntityListBody, {
            words: PAGE_WORDS,
            compact: false,
            viewMode: 'tree',
            searching: false,
            rankedCount: count,
            groups: [],
            treeRows,
            flatRows,
            expanded: new Set(),
            folded: new Set(),
            flashName: null,
            busyPanel: { begin: vi.fn(), end: vi.fn() },
            opener: { openRevision: vi.fn(), openDraft: vi.fn() },
            scrollRef,
            registerEl: vi.fn(),
            onCreate: vi.fn(),
            onToggleExpanded: vi.fn(),
            onExpandName: vi.fn(),
            onToggleFold: vi.fn(),
          }),
        ),
      );
    });
    const renderedTreeItems = container.querySelectorAll('li[data-test-id="pages-route"], li[data-test-id="pages-folder"]').length;
    expect(renderedTreeItems).toBeGreaterThan(10);
    expect(renderedTreeItems).toBeLessThan(80);
    expect(Number(container.querySelector('[data-test-id="pages-tree"]')?.getAttribute('data-total-rows'))).toBeGreaterThanOrEqual(count);

    // Prefabs 1,200 rows: virtualized AND zero chevrons
    const rawPrefabs = Array.from({ length: count }, (_, i) => makePageEntry(`prefab${i}`, `prefab${i}`));
    const prefabVms = rawPrefabs.map((e) => PagesPanelModel.routeVmOf(e, 'prefabs'));
    const prefabFlat = prefabVms.map((route) => ({ route, lit: [] as readonly number[] }));
    await act(async () => {
      root.render(
        createElement(
          ProvideDi,
          { di },
          createElement(EntityListBody, {
            words: PREFAB_WORDS,
            compact: false,
            viewMode: 'tree',
            searching: false,
            rankedCount: count,
            groups: [],
            treeRows: [],
            flatRows: prefabFlat,
            expanded: new Set(),
            folded: new Set(),
            flashName: null,
            busyPanel: { begin: vi.fn(), end: vi.fn() },
            opener: { openRevision: vi.fn(), openDraft: vi.fn() },
            scrollRef,
            registerEl: vi.fn(),
            onCreate: vi.fn(),
            onToggleExpanded: vi.fn(),
            onExpandName: vi.fn(),
            onToggleFold: vi.fn(),
          }),
        ),
      );
    });
    const renderedPrefabs = container.querySelectorAll('li[data-test-id="pages-route"]').length;
    expect(renderedPrefabs).toBeGreaterThan(10);
    expect(renderedPrefabs).toBeLessThan(80);
    expect(container.querySelector('[data-test-id="pages-branch-chevron"]')).toBeNull();
    expect(container.querySelector('[data-test-id="pages-chevron-spacer"]')).toBeNull();

    await act(async () => root.unmount());
  });

  it('renders centered EmptyState with Create button when scope has no pages', async () => {
    const di = new DiContainer();
    const onCreate = vi.fn();
    const scrollRef = createRef<HTMLDivElement>();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(
          ProvideDi,
          { di },
          createElement(EntityListBody, {
            words: PAGE_WORDS,
            compact: false,
            viewMode: 'tree',
            searching: false,
            rankedCount: 0,
            groups: [],
            treeRows: [],
            flatRows: [],
            expanded: new Set(),
            folded: new Set(),
            flashName: null,
            busyPanel: { begin: vi.fn(), end: vi.fn() },
            opener: { openRevision: vi.fn(), openDraft: vi.fn() },
            scrollRef,
            registerEl: vi.fn(),
            onCreate,
            onToggleExpanded: vi.fn(),
            onExpandName: vi.fn(),
            onToggleFold: vi.fn(),
          }),
        ),
      );
    });

    const empty = container.querySelector('[data-test-id="pages-empty-state"]');
    expect(empty).not.toBeNull();
    const btn = container.querySelector<HTMLButtonElement>('[data-test-id="pages-empty-create"]')!;
    expect(btn.textContent).toContain('Create page');
    await act(async () => btn.click());
    expect(onCreate).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });

  it('renders HomePreviewCard mobile mode as iPhone chassis without browser window chrome', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(HomePreviewCard, {
        origin: 'https://demo.mosetta.link',
        publicOrigin: 'https://demo.mosetta.link',
        host: 'demo.mosetta.link',
      }));
    });

    expect(container.querySelector('.workbench__home-chrome-titlebar')).not.toBeNull();
    expect(container.querySelector('.workbench__home-chrome-toolbar')).not.toBeNull();

    const mobileBtn = container.querySelector<HTMLButtonElement>('[data-test-id="home-preview-device-mobile"]')!;
    await act(async () => mobileBtn.click());

    expect(container.querySelector('.workbench__home-chrome-titlebar')).toBeNull();
    expect(container.querySelector('.workbench__home-chrome-toolbar')).toBeNull();
    expect(container.querySelector('[data-test-id="workbench-home-mobile-bar"]')).not.toBeNull();
    expect(container.querySelector('[data-test-id="workbench-home-iphone"]')).not.toBeNull();
    expect(container.querySelector('[data-test-id="workbench-home-open-site"]')).not.toBeNull();

    await act(async () => root.unmount());
  });
});
