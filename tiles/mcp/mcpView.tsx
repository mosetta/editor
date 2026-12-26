/**
 * @ui-surface workbench.mcp — Built-in site MCP endpoint overview and palette/action tool toggles
 * @ui-case workbench.mcp.endpoint-and-copy — Shows static https://<site>/mcp URL with CopyButton and OAuth/API-key connection guide
 * @ui-case workbench.mcp.palette-and-action-toggles — Lists tools grouped by palette with Switch toggles, readOnly badge, capability status, search, and read-only view for non-owners
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import {
  Badge,
  CopyButton,
  EmptyState,
  ErrorNotice,
  extractTraceId,
  SearchInput,
  StatusPill,
} from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/copy-button.css';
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

function EndpointHero({
  endpointUrl,
  canManage,
}: {
  readonly endpointUrl: string;
  readonly canManage: boolean;
}): ReactElement {
  const cliCommand = McpCatalogModel.claudeCliCommand(endpointUrl);
  return (
    <section className="mcp-hero"
             aria-label="Site MCP endpoint"
             data-test-id="mcp-endpoint-hero">
      <div className="mcp-hero__top">
        <div className="mcp-hero__heading-group">
          <span className="mcp-hero__label">Endpoint URL</span>
          <StatusPill tone="ok"
                      size="sm"
                      testId="mcp-endpoint-status">
            Built-in
          </StatusPill>
        </div>
        {!canManage ? (
          <Badge tone="neutral"
                 size="sm"
                 testId="mcp-readonly-notice">
            Read-only · owner or manager required to edit
          </Badge>
        ) : null}
      </div>

      <div className="mcp-endpoint-row">
        <span className="mcp-method">POST</span>
        <code className="mcp-endpoint-url"
              data-test-id="mcp-endpoint-url">
          {endpointUrl}
        </code>
        <CopyButton value={endpointUrl}
                    label="Copy URL"
                    copiedLabel="Copied"
                    size="sm"
                    testId="mcp-copy-url" />
      </div>

      <div className="mcp-hero__guide">
        <p className="mcp-hero__hint">
          Connect any MCP client using OAuth&nbsp;2.1 discovery or a personal API key in the
          {' '}
          <code>Authorization: Bearer</code>
          {' '}
          header. Changes to the switches below take effect immediately on
          {' '}
          <code>tools/list</code>
          {' '}
          and
          {' '}
          <code>tools/call</code>
          .
        </p>
        <div className="mcp-cli-row">
          <code className="mcp-cli-code"
                data-test-id="mcp-cli-command">
            {cliCommand}
          </code>
          <CopyButton value={cliCommand}
                      label="Copy command"
                      copiedLabel="Copied"
                      size="sm"
                      variant="subtle"
                      testId="mcp-copy-cli" />
        </div>
      </div>
    </section>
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
        if (alive) setSnapshot(loaded);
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

/** Workbench `/workbench/mcp` surface: static `/mcp` URL, connection instructions, and tool toggles. */
export function McpView({ client = defaultMcpClient }: IMcpViewProps = {}): ReactElement {
  const base = ApiOffersModel.workbenchBase();
  const { snapshot, setSnapshot, loading, loadError, reload } = useMcpCatalog(client);
  const [filter, setFilter] = useState<IMcpFilter>(EMPTY_MCP_FILTER);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingLocks, setPendingLocks] = useState<ReadonlySet<string>>(() => new Set());
  const [mutationError, setMutationError] = useState<IMcpViewError | null>(null);

  const filtered = useMemo(
    () => McpCatalogModel.filter(snapshot?.palettes ?? [], filter),
    [snapshot?.palettes, filter],
  );
  const hasFilter = McpCatalogModel.hasActiveFilter(filter);
  const fallbackOrigin = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'https://site.mosetta.app/mcp';
  const endpointUrl = snapshot?.endpointUrl || fallbackOrigin;

  const togglePaletteCollapsed = useCallback((palette: IMcpPaletteCatalogEntry): void => {
    const key = McpCatalogModel.paletteKey(palette);
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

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
          {!loading && !loadError ? (
            <span className="wb-pill"
                  data-test-id="mcp-summary-count">
              {`${filtered.summary.activeTools}/${filtered.summary.totalTools}\u00A0active\u00A0· ${McpCatalogModel.pluralize(filtered.summary.totalPalettes, 'palette', 'palettes')}`}
            </span>
          ) : null}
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
          <EndpointHero endpointUrl={endpointUrl}
                        canManage={snapshot.canManage} />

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
              {hasFilter ? (
                <button type="button"
                        className="mcp-filter-btn mcp-filter-btn--clear"
                        data-test-id="mcp-filter-clear"
                        onClick={() => setFilter(EMPTY_MCP_FILTER)}>
                  <ClearXIcon />
                  <span>Clear</span>
                </button>
              ) : null}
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
                    const expanded = !collapsed.has(key);
                    return (
                      <Fragment key={key}>
                        <McpPaletteGroupRow palette={palette}
                                            expanded={expanded}
                                            base={base}
                                            canManage={snapshot.canManage}
                                            busy={isPaletteBusy(palette)}
                                            onToggleExpand={() => togglePaletteCollapsed(palette)}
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
    </section>
  );
}
