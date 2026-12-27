import { describe, expect, it } from 'vitest';
import type { IOfferingModule } from '../tiles/content/apiClient';
import type { IPaletteCapabilitySnapshot } from '../tiles/content/paletteConsentClient';
import type { ITakenPalette } from '../tiles/content/paletteServerClient';
import {
  buildActionsTree,
  EMPTY_ACTIONS_FILTER,
  filterActionsTree,
  paletteManageHref,
} from '../tiles/actions/actionsModel';

const MODULES: readonly IOfferingModule[] = [
  {
    module: '@mosetta/editor@0.0.181/content/server',
    handlers: [],
    actions: [
      {
        name: 'listPages',
        description: 'Lists site pages in the selected scope',
        input: { type: 'object', properties: { scopeId: { type: 'string' } } },
        capabilities: ['content.read', 'admin.api'],
        mcp: { name: 'list_pages', description: 'List pages', readOnly: true },
      },
      {
        name: 'streamBuild',
        description: 'Streams build output over SSE',
        input: {},
        capabilities: ['admin.api'],
        stream: true,
      },
    ],
  },
  {
    module: '@mosetta/editor@0.0.181/mcp/server',
    handlers: [],
    actions: [
      {
        name: 'describeSite',
        description: 'Server-only tile action without a component facet',
        input: {},
        capabilities: ['content.read'],
        provides: ['mosetta.site-summary'],
        address: { route: '/api/site-summary' },
      },
    ],
  },
  {
    module: '@acme/analytics@1.2.0/metrics/server',
    handlers: [],
    actions: [
      {
        name: 'syncEvents',
        description: 'Pushes outbound metrics to Acme',
        input: { type: 'object', required: ['batch'], properties: { batch: { type: 'array', items: { type: 'string' } } } },
        capabilities: ['host.outbound'],
        optionalCapabilities: ['block.settings'],
      },
    ],
  },
];

const CAPABILITIES = new Map<string, IPaletteCapabilitySnapshot>([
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
    '@acme/analytics',
    {
      owner: true,
      palette: '@acme/analytics',
      source: 'ext/acme',
      version: '1.2.0',
      revision: 0,
      reviewedVersion: null,
      tiles: [],
      actions: [],
      capabilities: [
        { name: 'host.outbound', required: true, granted: false, needsConsent: true },
        { name: 'block.settings', required: false, granted: false, needsConsent: false },
      ],
      hostGrants: { database: false, secrets: false, telemetry: true, contentWrite: false },
      external: { id: 'acme', allowServerActions: false, enabled: true },
    },
  ],
]);

const SERVICES = new Map<string, ITakenPalette>([
  [
    '@mosetta/editor',
    {
      brand: '@mosetta/editor',
      publisher: 'https://editor.mosetta.link',
      installation: 'inst-1',
      version: '0.0.181',
      grant: ['@media', '@previews'],
      at: '2026-12-25T00:00:00Z',
      by: 'owner',
    },
  ],
]);

describe('server actions explorer domain model', () => {
  it('groups actions by Palette -> Tile -> Action including server-only tiles and truthful hostGrants', () => {
    const tree = buildActionsTree({ modules: MODULES, capabilities: CAPABILITIES, services: SERVICES });
    expect(tree.map((p) => p.palette)).toEqual(['@acme/analytics', '@mosetta/editor']);

    const editor = tree.find((p) => p.palette === '@mosetta/editor')!;
    expect(editor.tileCount).toBe(2);
    expect(editor.actionCount).toBe(3);
    expect(editor.pendingCount).toBe(0);
    expect(editor.tiles.map((t) => [t.tile, t.hasUiComponent])).toEqual([
      ['content', true],
      ['mcp', false],
    ]);

    const listPages = editor.tiles[0].actions.find((a) => a.name === 'listPages')!;
    expect(listPages.url).toBe('/api/server-action/@mosetta/editor@0.0.181/content/server/listPages');
    expect(listPages.mcp).toEqual({ name: 'list_pages', description: 'List pages', readOnly: true });
    expect(listPages.capabilities.map((c) => [c.name, c.status])).toEqual([
      ['content.read', 'granted'],
      ['admin.api', 'granted'],
    ]);
    expect(listPages.hostGrants.find((g) => g.name === 'database')?.status).toBe('granted');
    expect(listPages.hostGrants.find((g) => g.name === 'secrets')?.status).toBe('granted');
    expect(listPages.hostGrants.some((g) => g.kind === 'publisher' && g.name === '@media')).toBe(true);

    const acme = tree.find((p) => p.palette === '@acme/analytics')!;
    expect(acme.external).toBe(true);
    expect(acme.pendingCount).toBe(1);
    const sync = acme.tiles[0].actions[0];
    expect(sync.needsApproval).toBe(true);
    expect(sync.capabilities.find((c) => c.name === 'host.outbound')?.status).toBe('pending');
    expect(sync.capabilities.find((c) => c.name === 'block.settings')?.status).toBe('unavailable');
    expect(sync.hostGrants.find((g) => g.name === 'database')?.status).toBe('unavailable');
    expect(sync.hostGrants.find((g) => g.name === 'secrets')?.status).toBe('unavailable');
    expect(sync.hostGrants.find((g) => g.name === 'content.write')?.status).toBe('unavailable');
    expect(sync.hostGrants.find((g) => g.name === 'telemetry')?.status).toBe('granted');
  });

  it('filters by query, MCP, Extension Point, SSE, and Approval required accurately', () => {
    const tree = buildActionsTree({ modules: MODULES, capabilities: CAPABILITIES });

    const mcp = filterActionsTree(tree, { ...EMPTY_ACTIONS_FILTER, mcpOnly: true });
    expect(mcp.matchedActions).toBe(1);
    expect(mcp.palettes[0].tiles[0].actions[0].name).toBe('listPages');

    const ext = filterActionsTree(tree, { ...EMPTY_ACTIONS_FILTER, extensionPointOnly: true });
    expect(ext.matchedActions).toBe(1);
    expect(ext.palettes[0].tiles[0].actions[0].name).toBe('describeSite');

    const sse = filterActionsTree(tree, { ...EMPTY_ACTIONS_FILTER, sseOnly: true });
    expect(sse.matchedActions).toBe(1);
    expect(sse.palettes[0].tiles[0].actions[0].name).toBe('streamBuild');

    const pending = filterActionsTree(tree, { ...EMPTY_ACTIONS_FILTER, needsApprovalOnly: true });
    expect(pending.matchedActions).toBe(1);
    expect(pending.palettes[0].palette).toBe('@acme/analytics');
    expect(pending.totalPending).toBe(1);

    const byQuery = filterActionsTree(tree, { ...EMPTY_ACTIONS_FILTER, query: 'site-summary' });
    expect(byQuery.matchedActions).toBe(1);
    expect(byQuery.palettes[0].tiles[0].tile).toBe('mcp');
  });

  it('builds the manage palette capabilities link cleanly', () => {
    expect(paletteManageHref('/workbench', '@acme/analytics')).toBe('/workbench/palettes/@acme/analytics?tab=capabilities');
    expect(paletteManageHref('/', '@mosetta/editor')).toBe('/palettes/@mosetta/editor?tab=capabilities');
  });
});
