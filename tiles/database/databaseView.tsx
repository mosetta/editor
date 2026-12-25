/**
 * @ui-surface workbench.database — Project application SQLite browser with tables, schema, owner cell/row editing, _mosetta_migrations history, and read-only SQL console
 * @ui-case workbench.database.tables-schema-and-data — Lists user tables with counts, renders schema and paginated/sortable/searchable DataTable with NULL, JSON, and BLOB formatting, and shows EmptyState when empty
 * @ui-case workbench.database.owner-crud-and-role-gate — Project owner edits cells (including NULL), inserts rows, and deletes rows with confirmation; non-owner sees read-only UI without mutation controls
 * @ui-case workbench.database.migrations-and-readonly-sql — Displays strictly read-only _mosetta_migrations history and runs read-only SELECT queries with Copy JSON/CSV and server-side mutation blocking
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Badge, ConfirmDialog, EmptyState, ErrorNotice, TabPanel, Tabs } from '@mosetta/ui';
import type { IDataTableSort } from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/dialog.css';
import '@mosetta/ui/empty-state.css';
import '@mosetta/ui/error-notice.css';
import '@mosetta/ui/tabs.css';
import { RefreshIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import '../workbenchHome/workbenchAccess.css';
import { DatabaseApiError, HostDatabaseClient } from './databaseClient';
import type { IDatabaseClient, IDatabaseRowRecord, IDatabaseTablePage, IDatabaseTablesSnapshot } from './databaseClient';
import { AddRowModal, CellEditModal, CellInspectModal } from './databaseModals';
import type { ICellEditTarget, ICellInspectTarget } from './databaseModals';
import { DatabaseQueryPanel } from './databaseQueryPanel';
import { DatabaseMigrationsPanel, DatabaseTableSidebar } from './databaseSidebar';
import { DatabaseTablePanel } from './databaseTablePanel';
import './databaseView.css';

type TDatabaseTab = 'tables' | 'migrations' | 'query';

const defaultClient = new HostDatabaseClient();

export interface IDatabaseViewProps {
  readonly client?: IDatabaseClient;
  readonly scopeClassName?: string;
}

/** Main Workbench Database browser view mounted at `/workbench/database`. */
export function DatabaseView({ client = defaultClient, scopeClassName = '' }: IDatabaseViewProps = {}): ReactElement {
  const [activeTab, setActiveTab] = useState<TDatabaseTab>('tables');
  const [snapshot, setSnapshot] = useState<IDatabaseTablesSnapshot | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [tablePage, setTablePage] = useState<IDatabaseTablePage | null>(null);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<IDataTableSort | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [mutating, setMutating] = useState(false);
  const [round, setRound] = useState(0);

  const [editTarget, setEditTarget] = useState<ICellEditTarget | null>(null);
  const [inspectTarget, setInspectTarget] = useState<ICellInspectTarget | null>(null);
  const [addRowOpen, setAddRowOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<IDatabaseRowRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refreshAll = useCallback((): void => setRound((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setLoadError(null);
    setUnavailable(null);
    void client.listTables(controller.signal).then(
      (data) => {
        if (!alive) return;
        setSnapshot(data);
        setSelectedTable((cur) => (cur && data.tables.some((t) => t.name === cur) ? cur : (data.tables[0]?.name ?? null)));
      },
      (caught: unknown) => {
        if (!alive || controller.signal.aborted) return;
        if (caught instanceof DatabaseApiError && caught.status === 501) setUnavailable(caught.message);
        else setLoadError(Errors.toError(caught).message);
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [client, round]);

  useEffect(() => {
    if (!selectedTable || activeTab !== 'tables') return undefined;
    const controller = new AbortController();
    let alive = true;
    setTableLoading(true);
    setTableError(null);
    void client.readTable({
      name: selectedTable,
      limit,
      offset,
      sort: sort?.key ?? null,
      dir: sort?.direction ?? 'asc',
      q: searchInput,
      signal: controller.signal,
    }).then(
      (data) => {
        if (!alive) return;
        setTablePage(data);
        setTableLoading(false);
      },
      (caught: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setTableError(Errors.toError(caught).message);
        setTableLoading(false);
      },
    );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [client, selectedTable, activeTab, limit, offset, sort, searchInput, round]);

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget || !tablePage) return;
    setMutating(true);
    setDeleteError(null);
    try {
      await client.deleteRow({ table: tablePage.table, pk: deleteTarget.pk });
      setDeleteTarget(null);
      refreshAll();
    } catch (caught) {
      setDeleteError(Errors.toError(caught).message);
    } finally {
      setMutating(false);
    }
  };

  return (
    <section className="wb-page wb-access db-page"
             data-test-id="workbench-database">
      <header className="wb-page__header">
        <div>
          <div className="db-header__title-row">
            <h1 className="wb-page__heading">Database</h1>
            {snapshot ? (
              <Badge tone={snapshot.owner ? 'accent' : 'neutral'}
                     size="sm"
                     testId="database-role-badge">
                {snapshot.owner ? 'Owner\u00A0·\u00A0Read & write' : 'Read-only'}
              </Badge>
            ) : null}
          </div>
          <p className="wb-page__intro">
            Inspect your project application SQLite database (DATABASE_TOKEN), view schema and applied migrations, and run read-only SQL queries.
          </p>
        </div>
        <div className="db-header__actions">
          <button type="button"
                  className="wb-button"
                  data-test-id="database-refresh"
                  onClick={refreshAll}>
            <RefreshIcon />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {unavailable ? (
        <EmptyState title="Application database unavailable"
                    description={unavailable}
                    testId="database-unavailable" />
      ) : loadError ? (
        <ErrorNotice message={loadError}
                     testId="database-error" />
      ) : !snapshot ? (
        <WorkbenchSkeleton variant="table"
                           label="Loading database" />
      ) : (
        <>
          <Tabs items={[
            { value: 'tables', label: 'Tables', count: snapshot.tables.length },
            { value: 'migrations', label: 'Migrations', count: snapshot.migrationsTable.count },
            { value: 'query', label: 'Query (read-only)' },
          ]}
                value={activeTab}
                idPrefix="wb-db"
                ariaLabel="Database sections"
                testId="database-tabs"
                onChange={setActiveTab} />

          <TabPanel value="tables"
                    activeValue={activeTab}
                    idPrefix="wb-db">
            {snapshot.tables.length === 0 ? (
              <EmptyState title="No application tables yet"
                          description="Create tables from a server action using DATABASE_TOKEN and db.migrate() or db.exec(). Internal platform tables are kept separate."
                          testId="database-empty-tables" />
            ) : (
              <div className="db-workspace">
                <DatabaseTableSidebar tables={snapshot.tables}
                                      selectedTable={selectedTable}
                                      filter={tableFilter}
                                      onFilterChange={setTableFilter}
                                      onSelect={(name) => {
                                        setSelectedTable(name);
                                        setOffset(0);
                                        setSort(null);
                                        setSearchInput('');
                                      }} />
                <div>
                  {tableError ? (
                    <ErrorNotice message={tableError}
                                 testId="database-table-error" />
                  ) : tablePage ? (
                    <DatabaseTablePanel page={tablePage}
                                        loading={tableLoading}
                                        mutating={mutating}
                                        searchInput={searchInput}
                                        onSearchInput={(next) => {
                                          setSearchInput(next);
                                          setOffset(0);
                                        }}
                                        onPageSizeChange={(nextLimit) => {
                                          setLimit(nextLimit);
                                          setOffset(0);
                                        }}
                                        onOffsetChange={setOffset}
                                        onSortChange={(nextSort) => {
                                          setSort(nextSort);
                                          setOffset(0);
                                        }}
                                        onInlineSave={async ({ pk, column, value }) => {
                                          setMutating(true);
                                          try {
                                            await client.updateCell({ table: tablePage.table, pk, column: column.name, value });
                                            refreshAll();
                                          } finally {
                                            setMutating(false);
                                          }
                                        }}
                                        onOpenCellModal={(row, column) => setEditTarget({
                                          table: tablePage.table,
                                          pk: row.pk,
                                          column,
                                          currentValue: row.values[column.name] ?? null,
                                        })}
                                        onInspectCell={(columnName, value) => setInspectTarget({ columnName, value })}
                                        onOpenAddRow={() => setAddRowOpen(true)}
                                        onAskDeleteRow={(row) => {
                                          setDeleteError(null);
                                          setDeleteTarget(row);
                                        }} />
                  ) : <WorkbenchSkeleton variant="table"
                                         label="Loading table rows" />}
                </div>
              </div>
            )}
          </TabPanel>

          <TabPanel value="migrations"
                    activeValue={activeTab}
                    idPrefix="wb-db">
            <DatabaseMigrationsPanel migrations={snapshot.migrationsTable.migrations} />
          </TabPanel>

          <TabPanel value="query"
                    activeValue={activeTab}
                    idPrefix="wb-db">
            <DatabaseQueryPanel client={client}
                                tables={snapshot.tables}
                                onInspectCell={(columnName, value) => setInspectTarget({ columnName, value })} />
          </TabPanel>
        </>
      )}

      <CellEditModal target={editTarget}
                     scopeClassName={scopeClassName}
                     onSave={async (nextValue) => {
                       if (!editTarget) return;
                       setMutating(true);
                       try {
                         await client.updateCell({ table: editTarget.table, pk: editTarget.pk, column: editTarget.column.name, value: nextValue });
                         refreshAll();
                       } finally {
                         setMutating(false);
                       }
                     }}
                     onClose={() => setEditTarget(null)} />

      <AddRowModal open={addRowOpen && Boolean(tablePage)}
                   table={tablePage?.table ?? ''}
                   columns={tablePage?.columns ?? []}
                   scopeClassName={scopeClassName}
                   onInsert={async (values) => {
                     if (!tablePage) return;
                     setMutating(true);
                     try {
                       await client.insertRow({ table: tablePage.table, values });
                       refreshAll();
                     } finally {
                       setMutating(false);
                     }
                   }}
                   onClose={() => setAddRowOpen(false)} />

      <CellInspectModal target={inspectTarget}
                        scopeClassName={scopeClassName}
                        onClose={() => setInspectTarget(null)} />

      <ConfirmDialog open={deleteTarget !== null}
                     title={`Delete row from ${tablePage?.table ?? 'table'}?`}
                     description="This permanently removes the selected row from your project database. This action cannot be undone."
                     confirmLabel="Delete row"
                     busy={mutating}
                     error={deleteError}
                     scopeClassName={scopeClassName}
                     testId="database-delete-confirm"
                     onConfirm={() => void confirmDelete()}
                     onCancel={() => {
                       setDeleteTarget(null);
                       setDeleteError(null);
                     }} />
    </section>
  );
}
