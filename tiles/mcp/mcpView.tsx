/**
 * @ui-surface workbench.mcp — Built-in site MCP tool toggles and Connect modal
 * @ui-case workbench.mcp.endpoint-and-copy — Connect button opens modal with https://<site>/mcp URL, CopyButton, and client harness tabs
 * @ui-case workbench.mcp.palette-and-action-toggles — Lists tools grouped by palette (collapsed by default) with Switch toggles, readOnly badge, capability status, search, and read-only view for non-owners
 */
import { Fragment, startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import {
  Badge,
  EmptyState,
  ErrorNotice,
  extractTraceId,
  SearchInput,
} from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/data-table.css';
import '@mosetta/ui/empty-state.css';
import '@mosetta/ui/error-notice.css';
import '@mosetta/ui/search-input.css';
import '@mosetta/ui/switch.css';
import { ApiOffersModel } from '../content/apiClient';
import { ClearXIcon, RefreshIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { McpSettingsClient } from './mcpClient';
import type {
  IMcpCatalogSnapshot,
  IMcpOverrideMutation,
  IMcpPaletteCatalogEntry,
  IMcpSettingsClient,
} from './mcpClient';
import { McpConnectModal } from './mcpConnectModal';
import { EMPTY_MCP_FILTER, McpCatalogModel } from './mcpModel';
import type { IMcpFilter } from './mcpModel';
import { McpPaletteGroupRow, McpToolRow } from './mcpTableRows';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import '../workbenchHome/workbenchAccess.css';
import './mcpView.css';

const defaultMcpClient = new McpSettingsClient();

export interface IMcpViewProps {
  readonly client?: IMcpSettingsClient;
}

interface IMcpViewError {
  readonly message: string;
  readonly traceId?: string;
}

function PlugIcon(): ReactElement {
  return (
    <svg width={15}
         height={15}
         viewBox="0 0 16 16"
         fill="none"
         stroke="currentColor"
         strokeWidth={1.5}
         strokeLinecap="round"
         strokeLinejoin="round"
         aria-hidden="true">
      <path d="M5.5 2.5v3M10.5 2.5v3M3.5 5.5h9v2.2a4.5 4.5 0 0 1-9 0V5.5zM8 12.2v1.8" />
    </svg>
  );
}

function FilterChip({
  active,
  label,
  count,
  testId,
  onClick,
}: {
  readonly active: boolean;
  readonly label: string;
  readonly count?: number;
  readonly testId: string;
  readonly onClick: () => void;
}): ReactElement {
  return (
    <button type="button"
            className={`mcp-filter-btn${active ? ' mcp-filter-btn--active' : ''}`}
            aria-pressed={active}
            data-test-id={testId}
            onClick={onClick}>
      <span>{label}</span>
      {count && count > 0 ? <span className="mcp-filter-btn__count">{count}</span> : null}
    </button>
  );
}

function useMcpCatalog(client: IMcpSettingsClient): {
  readonly snapshot: IMcpCatalogSnapshot | null;
  readonly setSnapshot: (updater: (prev: IMcpCatalogSnapshot | null) => IMcpCatalogSnapshot | null) => void;
  readonly loading: boolean;
  readonly loadError: IMcpViewError | null;
  readonly reload: () => void;
} {
  const [snapshot, setSnapshot] = useState<IMcpCatalogSnapshot | null>(null);
  const [loadError, setLoadError] = useState<IMcpViewError | null>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setLoadError(null);
    void client.readCatalog(controller.signal)
      .then((loaded) => {
        if (!alive) return;
        startTransition(() => setSnapshot(loaded));
      })
      .catch((caught: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setLoadError({
          message: Errors.toError(caught).message,
          traceId: extractTraceId(caught),
        });
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [client, round]);

  return { snapshot, setSnapshot, loading: snapshot === null && loadError === null, loadError, reload };
}

function toggleKey(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Workbench `/workbench/mcp` surface: compact header with Connect modal and unified 4-column tool table. */
export function McpView({ client = defaultMcpClient }: IMcpViewProps = {}): ReactElement {
  const base = ApiOffersModel.workbenchBase();
  const scopeClass = tileScopeClass(useComponent().reference);
  const { snapshot, setSnapshot, loading, loadError, reload } = useMcpCatalog(client);
  const [filter, setFilter] = useState<IMcpFilter>(EMPTY_MCP_FILTER);
  const [expandedPalettes, setExpandedPalettes] = useState<ReadonlySet<string>>(() => new Set());
  const [filterCollapsed, setFilterCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [connectOpen, setConnectOpen] = useState(false);
  const [pendingLocks, setPendingLocks] = useState<ReadonlySet<string>>(() => new Set());
  const [mutationError, setMutationError] = useState<IMcpViewError | null>(null);

  const filtered = useMemo(
    () => McpCatalogModel.filter(snapshot?.palettes ?? [], filter),
    [snapshot?.palettes, filter],
  );
  const hasFilter = McpCatalogModel.hasActiveFilter(filter);
  const fallbackOrigin = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'https://site.mosetta.app/mcp';
  const endpointUrl = snapshot?.endpointUrl || fallbackOrigin;

  useEffect(() => {
    if (!hasFilter) setFilterCollapsed((prev) => (prev.size ? new Set() : prev));
  }, [hasFilter]);

  const togglePaletteExpanded = useCallback((palette: IMcpPaletteCatalogEntry): void => {
    const key = McpCatalogModel.paletteKey(palette);
    if (hasFilter) setFilterCollapsed((prev) => toggleKey(prev, key));
    else setExpandedPalettes((prev) => toggleKey(prev, key));
  }, [hasFilter]);

  const applyToggle = useCallback(async (input: IMcpOverrideMutation): Promise<void> => {
    const lockKey = McpCatalogModel.overrideLockKey(input);
    setMutationError(null);
    setPendingLocks((prev) => new Set(prev).add(lockKey));
    try {
      await client.setOverride(input);
      setSnapshot((prev) => (prev ? McpCatalogModel.applyOverride(prev, input) : prev));
    } catch (caught) {
      setMutationError({
        message: Errors.toError(caught).message,
        traceId: extractTraceId(caught),
      });
    } finally {
      setPendingLocks((prev) => {
        const next = new Set(prev);
        next.delete(lockKey);
        return next;
      });
    }
  }, [client, setSnapshot]);

  const isPaletteBusy = (palette: IMcpPaletteCatalogEntry): boolean => (
    pendingLocks.has(McpCatalogModel.overrideLockKey({ source: palette.source, palette: palette.palette, actionKey: '' }))
  );

  const isToolBusy = (palette: IMcpPaletteCatalogEntry, actionKey: string): boolean => (
    isPaletteBusy(palette)
    || pendingLocks.has(McpCatalogModel.overrideLockKey({ source: palette.source, palette: palette.palette, actionKey }))
  );

  return (
    <section className="wb-page wb-access mcp-page"
             data-test-id="workbench-mcp">
      <header className="wb-page__header">
        <div>
          <div className="wb-heading-row">
            <h1 className="wb-page__heading">MCP</h1>
          </div>
          <p className="wb-page__intro">
            Built-in Model Context Protocol server for this site. Choose which connected palettes and server actions are exposed to AI assistants.
          </p>
        </div>
        <div className="mcp-header-actions">
          {!loading && !loadError && snapshot ? (
            <>
              <span className="wb-pill"
                    data-test-id="mcp-summary-count">
                {`${filtered.summary.activeTools}/${filtered.summary.totalTools}\u00A0active\u00A0· ${McpCatalogModel.pluralize(filtered.summary.totalPalettes, 'palette', 'palettes')}`}
              </span>
              {!snapshot.canManage ? (
                <Badge tone="neutral"
                       size="sm"
                       testId="mcp-readonly-notice">
                  Read-only
                </Badge>
              ) : null}
            </>
          ) : null}
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="mcp-connect-open"
                  onClick={() => setConnectOpen(true)}>
            <PlugIcon />
            <span>Connect</span>
          </button>
          <button type="button"
                  className="wb-button"
                  data-test-id="mcp-refresh"
                  onClick={reload}>
            <RefreshIcon />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {loadError ? (
        <ErrorNotice message={`Could not load MCP settings: ${loadError.message}`}
                     traceId={loadError.traceId}
                     testId="mcp-load-error"
                     action={(
                       <button type="button"
                               className="wb-button"
                               data-test-id="mcp-retry"
                               onClick={reload}>
                         <RefreshIcon />
                         <span>Retry</span>
                       </button>
                     )} />
      ) : null}

      {loading ? <WorkbenchSkeleton variant="table" label="Loading MCP tools" /> : null}

      {!loading && !loadError && snapshot ? (
        <>
          {mutationError ? (
            <ErrorNotice message={mutationError.message}
                         traceId={mutationError.traceId}
                         className="mcp-mutation-error"
                         testId="mcp-mutation-error" />
          ) : null}

          <div className="mcp-toolbar"
               data-test-id="mcp-toolbar">
            <SearchInput className="mcp-search"
                         value={filter.query}
                         placeholder="Filter by tool name, description, palette, or action…"
                         aria-label="Filter MCP tools"
                         testId="mcp-search"
                         onChange={(query) => setFilter((prev) => ({ ...prev, query }))} />
            <div className="mcp-filters"
                 role="group"
                 aria-label="Filter MCP tools">
              <FilterChip active={filter.readOnlyOnly}
                          label="Read-only"
                          testId="mcp-filter-readonly"
                          onClick={() => setFilter((prev) => ({ ...prev, readOnlyOnly: !prev.readOnlyOnly }))} />
              <FilterChip active={filter.disabledOnly}
                          label="Disabled"
                          testId="mcp-filter-disabled"
                          onClick={() => setFilter((prev) => ({ ...prev, disabledOnly: !prev.disabledOnly }))} />
              <FilterChip active={filter.needsAttentionOnly}
                          label="Needs approval"
                          count={filtered.summary.attentionTools}
                          testId="mcp-filter-attention"
                          onClick={() => setFilter((prev) => ({ ...prev, needsAttentionOnly: !prev.needsAttentionOnly }))} />
              <button type="button"
                      className={`mcp-filter-btn mcp-filter-btn--clear${hasFilter ? '' : ' mcp-filter-btn--clear-hidden'}`}
                      data-test-id="mcp-filter-clear"
                      aria-hidden={!hasFilter || undefined}
                      tabIndex={hasFilter ? 0 : -1}
                      disabled={!hasFilter}
                      onClick={() => setFilter(EMPTY_MCP_FILTER)}>
                <ClearXIcon />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {filtered.totalTools === 0 ? (
            <EmptyState title="No MCP tools available"
                        description="Connect a tile palette that exports MCP server actions to expose tools at this site's /mcp endpoint."
                        testId="mcp-empty" />
          ) : filtered.matchedTools === 0 ? (
            <EmptyState title="No matching MCP tools"
                        description="Adjust or clear your search query and filter toggles to see all available tools."
                        action={(
                          <button type="button"
                                  className="wb-button"
                                  data-test-id="mcp-empty-clear"
                                  onClick={() => setFilter(EMPTY_MCP_FILTER)}>
                            <ClearXIcon />
                            <span>Clear filters</span>
                          </button>
                        )}
                        testId="mcp-empty-filtered" />
          ) : (
            <div className="wb-table-wrap mcp-table-wrap">
              <table className="wb-data-table mcp-table"
                     aria-label="Site MCP tools"
                     data-test-id="mcp-table">
                <thead>
                  <tr>
                    <th className="mcp-col-tool">Tool</th>
                    <th className="mcp-col-source">Server action</th>
                    <th className="mcp-col-capabilities">Capabilities</th>
                    <th className="mcp-col-toggle">Enabled</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.palettes.map((palette) => {
                    const key = McpCatalogModel.paletteKey(palette);
                    const expanded = hasFilter ? !filterCollapsed.has(key) : expandedPalettes.has(key);
                    return (
                      <Fragment key={key}>
                        <McpPaletteGroupRow palette={palette}
                                            expanded={expanded}
                                            base={base}
                                            canManage={snapshot.canManage}
                                            busy={isPaletteBusy(palette)}
                                            onToggleExpand={() => togglePaletteExpanded(palette)}
                                            onToggleEnabled={(enabled) => void applyToggle({
                                              palette: palette.palette,
                                              source: palette.source,
                                              actionKey: '',
                                              enabled,
                                            })} />
                        {expanded ? palette.tools.map((tool) => (
                          <McpToolRow key={`${key}:${tool.actionKey}`}
                                      palette={palette}
                                      tool={tool}
                                      canManage={snapshot.canManage}
                                      busy={isToolBusy(palette, tool.actionKey)}
                                      onToggleEnabled={(enabled) => void applyToggle({
                                        palette: palette.palette,
                                        source: palette.source,
                                        actionKey: tool.actionKey,
                                        enabled,
                                      })} />
                        )) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

      <McpConnectModal open={connectOpen}
                       endpointUrl={endpointUrl}
                       scopeClassName={scopeClass}
                       onClose={() => setConnectOpen(false)} />
    </section>
  );
}
