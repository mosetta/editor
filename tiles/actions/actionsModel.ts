// Pure zero-dependency domain model for grouping and filtering project server actions.
import { parseBlueprintRef } from '@mosetta/runtime/naming';
import { ACTION_CAPABILITIES, serverActionRoute } from '@mosetta/server-action/core';
import type { IDescribedAction, IDescribedPermission, IServerActionCacheConfig } from '@mosetta/server-action/core';
import type { IOfferingModule } from '../content/apiClient';
import type { IPaletteCapabilitySnapshot } from '../content/paletteConsentClient';
import type { ITakenPalette } from '../content/paletteServerClient';
import { DISTRIBUTIONS_SEGMENT } from '../workbench/workbenchAddress';
import { buildHostGrantChips, evaluateCapabilityChip } from './actionGrantsModel';
import type { IActionGrantChip, TGrantChipStatus } from './actionGrantsModel';

export type { IActionGrantChip, TGrantChipStatus };

export interface IActionMcpMeta {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
}

export interface IExploredAction {
  readonly id: string;
  readonly moduleId: string;
  readonly palette: string;
  readonly version: string;
  readonly tile: string;
  readonly name: string;
  readonly description: string;
  readonly url: string;
  readonly route: string | null;
  readonly mcp: IActionMcpMeta | null;
  readonly provides: readonly string[];
  readonly stream: boolean;
  readonly permission: IDescribedPermission | null;
  readonly cache: IServerActionCacheConfig | null;
  readonly input: Readonly<Record<string, unknown>>;
  readonly capabilities: readonly IActionGrantChip[];
  readonly allCapabilities: readonly IActionGrantChip[];
  readonly hostGrants: readonly IActionGrantChip[];
  readonly needsApproval: boolean;
}

export interface ITileActionsGroup {
  readonly id: string;
  readonly moduleId: string;
  readonly palette: string;
  readonly tile: string;
  readonly hasUiComponent: boolean;
  readonly actions: readonly IExploredAction[];
}

export type TPaletteServerMode = 'local' | 'external' | 'remote';

export interface IPaletteActionsGroup {
  readonly id: string;
  readonly palette: string;
  readonly version: string;
  readonly title: string;
  readonly source: string;
  readonly serverMode: TPaletteServerMode;
  readonly external: boolean;
  readonly pendingCount: number;
  readonly tileCount: number;
  readonly actionCount: number;
  readonly hostGrants: readonly IActionGrantChip[];
  readonly tiles: readonly ITileActionsGroup[];
}

export interface IActionsFilter {
  readonly query: string;
  readonly mcpOnly: boolean;
  readonly extensionPointOnly: boolean;
  readonly sseOnly: boolean;
  readonly needsApprovalOnly: boolean;
}

export interface IFilteredActionsTree {
  readonly palettes: readonly IPaletteActionsGroup[];
  readonly totalActions: number;
  readonly matchedActions: number;
  readonly totalPending: number;
}

export interface IBuildActionsTreeInput {
  readonly modules: readonly IOfferingModule[];
  readonly capabilities?: ReadonlyMap<string, IPaletteCapabilitySnapshot>;
  readonly services?: ReadonlyMap<string, ITakenPalette>;
  readonly titles?: ReadonlyMap<string, string>;
  readonly uiTiles?: ReadonlySet<string>;
}

export const EMPTY_ACTIONS_FILTER: IActionsFilter = {
  query: '',
  mcpOnly: false,
  extensionPointOnly: false,
  sseOnly: false,
  needsApprovalOnly: false,
};

function parseModuleParts(moduleId: string): { readonly palette: string; readonly version: string; readonly tile: string } {
  const parsed = parseBlueprintRef(moduleId);
  if (parsed) return { palette: parsed.pkg, version: parsed.version, tile: parsed.tile };
  return { palette: moduleId, version: '', tile: moduleId };
}

