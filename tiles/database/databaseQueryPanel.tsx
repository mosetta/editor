// Read-only SQL query console (`SELECT`, `WITH ... SELECT`, `EXPLAIN`, inspection `PRAGMA`).
import { useCallback, useMemo, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Badge, CopyButton, DataTable, EmptyState, ErrorNotice, Select } from '@mosetta/ui';
import type { IDataTableColumn } from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/copy-button.css';
import '@mosetta/ui/data-table.css';
import '@mosetta/ui/empty-state.css';
import '@mosetta/ui/error-notice.css';
import '@mosetta/ui/select.css';
import { ClearXIcon } from '../content/workbenchIcons';
import type { IDatabaseClient, IDatabaseQueryResult, IDatabaseTableSummary, TCellValue } from './databaseClient';
import {
  formatCellDisplay,
  QUERY_LIMIT_OPTIONS,
  samplePragmaForTable,
  sampleSelectForTable,
  serializeQueryRowsToCsv,
  serializeQueryRowsToJson,
} from './databaseModel';

function PlayIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M4.25 3.25l8.25 4.75-8.25 4.75V3.25z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round" />
    </svg>
  );
}

interface IIndexedQueryRow {
  readonly index: number;
  readonly cells: readonly TCellValue[];
}

export function DatabaseQueryPanel({
  client,
  tables,
  onInspectCell,
}: {
  readonly client: IDatabaseClient;
  readonly tables: readonly IDatabaseTableSummary[];
  readonly onInspectCell: (columnName: string, value: TCellValue) => void;
}): ReactElement {
  const firstTable = tables[0]?.name ?? null;
  const [sql, setSql] = useState(() => (firstTable ? sampleSelectForTable(firstTable) : 'SELECT name FROM sqlite_schema WHERE type = \'table\''));
  const [limit, setLimit] = useState('500');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IDatabaseQueryResult | null>(null);

  const run = useCallback(async (overrideSql?: string): Promise<void> => {
    const queryText = (overrideSql ?? sql).trim();
    if (!queryText) {
      setError('Enter a read-only SQL query to run.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await client.runQuery({ sql: queryText, limit: Number(limit) || 500 });
      setResult(res);
    } catch (caught) {
      setError(Errors.toError(caught).message);
      setResult(null);
    } finally {
      setRunning(false);
    }
  }, [client, sql, limit]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void run();
    }
  };

  const indexedRows = useMemo<readonly IIndexedQueryRow[]>(
    () => (result ? result.rows.map((cells, index) => ({ index, cells })) : []),
    [result],
  );

  const columns = useMemo<readonly IDataTableColumn<IIndexedQueryRow>[]>(() => {
    if (!result) return [];
    return result.columns.map((colName, colIdx) => ({
      key: `${colIdx}:${colName}`,
      header: colName,
      cell: (row) => {
        const raw = row.cells[colIdx] ?? null;
        const formatted = formatCellDisplay(raw);
        if (formatted.kind === 'null') return <span className="db-cell__null">NULL</span>;
        if (formatted.kind === 'blob') {
          return (
            <span className="db-cell">
              <span className="db-cell__blob">{formatted.preview}</span>
              <button type="button"
                      className="db-cell__inspect"
                      onClick={() => onInspectCell(colName, raw)}>Inspect</button>
            </span>
          );
        }
        return (
          <span className="db-cell">
            <span className="db-cell__text">{formatted.preview}</span>
            {formatted.kind === 'json' || formatted.kind === 'long' ? (
              <button type="button"
                      className="db-cell__inspect"
                      onClick={() => onInspectCell(colName, raw)}>{formatted.kind === 'json' ? 'JSON' : 'View'}</button>
            ) : null}
          </span>
        );
      },
    }));
  }, [result, onInspectCell]);

  const jsonExport = useMemo(
    () => (result ? serializeQueryRowsToJson(result.columns, result.rows) : '[]'),
    [result],
  );
  const csvExport = useMemo(
    () => (result ? serializeQueryRowsToCsv(result.columns, result.rows) : ''),
    [result],
  );

  const samples = useMemo(() => {
    const list: Array<{ readonly label: string; readonly sql: string }> = [];
    if (firstTable) {
      list.push({ label: `Preview ${firstTable}`, sql: sampleSelectForTable(firstTable) });
      list.push({ label: `Schema of ${firstTable}`, sql: samplePragmaForTable(firstTable) });
    }
    list.push({ label: 'List tables', sql: 'SELECT name FROM sqlite_schema WHERE type = \'table\' AND name NOT LIKE \'sqlite_%\' ORDER BY name' });
    return list;
  }, [firstTable]);

  return (
    <div className="db-query-panel"
         data-test-id="database-query-panel">
      <div className="db-query-samples">
        <Badge tone="accent"
               size="sm">Read-only SQL</Badge>
        {samples.map((sample) => (
          <button key={sample.label}
                  type="button"
                  className="db-query-sample"
                  onClick={() => setSql(sample.sql)}>
            {sample.label}
          </button>
        ))}
      </div>
      <textarea className="db-sql-input"
                aria-label="Read-only SQL query"
                placeholder="SELECT * FROM your_table LIMIT 50"
                value={sql}
                spellCheck={false}
                data-test-id="database-query-input"
                onKeyDown={onKeyDown}
                onChange={(event) => setSql(event.target.value)} />
      <div className="db-query-bar">
        <div className="db-toolbar__left">
          <button type="button"
                  className="wb-button wb-button--primary"
                  disabled={running}
                  data-test-id="database-query-run"
                  onClick={() => void run()}>
            <PlayIcon />
            <span>{running ? 'Running…' : 'Run query'}</span>
          </button>
          <button type="button"
                  className="wb-button"
                  disabled={running}
                  data-test-id="database-query-clear"
                  onClick={() => {
                    setSql('');
                    setError(null);
                    setResult(null);
                  }}>
            <ClearXIcon />
            <span>Clear</span>
          </button>
          <span className="db-readonly-note">Cmd/Ctrl+Enter to run</span>
        </div>
        <div className="db-page-size">
          <Select ariaLabel="Maximum query rows"
                  options={QUERY_LIMIT_OPTIONS}
                  value={limit}
                  testId="database-query-limit"
                  onChange={setLimit} />
        </div>
      </div>
      {error ? <ErrorNotice message={error}
                            testId="database-query-error" /> : null}
      {result ? (
        <>
          <div className="db-query-result-bar"
               data-test-id="database-query-meta">
            <div className="db-query-meta">
              <span>{`${result.rowCount}\u00A0${result.rowCount === 1 ? 'row' : 'rows'}`}</span>
              <span>{'\u00A0·\u00A0'}</span>
              <span>{`${result.durationMs}\u00A0ms`}</span>
              {result.truncated ? <Badge tone="warn"
                                         size="sm">{`Truncated at ${result.limit}\u00A0rows`}</Badge> : null}
            </div>
            <div className="db-toolbar__right">
              <CopyButton value={jsonExport}
                          label="Copy JSON"
                          testId="database-query-copy-json" />
              <CopyButton value={csvExport}
                          label="Copy CSV"
                          testId="database-query-copy-csv" />
            </div>
          </div>
          <div className="db-table-scroll">
            <DataTable columns={columns}
                       rows={indexedRows}
                       rowKey={(row) => String(row.index)}
                       empty={<EmptyState compact
                                          title="Query returned 0 rows"
                                          description="The statement ran cleanly with no matching rows." />}
                       testId="database-query-results" />
          </div>
        </>
      ) : null}
    </div>
  );
}
