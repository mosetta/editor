// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { ProvideDi, ProvideDiScope } from '@mosetta/react/internal';
import { ROUTER_TOKEN } from '@mosetta/runtime/client';
import type { IOfferingModule } from '../tiles/content/apiClient';
import type { IPaletteCapabilitySnapshot } from '../tiles/content/paletteConsentClient';
import { ServerActionsView } from '../tiles/actions/actionsView';
import { ProjectInfoStore } from '../tiles/workbench/projectInfo';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_MODULES: readonly IOfferingModule[] = [
  {
    module: '@mosetta/editor@0.0.181/content/server',
    handlers: [],
    actions: [
      {
        name: 'listPages',
        description: 'Returns pages in scope',
        input: {
          type: 'object',
          required: ['scopeId'],
          properties: {
            scopeId: { type: 'string', default: 'common', description: 'Target scope' },
          },
        },
        capabilities: ['content.read', 'admin.api'],
        mcp: { name: 'list_pages', description: 'List pages', readOnly: true },
        permission: { name: 'content.read', target: 'scope', title: 'Read content' },
      },
      {
        name: 'streamEvents',
        description: 'Streams live events',
        input: {},
        capabilities: ['admin.api'],
        stream: true,
      },
    ],
  },
  {
    module: '@mosetta/editor@0.0.181/llmsTxt/server',
    handlers: [],
    actions: [
      {
        name: 'buildIndex',
        description: 'Builds llms.txt from published pages',
        input: {},
        capabilities: ['content.read'],
        provides: ['mosetta.llms-index'],
        address: { route: '/llms.txt' },
      },
    ],
  },
  {
    module: '@ext/crm@2.0.0/leads/server',
    handlers: [],
    actions: [
      {
        name: 'createLead',
        description: 'Sends lead to external CRM',
        input: {
          type: 'object',
          required: ['email'],
          properties: { email: { type: 'string', format: 'email' } },
        },
        capabilities: ['host.outbound'],
      },
    ],
  },
];

const SAMPLE_CAPS = new Map<string, IPaletteCapabilitySnapshot>([
  [
    '@mosetta/editor',
    {
      owner: true,
      palette: '@mosetta/editor',
      source: 'editor',
      version: '0.0.181',
      revision: 1,
      reviewedVersion: '0.0.181',
      tiles: [{ id: '@mosetta/editor@0.0.181/content/component', tile: 'content' }],
      actions: [],
      capabilities: [
        { name: 'content.read', required: true, granted: true, needsConsent: false },
        { name: 'admin.api', required: true, granted: true, needsConsent: false },
      ],
      hostGrants: { database: true, secrets: true, telemetry: true, contentWrite: true },
    },
  ],
  [
    '@ext/crm',
    {
      owner: true,
      palette: '@ext/crm',
      source: 'ext/crm',
      version: '2.0.0',
      revision: 0,
      reviewedVersion: null,
      tiles: [],
      actions: [],
      capabilities: [
        { name: 'host.outbound', required: true, granted: false, needsConsent: true },
      ],
      hostGrants: { database: false, secrets: false, telemetry: false, contentWrite: false },
      external: { id: 'crm', allowServerActions: false, enabled: true },
    },
  ],
]);

