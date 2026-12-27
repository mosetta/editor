// Pure unit tests for McpCatalogModel (filtering, summary, local overrides, CLI snippet, and API route guard).
import { describe, expect, it } from 'vitest';
import { ApiOffersModel } from '../tiles/content/apiClient';
import type { IMcpCatalogSnapshot, IMcpPaletteCatalogEntry } from '../tiles/mcp/mcpClient';
import { EMPTY_MCP_FILTER, McpCatalogModel } from '../tiles/mcp/mcpModel';

const SAMPLE_PALETTES: readonly IMcpPaletteCatalogEntry[] = [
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
        description: 'List site pages and drafts',
        readOnly: true,
        kind: 'builtin',
        enabled: true,
        effectiveEnabled: true,
        capabilities: ['content.read'],
        capabilityStatus: 'granted',
        missingCapabilities: [],
      },
      {
        actionKey: 'content.toolPublishPage',
        moduleId: '@mosetta/editor@0.0.182/content/server',
        tile: 'content',
        actionName: 'toolPublishPage',
        name: 'publish_page',
        description: 'Publish a draft page live',
        readOnly: false,
        kind: 'builtin',
        enabled: false,
        effectiveEnabled: false,
        capabilities: ['content.write'],
        capabilityStatus: 'granted',
        missingCapabilities: [],
      },
    ],
  },
  {
    palette: '@acme/shop',
    version: '1.2.0',
    source: 'ext/shop',
    external: true,
    builtin: false,
    enabled: true,
    distributionDisabled: false,
    capabilityStatus: 'needs-consent',
    missingCapabilities: ['host.outbound'],
    tools: [
      {
        actionKey: 'orders.syncExternal',
        moduleId: '@acme/shop@1.2.0/orders/server',
        tile: 'orders',
        actionName: 'syncExternal',
        name: 'sync_orders',
        description: 'Sync orders with ERP',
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
];

describe('McpCatalogModel', () => {
  it('computes summaries and filters by search, readOnly, disabled, and needsAttention', () => {
    const base = McpCatalogModel.filter(SAMPLE_PALETTES, EMPTY_MCP_FILTER);
    expect(base.summary).toEqual({
      totalPalettes: 2,
      totalTools: 3,
      activeTools: 1,
      readOnlyTools: 1,
      attentionTools: 1,
    });

    const byQuery = McpCatalogModel.filter(SAMPLE_PALETTES, { ...EMPTY_MCP_FILTER, query: 'erp' });
    expect(byQuery.matchedTools).toBe(1);
    expect(byQuery.palettes[0].palette).toBe('@acme/shop');

    const readOnly = McpCatalogModel.filter(SAMPLE_PALETTES, { ...EMPTY_MCP_FILTER, readOnlyOnly: true });
    expect(readOnly.palettes.flatMap((p) => p.tools.map((t) => t.name))).toEqual(['list_pages']);

    const disabled = McpCatalogModel.filter(SAMPLE_PALETTES, { ...EMPTY_MCP_FILTER, disabledOnly: true });
    expect(disabled.palettes.flatMap((p) => p.tools.map((t) => t.name))).toEqual(['publish_page']);

    const attention = McpCatalogModel.filter(SAMPLE_PALETTES, { ...EMPTY_MCP_FILTER, needsAttentionOnly: true });
    expect(attention.palettes.flatMap((p) => p.tools.map((t) => t.name))).toEqual(['sync_orders']);
  });

  it('applies palette and action overrides without mutating capability-blocked status', () => {
    const snapshot: IMcpCatalogSnapshot = {
      endpointUrl: 'https://demo.mosetta.dev/mcp',
      canManage: true,
      palettes: SAMPLE_PALETTES,
    };

    const actionEnabled = McpCatalogModel.applyOverride(snapshot, {
      palette: '@mosetta/editor',
      source: 'host',
      actionKey: 'content.toolPublishPage',
      enabled: true,
    });
    expect(actionEnabled.palettes[0].tools[1].enabled).toBe(true);
    expect(actionEnabled.palettes[0].tools[1].effectiveEnabled).toBe(true);

    const paletteDisabled = McpCatalogModel.applyOverride(actionEnabled, {
      palette: '@mosetta/editor',
      source: 'host',
      actionKey: '',
      enabled: false,
    });
    expect(paletteDisabled.palettes[0].enabled).toBe(false);
    expect(paletteDisabled.palettes[0].tools.every((tool) => !tool.effectiveEnabled)).toBe(true);
    // Individual action enabled flags are preserved when palette is toggled back on.
    const paletteReenabled = McpCatalogModel.applyOverride(paletteDisabled, {
      palette: '@mosetta/editor',
      source: 'host',
      actionKey: '',
      enabled: true,
    });
    expect(paletteReenabled.palettes[0].tools.every((tool) => tool.effectiveEnabled)).toBe(true);
  });

  it('builds CLI/JSON/HTTP snippets, capabilities link, and rejects /mcp in custom API routes', () => {
    expect(McpCatalogModel.claudeCliCommand('https://shop.mosetta.dev/mcp'))
      .toBe('claude mcp add --transport http shop https://shop.mosetta.dev/mcp');
    expect(McpCatalogModel.claudeCliCommand('http://127.0.0.1:4123/mcp'))
      .toBe('claude mcp add --transport http mosetta-site http://127.0.0.1:4123/mcp');
    expect(McpCatalogModel.codexCliCommand('https://shop.mosetta.dev/mcp'))
      .toBe('codex mcp add shop --url https://shop.mosetta.dev/mcp');
    expect(JSON.parse(McpCatalogModel.cursorJsonConfig('https://shop.mosetta.dev/mcp')))
      .toEqual({ mcpServers: { shop: { url: 'https://shop.mosetta.dev/mcp' } } });
    expect(McpCatalogModel.genericHttpSnippet('https://shop.mosetta.dev/mcp'))
      .toContain('POST https://shop.mosetta.dev/mcp');
    expect(McpCatalogModel.genericHttpSnippet('https://shop.mosetta.dev/mcp'))
      .toContain('Authorization: Bearer');
    expect(McpCatalogModel.paletteCapabilitiesHref('/workbench', '@acme/shop'))
      .toBe('/workbench/palettes/@acme/shop?tab=capabilities');
    expect(McpCatalogModel.pluralize(1, 'palette', 'palettes')).toBe('1\u00A0palette');
    expect(McpCatalogModel.pluralize(3, 'palette', 'palettes')).toBe('3\u00A0palettes');

    expect(ApiOffersModel.routeProblem('/mcp')).toMatch(/reserved/i);
    expect(ApiOffersModel.routeProblem('/mcp/custom')).toMatch(/reserved/i);
    expect(ApiOffersModel.routeProblem('/mcp-custom')).toBeNull();
  });
});