function mcpMetaOf(action: IDescribedAction): IActionMcpMeta | null {
  if (action.mcp) {
    return {
      name: action.mcp.name,
      description: action.mcp.description,
      readOnly: Boolean(action.mcp.readOnly),
    };
  }
  if (action.tool) {
    return {
      name: action.tool,
      description: action.description,
      readOnly: Boolean(action.readOnly),
    };
  }
  return null;
}

function serverModeOf(snapshot: IPaletteCapabilitySnapshot | undefined, service: ITakenPalette | undefined): TPaletteServerMode {
  if (service) return 'remote';
  if (snapshot?.external || snapshot?.source.startsWith('ext/')) return 'external';
  return 'local';
}

function buildExploredAction(input: {
  readonly mod: IOfferingModule;
  readonly action: IDescribedAction;
  readonly parts: { readonly palette: string; readonly version: string; readonly tile: string };
  readonly fallbackVersion: string;
  readonly snapshot: IPaletteCapabilitySnapshot | undefined;
  readonly hostGrants: readonly IActionGrantChip[];
}): IExploredAction {
  const { mod, action, parts, fallbackVersion, snapshot, hostGrants } = input;
  const extraCapabilities = [
    ...(action.capabilities ?? []),
    ...(action.optionalCapabilities ?? []),
  ].filter((cap) => !ACTION_CAPABILITIES.includes(cap));
  const capabilityNames = [...ACTION_CAPABILITIES, ...new Set(extraCapabilities)];
  const allCapabilities = capabilityNames.map((cap) => evaluateCapabilityChip(cap, action, { palette: parts.palette, snapshot }));
  const requestedCapabilities = allCapabilities.filter((chip) => chip.requested);
  const needsApproval = requestedCapabilities.some((chip) => chip.status === 'pending')
    || Boolean(snapshot?.external && snapshot.external.enabled && !snapshot.external.allowServerActions);
  return {
    id: `${mod.module}/${action.name}`,
    moduleId: mod.module,
    palette: parts.palette,
    version: parts.version || fallbackVersion,
    tile: parts.tile,
    name: action.name,
    description: action.description ?? '',
    url: serverActionRoute(mod.module, action.name),
    route: action.address?.route ?? null,
    mcp: mcpMetaOf(action),
    provides: action.provides ? [...action.provides] : [],
    stream: Boolean(action.stream),
    permission: action.permission ?? null,
    cache: action.cache ?? null,
    input: action.input ?? {},
    capabilities: requestedCapabilities,
    allCapabilities,
    hostGrants,
    needsApproval,
  };
}

/** Builds a two-level Palette -> Tile -> Action explorer tree from `/api/server-action/` and host capability snapshots. */
export function buildActionsTree(input: IBuildActionsTreeInput): readonly IPaletteActionsGroup[] {
  const { modules, capabilities, services, titles, uiTiles } = input;
  const byPalette = new Map<string, { version: string; tiles: Map<string, { moduleId: string; actions: IExploredAction[] }> }>();

  for (const mod of modules) {
    if (!mod.actions.length) continue;
    const parts = parseModuleParts(mod.module);
    const snapshot = capabilities?.get(parts.palette);
    const service = services?.get(parts.palette);
    const external = Boolean(snapshot?.external || snapshot?.source.startsWith('ext/'));
    const hostGrants = buildHostGrantChips(snapshot?.hostGrants, external, service);
    let paletteBucket = byPalette.get(parts.palette);
    if (!paletteBucket) {
      paletteBucket = { version: snapshot?.version ?? parts.version, tiles: new Map() };
      byPalette.set(parts.palette, paletteBucket);
    }
    let tileBucket = paletteBucket.tiles.get(parts.tile);
    if (!tileBucket) {
      tileBucket = { moduleId: mod.module, actions: [] };
      paletteBucket.tiles.set(parts.tile, tileBucket);
    }
    for (const action of mod.actions) {
      tileBucket.actions.push(buildExploredAction({
        mod, action, parts, fallbackVersion: paletteBucket.version, snapshot, hostGrants,
      }));
    }
  }

  return [...byPalette.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([palette, bucket]): IPaletteActionsGroup => {
      const snapshot = capabilities?.get(palette);
      const service = services?.get(palette);
      const external = Boolean(snapshot?.external || snapshot?.source.startsWith('ext/'));
      const snapshotTiles = snapshot?.tiles ? new Set(snapshot.tiles.map((entry) => entry.tile)) : null;
      const tiles = [...bucket.tiles.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([tile, tileBucket]): ITileActionsGroup => ({
          id: `${palette}@${bucket.version}/${tile}`,
          moduleId: tileBucket.moduleId,
          palette,
          tile,
          hasUiComponent: uiTiles ? uiTiles.has(`${palette}/${tile}`) : (snapshotTiles ? snapshotTiles.has(tile) : true),
          actions: [...tileBucket.actions].sort((a, b) => a.name.localeCompare(b.name)),
        }));
      const actionCount = tiles.reduce((sum, item) => sum + item.actions.length, 0);
      const pendingCount = tiles.reduce((sum, item) => sum + item.actions.filter((action) => action.needsApproval).length, 0);
      return {
        id: `${palette}@${bucket.version}`,
        palette,
        version: bucket.version,
        title: titles?.get(palette) ?? palette,
        source: snapshot?.source ?? (service ? service.publisher : 'host'),
        serverMode: serverModeOf(snapshot, service),
        external,
        pendingCount,
        tileCount: tiles.length,
        actionCount,
        hostGrants: buildHostGrantChips(snapshot?.hostGrants, external, service),
        tiles,
      };
    });
}