async function renderExplorer(modules = SAMPLE_MODULES) {
  window.history.replaceState(null, '', '/workbench/actions');
  vi.spyOn(ProjectInfoStore, 'describe').mockResolvedValue({
    host: 'demo.mosetta.link',
    publicOrigin: 'https://demo.mosetta.link',
    platformOrigin: 'https://platform.mosetta.link',
    signedIn: true,
    disabledDistributions: [],
    capabilities: { palettes: '/__mosetta__/distributions', services: '/__mosetta__/services' },
  } as never);

  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  const routerSnapshot = { pending: false, href: '/workbench/actions' };
  di.registerValueOfToken(ROUTER_TOKEN, {
    active: true,
    navigate: vi.fn(),
    prefetch: vi.fn(),
    href: (p: string) => p,
    snapshot: () => routerSnapshot,
    subscribe: () => () => undefined,
  } as never);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      createElement(
        ProvideDi,
        { di },
        createElement(
          ProvideDiScope,
          { scope: GlobalScope.singleton() },
          createElement(ServerActionsView, {
            injected: {
              listOffers: () => Promise.resolve(modules),
              readCapabilities: (palette) => Promise.resolve(SAMPLE_CAPS.get(palette) ?? null),
              readServices: () => Promise.resolve([]),
            },
          }),
        ),
      ),
    );
  });

  return {
    container,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe('ServerActionsView (jsdom)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('@ui:workbench.actions.grouping-and-collapse groups actions by Palette and Tile (including server-only tiles) with independent collapse', async () => {
    const view = await renderExplorer();
    expect(view.container.querySelectorAll('[data-test-id="sa-palette-row"]')).toHaveLength(2);
    expect(view.container.querySelectorAll('[data-test-id="sa-tile-row"]')).toHaveLength(3);
    expect(view.container.querySelectorAll('[data-test-id="sa-action-row"]')).toHaveLength(4);
    expect(view.container.querySelector('[data-tile="llmsTxt"] [data-test-id="sa-tile-server-only"]')).not.toBeNull();

    // Collapse only the `content` tile inside @mosetta/editor
    const contentToggle = view.container.querySelector<HTMLButtonElement>('[data-tile="content"] [data-test-id="sa-tile-toggle"]');
    await act(async () => {
      contentToggle?.click();
    });
    expect(view.container.querySelectorAll('[data-test-id="sa-action-row"]')).toHaveLength(2);
    expect(view.container.querySelector('[data-action="buildIndex"]')).not.toBeNull();

    // Collapse the entire @mosetta/editor palette
    const editorToggle = view.container.querySelector<HTMLButtonElement>('[data-palette="@mosetta/editor"] [data-test-id="sa-palette-toggle"]');
    await act(async () => {
      editorToggle?.click();
    });
    expect(view.container.querySelectorAll('[data-test-id="sa-tile-row"]')).toHaveLength(1);
    expect(view.container.querySelectorAll('[data-test-id="sa-action-row"]')).toHaveLength(1);

    await view.unmount();
  });

  it('@ui:workbench.actions.filters-and-chips filters by MCP, Extension Point, SSE, Approval required, and shows green/yellow/gray status chips', async () => {
    const view = await renderExplorer();

    // Verify green/yellow/gray chips are rendered truthfully
    expect(view.container.querySelector('[data-action="listPages"] [data-capability="content.read"]')?.getAttribute('data-status')).toBe('granted');
    expect(view.container.querySelector('[data-action="listPages"] [data-grant="database"]')?.getAttribute('data-status')).toBe('granted');
    expect(view.container.querySelector('[data-action="createLead"] [data-capability="host.outbound"]')?.getAttribute('data-status')).toBe('pending');
    expect(view.container.querySelector('[data-action="createLead"] [data-grant="database"]')?.getAttribute('data-status')).toBe('unavailable');
    expect(view.container.querySelector('[data-action="createLead"] [data-grant="secrets"]')?.getAttribute('data-status')).toBe('unavailable');

    // Verify integration badges
    expect(view.container.querySelector('[data-action="listPages"] [data-test-id="sa-chip-mcp"]')?.textContent).toContain('list_pages (read-only)');
    expect(view.container.querySelector('[data-action="buildIndex"] [data-test-id="sa-chip-ext"]')?.textContent).toBe('Ext: mosetta.llms-index');
    expect(view.container.querySelector('[data-action="buildIndex"] [data-test-id="sa-chip-route"]')?.textContent).toBe('Route: /llms.txt');
    expect(view.container.querySelector('[data-action="streamEvents"] [data-test-id="sa-chip-sse"]')?.textContent).toBe('SSE');

    // Toggle Approval required filter
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="sa-filter-approval"]')?.click();
    });
    expect(view.container.querySelectorAll('[data-test-id="sa-action-row"]')).toHaveLength(1);
    expect(view.container.querySelector('[data-action="createLead"]')).not.toBeNull();

    // Clear and toggle SSE filter
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="sa-filter-clear"]')?.click();
    });
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="sa-filter-sse"]')?.click();
    });
    expect(view.container.querySelectorAll('[data-test-id="sa-action-row"]')).toHaveLength(1);
    expect(view.container.querySelector('[data-action="streamEvents"]')).not.toBeNull();

    await view.unmount();
  });

  it('@ui:workbench.actions.inline-schema-details expands row inline with URL, schema table, JSON example, grants summary, and Manage palette link', async () => {
    const view = await renderExplorer();
    const row = view.container.querySelector<HTMLTableRowElement>('[data-action="listPages"]');
    expect(view.container.querySelector('[data-test-id="sa-detail-panel"]')).toBeNull();

    await act(async () => {
      row?.click();
    });

    const panel = view.container.querySelector('[data-test-id="sa-detail-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.querySelector('[data-test-id="sa-detail-url"]')?.textContent)
      .toBe('/api/server-action/@mosetta/editor@0.0.181/content/server/listPages');
    expect(panel?.querySelector('[data-test-id="sa-copy-url"]')).not.toBeNull();
    expect(panel?.querySelector('[data-test-id="sa-detail-schema-row"][data-field="scopeId"]')).not.toBeNull();
    const exampleJson = panel?.querySelector('[data-test-id="sa-detail-example-json"]')?.textContent ?? '';
    expect(JSON.parse(exampleJson)).toEqual({ scopeId: 'common' });
    expect(panel?.querySelector('[data-test-id="sa-copy-json"]')).not.toBeNull();
    expect(panel?.querySelector('[data-test-id="sa-detail-grant-row"][data-grant="database"]')?.getAttribute('data-status')).toBe('granted');
    const manageLink = panel?.querySelector<HTMLAnchorElement>('[data-test-id="sa-manage-palette-link"]');
    expect(manageLink?.getAttribute('href')).toBe('/workbench/palettes?palette=%40mosetta%2Feditor');
    expect(manageLink?.textContent).toBe('Manage palette capabilities\u00A0→');

    await view.unmount();

    const empty = await renderExplorer([]);
    expect(empty.container.querySelector('[data-test-id="sa-empty"]')).not.toBeNull();
    await empty.unmount();
  });
});
