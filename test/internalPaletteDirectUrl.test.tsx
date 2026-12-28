// @vitest-environment jsdom
// Regression tests for PM-0164: direct URL opening of internal palettes (/workbench/palettes/@mosetta/editor?tab=capabilities)
// and zero-shift cold-start placeholders in Workbench Sidebar.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { InertRouter, PAGE_MANAGER_TOKEN, ROUTER_TOKEN } from '@mosetta/runtime/client';
import {
  CLIENT_SERIALIZER_TOKEN,
  JsonClientSerializer,
  SERVER_ACTION_EXECUTOR_TOKEN,
  ServerActionExecutor,
} from '@mosetta/server-action/core';
import type { IExecuteServerActionOptions, IServerActionResult } from '@mosetta/server-action/core';
import { ServerDataManager } from '@mosetta/server-action/client';
import { EXECUTION_ENV_TOKEN, SSR_ACTION_RECORDER_TOKEN } from '@mosetta/server-action/internal';
import PalettesModule from '../tiles/palettes/palettes.component';
import { PREVIEW_PROJECT_INFO, ProjectInfoStore } from '../tiles/workbench/projectInfo';
import { SidebarCache } from '../tiles/workbench/sidebarCache';
import { Sidebar } from '../tiles/workbench/workbenchNav';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

class CatalogTestExecutor extends ServerActionExecutor {
  executeServerAction = <TOutput,>(options: IExecuteServerActionOptions): Promise<IServerActionResult<TOutput>> => {
    const { actionName } = options.request;
    if (actionName === 'listComponents') {
      return Promise.resolve({
        requestHash: options.requestHash,
        output: {
          ok: true,
          components: [
            {
              id: '@mosetta/editor@0.0.191/workbench/component',
              reference: { namespace: '@mosetta/editor', version: '0.0.191', name: 'workbench', type: 'component' },
              title: 'Workbench',
              internal: true,
              isRoot: false,
            },
            {
              id: '@mosetta/ui-kit-react@0.0.15/heading/component',
              reference: { namespace: '@mosetta/ui-kit-react', version: '0.0.15', name: 'heading', type: 'component' },
              title: 'Heading',
              internal: false,
              isRoot: false,
            },
          ],
          distributions: [
            {
              id: '@mosetta/editor@0.0.188',
              namespace: '@mosetta/editor',
              version: '0.0.188',
              title: 'Editor',
              internal: true,
            },
            {
              id: '@mosetta/editor@0.0.191',
              namespace: '@mosetta/editor',
              version: '0.0.191',
              title: 'Editor',
              internal: true,
            },
            {
              id: '@mosetta/ui-kit-react@0.0.15',
              namespace: '@mosetta/ui-kit-react',
              version: '0.0.15',
              title: 'UI Kit',
              internal: false,
            },
          ],
        } as TOutput,
      });
    }
    if (actionName === 'paletteDrafts') {
      return Promise.resolve({
        requestHash: options.requestHash,
        output: { ok: true, palettes: [] } as TOutput,
      });
    }
    return Promise.resolve({
      requestHash: options.requestHash,
      output: { ok: true } as TOutput,
    });
  };
}

