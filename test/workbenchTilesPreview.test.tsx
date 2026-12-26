// @vitest-environment jsdom
// Preview contract for all split Workbench section tiles: renders static preview with zero network calls.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { ProvideDi } from '@mosetta/react/internal';
import { PALETTE_PREVIEW, PREVIEW_TYPE_TOKEN } from '@mosetta/runtime/client';
import palettesTile from '../tiles/palettes/palettes.component';
import apiTile from '../tiles/api/api.component';
import actionsTile from '../tiles/actions/actions.component';
import databaseTile from '../tiles/database/database.component';
import mcpTile from '../tiles/mcp/mcp.component';
import domainsTile from '../tiles/domains/domains.component';
import secretsTile from '../tiles/secrets/secrets.component';
import scopesTile from '../tiles/scopes/scopes.component';
import peopleTile from '../tiles/people/people.component';
import rolesTile from '../tiles/roles/roles.component';
import memoryTile from '../tiles/memory/memory.component';
import assistantTile from '../tiles/workbenchAssistant/workbenchAssistant.component';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const SECTION_TILES = [
  ['palettes', palettesTile, 'Tile palettes'],
  ['api', apiTile, 'API'],
  ['actions', actionsTile, 'Server actions'],
  ['database', databaseTile, 'Database'],
  ['mcp', mcpTile, 'MCP'],
  ['domains', domainsTile, 'Domains'],
  ['secrets', secretsTile, 'Secrets'],
  ['scopes', scopesTile, 'Scopes'],
  ['people', peopleTile, 'People'],
  ['roles', rolesTile, 'Roles'],
  ['memory', memoryTile, 'Memory'],
  ['workbenchAssistant', assistantTile, 'Assistant'],
] as const;

describe('Workbench split tiles preview contract', () => {
  const prevFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = prevFetch;
    document.body.innerHTML = '';
  });

  it.each(SECTION_TILES)('%s renders preview cleanly with zero fetch calls', async (_name, tile, heading) => {
    let fetches = 0;
    globalThis.fetch = (async () => {
      fetches += 1;
      throw new Error('Unexpected fetch in preview mode');
    }) as typeof fetch;

    const di = new DiContainer();
    di.registerValueOfToken(PREVIEW_TYPE_TOKEN, PALETTE_PREVIEW);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const Component = tile.Component;

    await act(async () => {
      root.render(
        createElement(ProvideDi, { di }, createElement(Component)),
      );
    });

    expect(fetches).toBe(0);
    expect(container.querySelector('[data-workbench-preview-stub]')).not.toBeNull();
    expect(container.textContent).toContain(heading);

    await act(async () => {
      root.unmount();
    });
  });
});
