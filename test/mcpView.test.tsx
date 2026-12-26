// @vitest-environment jsdom
// UI tests for the Workbench `/workbench/mcp` surface (PM-0134).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { InertRouter, ROUTER_TOKEN } from '@mosetta/runtime/client';
import { McpView } from '../tiles/mcp/mcpView';
import type { IMcpCatalogSnapshot, IMcpOverrideMutation, IMcpSettingsClient } from '../tiles/mcp/mcpClient';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeSnapshot(overrides: Partial<IMcpCatalogSnapshot> = {}): IMcpCatalogSnapshot {
  return {
    endpointUrl: 'https://shop.mosetta.dev/mcp',
    canManage: true,
    palettes: [
      {
        palette: '@mosetta/editor',
        version: '0.0.182',
        source: 'host',
        external: false,
        builtin: true,
        enabled: true,
        distributionDisabled: false,
        capabilityStatus: 'granted',
        missingCapabilities: [],
        tools: [
          {
            actionKey: 'content.toolListPages',
            moduleId: '@mosetta/editor@0.0.182/content/server',
            tile: 'content',
            actionName: 'toolListPages',
            name: 'list_pages',
            description: 'List published pages and drafts',
            readOnly: true,
            kind: 'builtin',
            enabled: true,
            effectiveEnabled: true,
            capabilities: ['content.read'],
            capabilityStatus: 'granted',
            missingCapabilities: [],
          },
        ],
      },
      {
        palette: '@acme/shop',
        version: '1.0.0',
        source: 'ext/shop',
        external: true,
        builtin: false,
        enabled: true,
        distributionDisabled: false,
        capabilityStatus: 'needs-consent',
        missingCapabilities: ['host.outbound'],
        tools: [
          {
            actionKey: 'orders.listOrders',
            moduleId: '@acme/shop@1.0.0/orders/server',
            tile: 'orders',
            actionName: 'listOrders',
            name: 'list_orders',
            description: 'Read recent orders',
            readOnly: true,
            kind: 'mcp',
            enabled: true,
            effectiveEnabled: true,
            capabilities: [],
            capabilityStatus: 'none',
            missingCapabilities: [],
          },
          {
            actionKey: 'orders.cancelOrder',
            moduleId: '@acme/shop@1.0.0/orders/server',
            tile: 'orders',
            actionName: 'cancelOrder',
            name: 'cancel_order',
            description: 'Cancel an order in ERP',
            readOnly: false,
            kind: 'mcp',
            enabled: true,
            effectiveEnabled: false,
            capabilities: ['host.outbound'],
            capabilityStatus: 'needs-consent',
            missingCapabilities: ['host.outbound'],
          },
        ],
      },
    ],
    ...overrides,
  };
}

async function mountMcpView(client: IMcpSettingsClient): Promise<{ container: HTMLDivElement; unmount: () => Promise<void> }> {
  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  di.registerValueOfToken(ROUTER_TOKEN, new InertRouter());
  nodeStatesOf(di).set('mcp-node', {
    node: { id: 'mcp-node', reference: '@mosetta/editor@0.0.182/mcp', settings: {}, children: [] },
    ssrRendered: false,
    children: [],
  });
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
          createElement(ProvideNode, { value: { id: 'mcp-node' } }, createElement(McpView, { client })),
        ),
      ),
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