function createPalettesTestHost(route: { path: string; pattern: string; params: Record<string, string | string[]>; search: string }) {
  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  di.registerValueOfToken(ROUTER_TOKEN, new InertRouter());
  di.registerValueOfToken(EXECUTION_ENV_TOKEN, 'browser');
  di.registerValueOfToken(SSR_ACTION_RECORDER_TOKEN, null);
  di.registerValueOfToken(CLIENT_SERIALIZER_TOKEN, new JsonClientSerializer());
  di.registerValueOfToken(SERVER_ACTION_EXECUTOR_TOKEN, new CatalogTestExecutor());
  di.registerServices(ServerDataManager);
  const pageState = { route };
  di.registerValueOfToken(PAGE_MANAGER_TOKEN, {
    getCurrentPage: () => pageState,
    snapshot: () => pageState,
    subscribe: () => () => undefined,
  } as never);
  nodeStatesOf(di).set('palettes-node', {
    node: { id: 'palettes-node', reference: '@mosetta/editor@0.0.191/palettes', settings: {}, children: [] },
    ssrRendered: false,
    children: [],
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    di,
    container,
    async render(node: ReturnType<typeof createElement>) {
      await act(async () => {
        root.render(
          createElement(
            ProvideDi,
            { di },
            createElement(
              ProvideDiScope,
              { scope: GlobalScope.singleton() },
              createElement(ProvideNode, { value: { id: 'palettes-node' } }, node),
            ),
          ),
        );
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function stubPaletteFetch(): void {
  vi.spyOn(ProjectInfoStore, 'describe').mockResolvedValue(PREVIEW_PROJECT_INFO);
  vi.stubGlobal('fetch', vi.fn((input: string | URL) => {
    const url = String(input);
    if (url.includes('/capabilities')) {
      return Promise.resolve(Response.json({
        owner: true,
        palette: '@mosetta/editor',
        version: '0.0.191',
        source: 'host',
        revision: 1,
        reviewedVersion: '0.0.191',
        actions: [],
        capabilities: [
          { name: 'content.read', required: true, granted: true, needsConsent: false },
        ],
      }));
    }
    if (url.includes('/extensions')) {
      return Promise.resolve(Response.json({
        owner: true,
        palette: '@mosetta/editor',
        version: '0.0.191',
        source: 'host',
        slots: [],
        points: [],
      }));
    }
    if (url.includes('/server-versions')) {
      return Promise.resolve(Response.json({
        owner: true,
        palette: '@mosetta/editor',
        hasServerActions: true,
        activeVersion: '0.0.191',
        legacyVersions: [],
      }));
    }
    if (url.includes('/__mosetta__/palettes')) {
      return Promise.resolve(Response.json({ distributions: [], disabled: [], owner: true, hosts: [], manage: false }));
    }
    return Promise.resolve(Response.json({ ok: true, pages: null, offered: [], taken: [], modules: [], hosts: [], manage: false }));
  }));
}

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe('PM-0164: direct URL to internal palette and cold-start sidebar layout stability', () => {
  afterEach(() => {
    SidebarCache.clear();
    ProjectInfoStore.reset();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens /workbench/palettes/@mosetta/editor?tab=capabilities directly on the Capabilities tab while keeping internal palettes hidden from the catalog list', async () => {
    window.history.replaceState(null, '', '/workbench/palettes/@mosetta/editor?tab=capabilities');
    stubPaletteFetch();

    const host = createPalettesTestHost({
      path: '/workbench/palettes/@mosetta/editor',
      pattern: '/workbench/palettes/{...name}',
      params: { name: ['@mosetta', 'editor'] },
      search: '?tab=capabilities',
    });

    await host.render(createElement(PalettesModule.Component));
    await flushAsync();

    // Detail view for @mosetta/editor opened directly (not reset to catalog list)
    const rootEl = host.container.querySelector('[data-test-id="distributions"]');
    expect(rootEl?.getAttribute('data-opened')).toBe('@mosetta/editor');
    expect(host.container.querySelector('[data-test-id="palette-panel-capabilities"]')).not.toBeNull();
    expect(host.container.querySelector('[data-test-id="palette-panel-blocks"]')).toBeNull();
    expect(host.container.querySelectorAll('[data-test-id="distribution-card"]')).toHaveLength(0);

    // Clicking Back returns to the catalog list where internal palettes remain hidden
    const backBtn = host.container.querySelector<HTMLButtonElement>('[data-test-id="distributions-back"]');
    expect(backBtn).not.toBeNull();
    await act(async () => {
      backBtn?.click();
    });
    await flushAsync();

    expect(window.location.pathname).toBe('/workbench/palettes');
    expect(window.location.search).toBe('');
    const cards = [...host.container.querySelectorAll('[data-test-id="distribution-card"]')];
    expect(cards.map((card) => card.getAttribute('data-distribution'))).toEqual(['@mosetta/ui-kit-react']);

    await host.unmount();
  });

  it('reserves All projects and Scope slots on cold start while project description is loading, and clears them when unavailable', async () => {
    const unresolved = ProjectInfoStore.fromLocation();
    vi.spyOn(ProjectInfoStore, 'describe').mockImplementation(() => new Promise(() => undefined));

    const host = createPalettesTestHost({
      path: '/workbench',
      pattern: '/workbench/{...rest}',
      params: {},
      search: '',
    });

    await host.render(createElement(Sidebar, {
      view: { view: 'home' },
      base: '/workbench',
      compact: false,
      pinned: false,
      recent: [],
      project: unresolved,
      projectLoading: true,
      assistant: false,
      onCompact: vi.fn(),
      onPinned: vi.fn(),
    }));

    expect(host.container.querySelector('[data-test-id="workbench-all-projects-placeholder"]')).not.toBeNull();
    expect(host.container.querySelector('[data-test-id="workbench-scope-placeholder"]')).not.toBeNull();

    // Once project info resolves on a hosted site, placeholders swap in-place to the real link and picker
    await host.render(createElement(Sidebar, {
      view: { view: 'home' },
      base: '/workbench',
      compact: false,
      pinned: false,
      recent: [],
      project: { ...PREVIEW_PROJECT_INFO, platformOrigin: 'https://platform.mosetta.link' },
      projectLoading: false,
      assistant: false,
      onCompact: vi.fn(),
      onPinned: vi.fn(),
    }));

    expect(host.container.querySelector('[data-test-id="workbench-all-projects-placeholder"]')).toBeNull();
    expect(host.container.querySelector('[data-test-id="workbench-all-projects"]')?.getAttribute('href')).toBe('https://platform.mosetta.link');

    // When loading finishes without platformOrigin or scopes (e.g. local dev), placeholders are not shown
    await host.render(createElement(Sidebar, {
      view: { view: 'home' },
      base: '/workbench',
      compact: false,
      pinned: false,
      recent: [],
      project: unresolved,
      projectLoading: false,
      assistant: false,
      onCompact: vi.fn(),
      onPinned: vi.fn(),
    }));

    expect(host.container.querySelector('[data-test-id="workbench-all-projects-placeholder"]')).toBeNull();
    expect(host.container.querySelector('[data-test-id="workbench-all-projects"]')).toBeNull();
    expect(host.container.querySelector('[data-test-id="workbench-scope-placeholder"]')).toBeNull();

    await host.unmount();
  });
});
