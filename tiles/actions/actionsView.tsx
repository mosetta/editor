/**
 * @ui-surface workbench.actions — Server actions explorer grouped by palette and tile with capability status chips and inline schema details
 * @ui-case workbench.actions.grouping-and-collapse — Groups all project server actions (including server-only tiles) under collapsible Palette and Tile pseudo-rows
 * @ui-case workbench.actions.filters-and-chips — Filters by search, MCP, Extension Point, SSE, and Approval required, displaying green/yellow/gray capability and host grant chips
 * @ui-case workbench.actions.inline-schema-details — Expanding a row reveals computed URL with Copy, JSON Schema fields table, deterministic JSON payload example with Copy, full grants summary, and Manage palette capabilities link
 */
import { Fragment, startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { EmptyState, SearchInput } from '@mosetta/ui';
import '@mosetta/ui/empty-state.css';
import '@mosetta/ui/search-input.css';
import { ApiContentClient, ApiOffersModel } from '../content/apiClient';
import type { IOfferingModule } from '../content/apiClient';
import { paletteCapabilityPath, paletteRequest } from '../content/paletteConsentClient';
import type { IPaletteCapabilitySnapshot } from '../content/paletteConsentClient';
import { paletteServerClient } from '../content/paletteServerClient';
import type { IServedListed, ITakenPalette } from '../content/paletteServerClient';
import { ClearXIcon, RefreshIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { useHostDescription } from '../workbench/projectInfo';
import { ActionDetailsPanel } from './actionDetailsPanel';
import { buildActionsTree, EMPTY_ACTIONS_FILTER, filterActionsTree } from './actionsModel';
import type { IActionsFilter } from './actionsModel';
import {
  ActionRow,
  ApprovalFilterIcon,
  ExtFilterIcon,
  FilterChip,
  McpFilterIcon,
  PaletteGroupRow,
  pluralizeCount,
  SseFilterIcon,
  TileGroupRow,
} from './actionsTableRows';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import '../workbenchHome/workbenchAccess.css';
import './actionsView.css';

const defaultApiClient = new ApiContentClient();

export interface IActionsExplorerData {
  readonly modules: readonly IOfferingModule[] | null;
  readonly capabilities: ReadonlyMap<string, IPaletteCapabilitySnapshot>;
  readonly services: ReadonlyMap<string, ITakenPalette>;
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
}

export interface IServerActionsViewProps {
  readonly injected?: {
    readonly listOffers?: () => Promise<readonly IOfferingModule[]>;
    readonly readCapabilities?: (palette: string, version: string) => Promise<IPaletteCapabilitySnapshot | null>;
    readonly readServices?: () => Promise<readonly ITakenPalette[]>;
  };
}

function useActionsExplorerData(
  known: boolean,
  palettesPath: string | null,
  servicesPath: string | null,
  injected?: IServerActionsViewProps['injected'],
): IActionsExplorerData {
  const [modules, setModules] = useState<readonly IOfferingModule[] | null>(null);
  const [capabilities, setCapabilities] = useState<ReadonlyMap<string, IPaletteCapabilitySnapshot>>(() => new Map());
  const [services, setServices] = useState<ReadonlyMap<string, ITakenPalette>>(() => new Map());
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  const reload = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    if (!known && !injected) return undefined;
    const controller = new AbortController();
    let alive = true;
    setError(null);
    const loadOffers = injected?.listOffers ?? (() => defaultApiClient.listOffers());
    const loadServices = injected?.readServices
      ?? (servicesPath
        ? () => paletteServerClient.ask<IServedListed>(servicesPath).then((res) => res.services).catch(() => [])
        : () => Promise.resolve([]));

    void Promise.all([loadOffers(), loadServices()])
      .then(async ([loadedModules, loadedServices]) => {
        if (!alive) return;
        const uniquePalettes = new Map<string, string>();
        for (const mod of loadedModules) {
          if (!mod.actions.length) continue;
          const parts = ApiOffersModel.moduleParts(mod.module);
          if (parts.palette !== '?' && parts.version && !uniquePalettes.has(parts.palette)) {
            uniquePalettes.set(parts.palette, parts.version);
          }
        }
        const nextCaps = new Map<string, IPaletteCapabilitySnapshot>();
        if (uniquePalettes.size && (palettesPath || injected?.readCapabilities)) {
          const readCap = injected?.readCapabilities ?? (async (palette: string, version: string) => {
            if (!palettesPath) return null;
            const path = paletteCapabilityPath(palettesPath, { palette, version });
            const reply = await paletteRequest<IPaletteCapabilitySnapshot>(path, 'GET', { signal: controller.signal });
            return reply.ok ? reply.value : null;
          });
          const entries = await Promise.all([...uniquePalettes.entries()].map(async ([palette, version]) => (
            [palette, await readCap(palette, version)] as const
          )));
          if (!alive) return;
          for (const [palette, snap] of entries) {
            if (snap) nextCaps.set(palette, snap);
          }
        }
        startTransition(() => {
          setModules(loadedModules);
          setServices(new Map(loadedServices.map((item) => [item.brand, item])));
          setCapabilities(nextCaps);
        });
      })
      .catch((caught: unknown) => {
        if (alive) setError(Errors.toError(caught).message);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [known, palettesPath, servicesPath, round, injected]);

  return { modules, capabilities, services, loading: modules === null && error === null, error, reload };
}

function toggleSetKey(current: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Open tabular Workbench explorer for all project ServerActions grouped by Palette and Tile. */
export function ServerActionsView({ injected }: IServerActionsViewProps = {}): ReactElement {
  const { info, known } = useHostDescription();
  const palettesPath = info?.capabilities.palettes ?? null;
  const servicesPath = info?.capabilities.services ?? null;
  const base = ApiOffersModel.workbenchBase();
  const data = useActionsExplorerData(known, palettesPath, servicesPath, injected);
  const [filter, setFilter] = useState<IActionsFilter>(EMPTY_ACTIONS_FILTER);
  const [expandedPalettes, setExpandedPalettes] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedTiles, setExpandedTiles] = useState<ReadonlySet<string>>(() => new Set());
  const [filterCollapsedPalettes, setFilterCollapsedPalettes] = useState<ReadonlySet<string>>(() => new Set());
  const [filterCollapsedTiles, setFilterCollapsedTiles] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedActions, setExpandedActions] = useState<ReadonlySet<string>>(() => new Set());

  const tree = useMemo(
    () => buildActionsTree({ modules: data.modules ?? [], capabilities: data.capabilities, services: data.services }),
    [data.modules, data.capabilities, data.services],
  );
  const filtered = useMemo(() => filterActionsTree(tree, filter), [tree, filter]);
  const hasActiveFilter = Boolean(filter.query.trim() || filter.mcpOnly || filter.extensionPointOnly || filter.sseOnly || filter.needsApprovalOnly);

  useEffect(() => {
    if (!hasActiveFilter) {
      setFilterCollapsedPalettes((prev) => (prev.size ? new Set() : prev));
      setFilterCollapsedTiles((prev) => (prev.size ? new Set() : prev));
    }
  }, [hasActiveFilter]);

  const togglePalette = (paletteKey: string): void => {
    if (hasActiveFilter) setFilterCollapsedPalettes((prev) => toggleSetKey(prev, paletteKey));
    else setExpandedPalettes((prev) => toggleSetKey(prev, paletteKey));
  };

  const toggleTile = (tileId: string): void => {
    if (hasActiveFilter) setFilterCollapsedTiles((prev) => toggleSetKey(prev, tileId));
    else setExpandedTiles((prev) => toggleSetKey(prev, tileId));
  };

  return (
    <section className="wb-page wb-access sa-page"
             data-test-id="workbench-actions">
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Server actions</h1>
          <p className="wb-page__intro">
            Every server action connected to this project, grouped by palette and tile with declared capabilities, host grants, and input schemas.
          </p>
        </div>
        <div className="sa-header-actions">
          {!data.loading && !data.error ? (
            <span className="wb-pill"
                  data-test-id="sa-summary-count">
              {`${pluralizeCount(filtered.matchedActions, 'action', 'actions')}\u00A0· ${pluralizeCount(filtered.palettes.length, 'palette', 'palettes')}`}
            </span>
          ) : null}
          <button type="button" className="wb-button" data-test-id="sa-refresh" onClick={data.reload}>
            <RefreshIcon />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {data.error ? (
        <div className="wb-problem wb-actions" role="alert" data-test-id="sa-error">
          <span>{`Could not load server actions: ${data.error}`}</span>
          <button type="button" className="wb-button" onClick={data.reload}><RefreshIcon /><span>Retry</span></button>
        </div>
      ) : null}

      {data.loading ? <WorkbenchSkeleton variant="table" label="Loading server actions" /> : null}

      {!data.loading && !data.error ? (
        <>
          <div className="sa-toolbar" data-test-id="sa-toolbar">
            <SearchInput className="sa-search"
                         value={filter.query}
                         placeholder="Filter by action, tile, palette, MCP tool, or route…"
                         aria-label="Filter server actions"
                         testId="sa-search"
                         onChange={(query) => setFilter((prev) => ({ ...prev, query }))} />
            <div className="sa-filters" role="group" aria-label="Filter server actions by type">
              <FilterChip active={filter.mcpOnly} icon={<McpFilterIcon />} label="MCP" testId="sa-filter-mcp"
                          onClick={() => setFilter((prev) => ({ ...prev, mcpOnly: !prev.mcpOnly }))} />
              <FilterChip active={filter.extensionPointOnly} icon={<ExtFilterIcon />} label="Extension Point" testId="sa-filter-ext"
                          onClick={() => setFilter((prev) => ({ ...prev, extensionPointOnly: !prev.extensionPointOnly }))} />
              <FilterChip active={filter.sseOnly} icon={<SseFilterIcon />} label="SSE" testId="sa-filter-sse"
                          onClick={() => setFilter((prev) => ({ ...prev, sseOnly: !prev.sseOnly }))} />
              <FilterChip active={filter.needsApprovalOnly} icon={<ApprovalFilterIcon />} label="Approval required"
                          count={filtered.totalPending} testId="sa-filter-approval"
                          onClick={() => setFilter((prev) => ({ ...prev, needsApprovalOnly: !prev.needsApprovalOnly }))} />
              <button type="button"
                      className={`sa-filter-btn sa-filter-btn--clear${hasActiveFilter ? '' : ' sa-filter-btn--clear-hidden'}`}
                      data-test-id="sa-filter-clear"
                      aria-hidden={!hasActiveFilter || undefined}
                      tabIndex={hasActiveFilter ? 0 : -1}
                      disabled={!hasActiveFilter}
                      onClick={() => setFilter(EMPTY_ACTIONS_FILTER)}>
                <ClearXIcon />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {filtered.totalActions === 0 ? (
            <EmptyState title="No server actions connected"
                        description="Palettes that export server actions will appear here once enabled on this site."
                        testId="sa-empty" />
          ) : filtered.matchedActions === 0 ? (
            <EmptyState title="No matching server actions"
                        description="Adjust or clear your search and filter toggles to see all actions."
                        action={(
                          <button type="button"
                                  className="wb-button"
                                  data-test-id="sa-empty-clear"
                                  onClick={() => setFilter(EMPTY_ACTIONS_FILTER)}>
                            <ClearXIcon />
                            <span>Clear filters</span>
                          </button>
                        )}
                        testId="sa-empty-filtered" />
          ) : (
            <div className="wb-table-wrap sa-table-wrap">
              <table className="wb-data-table sa-table"
                     aria-label="Project server actions"
                     data-test-id="sa-table">
                <thead>
                  <tr>
                    <th className="sa-col-action">Action</th>
                    <th className="sa-col-integrations">Provides / Integrations</th>
                    <th className="sa-col-capabilities">Capabilities &amp; Grants</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.palettes.map((palette) => {
                    const paletteOpen = hasActiveFilter
                      ? !filterCollapsedPalettes.has(palette.palette)
                      : expandedPalettes.has(palette.palette);
                    return (
                      <Fragment key={palette.id}>
                        <PaletteGroupRow palette={palette}
                                         expanded={paletteOpen}
                                         base={base}
                                         onToggle={() => togglePalette(palette.palette)} />
                        {paletteOpen ? palette.tiles.map((tile) => {
                          const tileOpen = hasActiveFilter
                            ? !filterCollapsedTiles.has(tile.id)
                            : expandedTiles.has(tile.id);
                          return (
                            <Fragment key={tile.id}>
                              <TileGroupRow tile={tile}
                                            expanded={tileOpen}
                                            onToggle={() => toggleTile(tile.id)} />
                              {tileOpen ? tile.actions.map((action) => {
                                const actionOpen = expandedActions.has(action.id);
                                return (
                                  <Fragment key={action.id}>
                                    <ActionRow action={action}
                                               expanded={actionOpen}
                                               onToggle={() => setExpandedActions((prev) => toggleSetKey(prev, action.id))} />
                                    {actionOpen ? <ActionDetailsPanel action={action}
                                                                      base={base} /> : null}
                                  </Fragment>
                                );
                              }) : null}
                            </Fragment>
                          );
                        }) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