describe('McpView (/workbench/mcp)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('shows static /mcp URL, CopyButton, palette groups, readOnly badges, capability status, and toggles overrides', async () => {
    const mutations: IMcpOverrideMutation[] = [];
    const client: IMcpSettingsClient = {
      readCatalog: vi.fn(async () => makeSnapshot()),
      setOverride: vi.fn(async (input) => {
        mutations.push(input);
        return { ok: true, override: input };
      }),
    };

    const { container, unmount } = await mountMcpView(client);

    expect(container.querySelector('[data-test-id="mcp-endpoint-url"]')?.textContent).toBe('https://shop.mosetta.dev/mcp');
    expect(container.querySelector('[data-test-id="mcp-copy-url"]')).not.toBeNull();
    expect(container.querySelector('[data-test-id="mcp-cli-command"]')?.textContent).toContain('claude mcp add --transport http shop https://shop.mosetta.dev/mcp');
    expect(container.querySelector('[data-test-id="mcp-tool-readonly-list_pages"]')?.textContent).toBe('readOnly');
    expect(container.querySelector('[data-test-id="mcp-tool-readonly-cancel_order"]')).toBeNull();
    expect(container.querySelector('[data-test-id="mcp-manage-cap-@acme/shop"]')).not.toBeNull();

    // Toggle individual action off
    const cancelSwitch = container.querySelector('[data-test-id="mcp-tool-switch-cancel_order"]') as HTMLButtonElement;
    expect(cancelSwitch.getAttribute('aria-checked')).toBe('true');
    await act(async () => {
      cancelSwitch.click();
    });
    expect(mutations[0]).toEqual({
      palette: '@acme/shop',
      source: 'ext/shop',
      actionKey: 'orders.cancelOrder',
      enabled: false,
    });
    expect(cancelSwitch.getAttribute('aria-checked')).toBe('false');

    // Toggle whole palette off -> child switches become disabled
    const paletteSwitch = container.querySelector('[data-test-id="mcp-palette-switch-@acme/shop"]') as HTMLButtonElement;
    await act(async () => {
      paletteSwitch.click();
    });
    expect(mutations[1]).toEqual({
      palette: '@acme/shop',
      source: 'ext/shop',
      actionKey: '',
      enabled: false,
    });
    expect(paletteSwitch.getAttribute('aria-checked')).toBe('false');
    expect((container.querySelector('[data-test-id="mcp-tool-switch-list_orders"]') as HTMLButtonElement).disabled).toBe(true);

    // Search + EmptyState
    const searchInput = (
      container.querySelector('input[data-test-id="mcp-search"]')
      ?? container.querySelector('[data-test-id="mcp-search"] input')
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(searchInput, 'does-not-exist');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('[data-test-id="mcp-empty-filtered"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-test-id="mcp-empty-clear"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-test-id="mcp-table"]')).not.toBeNull();

    await unmount();
  });

  it('renders switches disabled with a read-only badge when canManage is false', async () => {
    const client: IMcpSettingsClient = {
      readCatalog: vi.fn(async () => makeSnapshot({ canManage: false })),
      setOverride: vi.fn(async () => {
        throw new Error('should not be called');
      }),
    };

    const { container, unmount } = await mountMcpView(client);

    expect(container.querySelector('[data-test-id="mcp-readonly-notice"]')).not.toBeNull();
    const switches = [...container.querySelectorAll('button[role="switch"]')] as HTMLButtonElement[];
    expect(switches.length).toBeGreaterThan(0);
    expect(switches.every((btn) => btn.disabled)).toBe(true);

    await unmount();
  });

  it('renders EmptyState when no tools exist and ErrorNotice when loading fails', async () => {
    const emptyClient: IMcpSettingsClient = {
      readCatalog: vi.fn(async () => makeSnapshot({ palettes: [] })),
      setOverride: vi.fn(),
    };
    const emptyMounted = await mountMcpView(emptyClient);
    expect(emptyMounted.container.querySelector('[data-test-id="mcp-empty"]')).not.toBeNull();
    await emptyMounted.unmount();

    const failClient: IMcpSettingsClient = {
      readCatalog: vi.fn(async () => {
        throw new Error('Gateway unavailable');
      }),
      setOverride: vi.fn(),
    };
    const failMounted = await mountMcpView(failClient);
    expect(failMounted.container.querySelector('[data-test-id="mcp-load-error"]')?.textContent).toContain('Gateway unavailable');
    await failMounted.unmount();
  });
});