function matchesActionFilter(action: IExploredAction, paletteTitle: string, filter: IActionsFilter, needle: string): boolean {
  if (filter.mcpOnly && !action.mcp) return false;
  if (filter.extensionPointOnly && action.provides.length === 0) return false;
  if (filter.sseOnly && !action.stream) return false;
  if (filter.needsApprovalOnly && !action.needsApproval) return false;
  if (!needle) return true;
  const haystacks = [
    action.name, action.description, action.tile, action.palette, paletteTitle,
    action.route ?? '', action.mcp?.name ?? '', ...action.provides,
  ];
  return haystacks.some((value) => value.toLowerCase().includes(needle));
}

/** Filters the Palette -> Tile -> Action tree by search query and integration/approval toggles. */
export function filterActionsTree(palettes: readonly IPaletteActionsGroup[], filter: IActionsFilter): IFilteredActionsTree {
  const needle = filter.query.trim().toLowerCase();
  let totalActions = 0;
  let matchedActions = 0;
  let totalPending = 0;
  const filteredPalettes: IPaletteActionsGroup[] = [];

  for (const palette of palettes) {
    totalActions += palette.actionCount;
    totalPending += palette.pendingCount;
    const filteredTiles: ITileActionsGroup[] = [];
    for (const tile of palette.tiles) {
      const kept = tile.actions.filter((action) => matchesActionFilter(action, palette.title, filter, needle));
      if (!kept.length) continue;
      filteredTiles.push({ ...tile, actions: kept });
      matchedActions += kept.length;
    }
    if (!filteredTiles.length) continue;
    filteredPalettes.push({
      ...palette,
      tileCount: filteredTiles.length,
      actionCount: filteredTiles.reduce((sum, tile) => sum + tile.actions.length, 0),
      pendingCount: filteredTiles.reduce((sum, tile) => sum + tile.actions.filter((action) => action.needsApproval).length, 0),
      tiles: filteredTiles,
    });
  }

  return { palettes: filteredPalettes, totalActions, matchedActions, totalPending };
}

/** Builds the Workbench URL to a palette's capabilities tab. */
export function paletteManageHref(base: string, palette: string): string {
  const root = base === '/' ? '' : base;
  const encodedPath = palette.split('/').map((segment) => encodeURIComponent(segment).replace(/^%40/, '@')).join('/');
  return `${root}/${DISTRIBUTIONS_SEGMENT}/${encodedPath}?tab=capabilities`;
}
