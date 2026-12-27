// @vitest-environment jsdom
// Regression tests for PM-0158 (Recent modal + SidebarCache), PM-0159 (Palette tabs), and PM-0160 (flat Roles/People modals + legacy /mcp cleanup).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { InertRouter, PAGE_MANAGER_TOKEN, ROUTER_TOKEN } from '@mosetta/runtime/client';
import type { IPageListEntry } from '../tiles/content/contentCommon';
import { ApiOffersModel } from '../tiles/content/apiClient';
import { PaletteDetailTabs } from '../tiles/content/paletteDetailTabs';
import { Sidebar } from '../tiles/workbench/workbenchNav';
import { SidebarCache } from '../tiles/workbench/sidebarCache';
import { PREVIEW_PROJECT_INFO, ProjectInfoStore } from '../tiles/workbench/projectInfo';
import { MEMBERS_REPOSITORY_TOKEN } from '../tiles/workbenchHome/membersRepository';
import { buildUnifiedCapabilities } from '../tiles/workbenchHome/roleEditorParts';
import { RolesView } from '../tiles/workbenchHome/rolesView';
import { PeopleView } from '../tiles/workbenchHome/peopleView';
import type { ISitePeople } from '../tiles/workbenchHome/peopleModel';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function createTestHost(tileName: string) {
  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  di.registerValueOfToken(ROUTER_TOKEN, new InertRouter());
  const pageState = { route: { path: '/workbench', pattern: '/workbench/{...rest}', params: {}, search: '' } };
  di.registerValueOfToken(PAGE_MANAGER_TOKEN, {
    getCurrentPage: () => pageState,
    snapshot: () => pageState,
    subscribe: () => () => undefined,
  } as never);
  nodeStatesOf(di).set('test-node', {
    node: { id: 'test-node', reference: `@mosetta/editor@0.0.187/${tileName}`, settings: {}, children: [] },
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
              createElement(ProvideNode, { value: { id: 'test-node' } }, node),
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

const SAMPLE_PEOPLE: ISitePeople = {
  projectId: 'proj-1',
  revision: 3,
  manage: true,
  assign: true,
  scopes: [
    { id: 'common', title: 'Common', description: '', resourceCount: 2, revision: 1, protected: true },
    { id: 'blog', title: 'Blog', description: '', resourceCount: 1, revision: 1, protected: false },
  ],
  permissions: [
    { name: 'content.read', target: 'scope', title: 'Read content', about: 'Read pages and drafts' },
    { name: 'content.publish', target: 'scope', title: 'Publish content', about: 'Publish pages' },
    { name: 'domains.manage', target: 'project', title: 'Manage domains', about: 'Manage custom domains' },
  ],
  roles: [
    {
      projectId: 'proj-1',
      id: 'owner',
      title: 'Owner',
      protected: true,
      allowances: [{ permission: '*', scopeId: '*' }],
      includes: [],
    },
    {
      projectId: 'proj-1',
      id: 'reader',
      title: 'Reader',
      protected: false,
      allowances: [{ permission: 'content.read', scopeId: 'common' }],
      includes: [],
    },
    {
      projectId: 'proj-1',
      id: 'editor',
      title: 'Editor',
      protected: false,
      allowances: [{ permission: 'content.publish', scopeId: 'blog' }],
      includes: ['reader'],
    },
  ],
  people: [
    {
      id: 'u-1',
      login: 'alice@mosetta.dev',
      grants: [{ roleId: 'owner' }, { roleId: 'editor' }],
    },
  ],
};

describe('UI Workbench Polish Wave (PM-0158, PM-0159, PM-0160)', () => {
  afterEach(() => {
    SidebarCache.clear();
    ProjectInfoStore.reset();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('PM-0158: replaces inline Recent list in sidebar with compact trigger button that opens mini-modal and persists SidebarCache', async () => {
    SidebarCache.write({ projectInfo: PREVIEW_PROJECT_INFO, hasAssistant: true }, 'demo.mosetta.dev');
    expect(SidebarCache.read('demo.mosetta.dev')?.projectInfo?.host).toBe('preview.mosetta.dev');
    expect(SidebarCache.read('demo.mosetta.dev')?.hasAssistant).toBe(true);

    const host = createTestHost('workbench');
    await host.render(createElement(Sidebar, {
      view: { view: 'home' },
      base: '/workbench',
      compact: false,
      pinned: false,
      recent: [
        { kind: 'pages', page: 'home', title: '/', at: 200 },
        { kind: 'prefabs', page: 'header', title: 'Site Header', at: 100 },
      ],
      project: PREVIEW_PROJECT_INFO,
      assistant: true,
      scopeClassName: 'wb-test-scope',
      onCompact: vi.fn(),
      onPinned: vi.fn(),
    }));

    // Inline recent list is gone; compact Recent button with badge is rendered
    expect(host.container.querySelector('[data-test-id="workbench-recent"]')).toBeNull();
    const trigger = host.container.querySelector<HTMLButtonElement>('[data-test-id="workbench-recent-trigger"]');
    expect(trigger).not.toBeNull();
    expect(host.container.querySelector('[data-test-id="workbench-recent-count"]')?.textContent).toBe('2');

    await act(async () => {
      trigger?.click();
    });

    const modal = document.body.querySelector('[data-test-id="workbench-recent-modal"]');
    expect(modal).not.toBeNull();
    const entries = modal?.querySelectorAll('[data-test-id="workbench-recent-entry"]');
    expect(entries).toHaveLength(2);
    expect(entries?.[0]?.textContent).toContain('/');
    expect(entries?.[1]?.textContent).toContain('Site Header');

    await host.unmount();
  });

  it('PM-0159: PaletteDetailTabs splits palette detail into Blocks, Capabilities, UI Slots, Data Extension Points, and Versions & Content with ?tab= sync', async () => {
    window.history.replaceState(null, '', '/workbench/palettes/@acme/blog?tab=capabilities');
    vi.spyOn(ProjectInfoStore, 'describe').mockResolvedValue(PREVIEW_PROJECT_INFO);
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/capabilities')) {
        return Promise.resolve(Response.json({
          owner: true,
          palette: '@acme/blog',
          version: '1.0.0',
          source: 'host',
          revision: 1,
          reviewedVersion: '1.0.0',
          actions: [],
          capabilities: [
            { name: 'content.read', required: true, granted: true, needsConsent: false },
          ],
        }));
      }
      if (url.includes('/extensions')) {
        return Promise.resolve(Response.json({
          owner: true,
          palette: '@acme/blog',
          version: '1.0.0',
          source: 'host',
          slots: [{ id: 's1', tile: 'nav', target: 'workbench.sidebar.links', order: 1, enabled: true }],
          points: [
            { moduleId: 'm1', action: 'a1', point: 'mosetta.llms-index', description: 'Index', enabled: true },
            { moduleId: 'm2', action: 'a2', point: 'mosetta.mcp-tools', description: 'MCP', enabled: true },
          ],
        }));
      }
      if (url.includes('/server-versions')) {
        return Promise.resolve(Response.json({
          owner: true,
          palette: '@acme/blog',
          hasServerActions: true,
          activeVersion: '1.0.0',
          legacyVersions: [],
        }));
      }
      return Promise.resolve(Response.json({ ok: true, pages: null }));
    }));

    const host = createTestHost('palettes');
    await host.render(createElement(PaletteDetailTabs, {
      shown: { id: '@acme/blog@1.0.0', namespace: '@acme/blog', version: '1.0.0', title: 'Blog' },
      blockCount: 4,
      deployed: ['1.0.0'],
      isDraft: false,
      servers: { offered: [], taken: [], modules: [] },
      blocksContent: createElement('div', { 'data-test-id': 'blocks-wall' }, 'Blocks grid'),
    }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Opens directly on Capabilities tab via ?tab=capabilities
    expect(host.container.querySelector('[data-test-id="palette-panel-capabilities"]')).not.toBeNull();
    expect(host.container.querySelector('[data-test-id="blocks-wall"]')).toBeNull();
    expect(host.container.querySelector('[data-test-id="palette-detail-tabs-blocks"]')?.textContent).toContain('4');
    expect(host.container.querySelector('[data-test-id="palette-detail-tabs-capabilities"]')?.textContent).toContain('1');
    expect(host.container.querySelector('[data-test-id="palette-detail-tabs-ui-slots"]')?.textContent).toContain('1');
    // Data Extension Points excludes mosetta.mcp-tools -> count is 1, not 2
    expect(host.container.querySelector('[data-test-id="palette-detail-tabs-data-extensions"]')?.textContent).toContain('1');
    expect(host.container.querySelector('[data-test-id="palette-detail-tabs-versions"]')).not.toBeNull();

    // Switching to Data Extension Points renders table with 0 mosetta.mcp-tools rows
    await act(async () => {
      host.container.querySelector<HTMLButtonElement>('[data-test-id="palette-detail-tabs-data-extensions"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(window.location.search).toContain('tab=data-extensions');
    expect(host.container.querySelector('[data-extension-name="mosetta.llms-index"]')).not.toBeNull();
    expect(host.container.querySelector('[data-extension-name="mosetta.mcp-tools"]')).toBeNull();

    await host.unmount();
  });

  it('PM-0160: merges Direct and Inherited capabilities into one flat table in Roles modal and removes nested cards in Roles & People modals', async () => {
    const unified = buildUnifiedCapabilities(
      SAMPLE_PEOPLE,
      [{ permission: 'content.publish', scopeId: 'blog' }],
      [
        { permission: 'content.publish', scopeId: 'blog' },
        { permission: 'content.read', scopeId: 'common' },
      ],
      false,
    );
    expect(unified.map((r) => [r.permission, r.source])).toEqual([
      ['content.publish', 'direct'],
      ['content.read', 'inherited'],
    ]);

    vi.spyOn(ProjectInfoStore, 'describe').mockResolvedValue(PREVIEW_PROJECT_INFO);
    const fakeMembersRepo = {
      list: vi.fn(async () => SAMPLE_PEOPLE),
      change: vi.fn(async () => SAMPLE_PEOPLE),
    };

    const rolesHost = createTestHost('roles');
    rolesHost.di.registerValueOfToken(MEMBERS_REPOSITORY_TOKEN, fakeMembersRepo as never);
    await rolesHost.render(createElement(RolesView));
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    });

    const editBtn = rolesHost.container.querySelectorAll<HTMLButtonElement>('[data-test-id="role-settings"]')[2];
    expect(editBtn).not.toBeUndefined();
    await act(async () => {
      editBtn?.click();
    });

    const roleModal = document.body.querySelector('[data-test-id="role-editor-modal"]');
    expect(roleModal).not.toBeNull();
    expect(roleModal?.classList.contains('nc-dialog--lg')).toBe(true);
    // Zero nested card panels inside modal
    expect(roleModal?.querySelectorAll('.wb-panel')).toHaveLength(0);
    expect(roleModal?.querySelector('[data-test-id="role-included-table"]')).not.toBeNull();
    expect(roleModal?.querySelector('[data-test-id="role-capabilities-table"]')).not.toBeNull();
    expect(roleModal?.querySelector('[data-test-id="role-capability-row"][data-source="direct"]')).not.toBeNull();
    expect(roleModal?.querySelector('[data-test-id="role-capability-row"][data-source="inherited"]')).not.toBeNull();
    await rolesHost.unmount();

    const peopleHost = createTestHost('people');
    peopleHost.di.registerValueOfToken(MEMBERS_REPOSITORY_TOKEN, fakeMembersRepo as never);
    await peopleHost.render(createElement(PeopleView));
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    });
    const personBtn = peopleHost.container.querySelector<HTMLButtonElement>('[data-test-id="person-manage"]');
    expect(personBtn).not.toBeNull();
    await act(async () => {
      personBtn?.click();
    });
    const personModal = document.body.querySelector('[data-test-id="person-roles-modal"]');
    expect(personModal).not.toBeNull();
    expect(personModal?.classList.contains('nc-dialog--lg')).toBe(true);
    expect(personModal?.querySelectorAll('.wb-panel')).toHaveLength(0);
    expect(personModal?.querySelector('[data-test-id="person-assigned-roles-table"]')).not.toBeNull();
    expect(personModal?.querySelectorAll('[data-test-id="person-assigned-role-row"]')).toHaveLength(2);
    expect(personModal?.querySelector('[data-test-id="person-remove-from-project"]')).not.toBeNull();
    await peopleHost.unmount();
  });

  it('PM-0160: filters legacy /mcp endpoints and Connector for assistants (MCP) offers out of /workbench/api', () => {
    const entries: readonly IPageListEntry[] = [
      {
        name: 'mcp',
        target: { resourceId: '1', incarnation: 'a', accessVersion: 1 },
        livePattern: '/mcp',
        drafts: [],
        meta: { scopeId: 'common', accessVersion: 1, live: 1, versions: { 1: 'published' }, endpoint: true },
      },
      {
        name: 'webhook',
        target: { resourceId: '2', incarnation: 'b', accessVersion: 1 },
        livePattern: '/hooks/stripe',
        drafts: [],
        meta: { scopeId: 'common', accessVersion: 1, live: 1, versions: { 1: 'published' }, endpoint: true },
      },
    ];
    const listed = ApiOffersModel.listedOf(entries);
    expect(listed.map((item) => item.route)).toEqual(['/hooks/stripe']);

    const offers = ApiOffersModel.offeredOf([
      {
        module: '@mosetta/editor@0.0.187/mcp/server',
        handlers: [
          { name: 'mcp', title: 'Connector for assistants (MCP)', description: 'Legacy MCP', route: '/mcp' },
          { name: 'webhook', title: 'Stripe webhook', description: 'Handles Stripe events', route: '/hooks/stripe' },
        ],
        actions: [],
      },
    ]);
    expect(offers.map((offer) => offer.name)).toEqual(['webhook']);
  });
});
