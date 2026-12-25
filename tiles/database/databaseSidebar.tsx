// Table sidebar and read-only _mosetta_migrations panel for Workbench Database.
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { Badge, DataTable, EmptyState, SearchInput } from '@mosetta/ui';
import type { IDataTableColumn } from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/data-table.css';
import '@mosetta/ui/empty-state.css';
import '@mosetta/ui/search-input.css';
import type { IDatabaseMigrationRecord, IDatabaseTableSummary } from './databaseClient';
import { formatMigrationTimestamp } from './databaseModel';

const MIGRATION_COLUMNS: readonly IDataTableColumn<IDatabaseMigrationRecord>[] = [
  { key: 'name', header: 'Migration', rowHeader: true, cell: (row) => <span className="db-cell__text">{row.name}</span> },
  {
    key: 'appliedAt',
    header: 'Applied at',
    cell: (row) => (
      <span className="db-cell__text"
            data-tooltip={row.appliedAt || undefined}>
        {formatMigrationTimestamp(row.appliedAt)}
      </span>
    ),
  },
];

export function DatabaseTableSidebar({
  tables,
  selectedTable,
  filter,
  onFilterChange,
  onSelect,
}: {
  readonly tables: readonly IDatabaseTableSummary[];
  readonly selectedTable: string | null;
  readonly filter: string;
  readonly onFilterChange: (value: string) => void;
  readonly onSelect: (tableName: string) => void;
}): ReactElement {
  const filtered = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return term ? tables.filter((t) => t.name.toLowerCase().includes(term)) : tables;
  }, [tables, filter]);

  return (
    <aside className="db-sidebar"
           data-test-id="database-table-sidebar">
      <div className="db-sidebar__heading">
        <span>User tables</span>
        <span>{tables.length}</span>
      </div>
      {tables.length > 5 ? (
        <SearchInput value={filter}
                     placeholder="Filter tables…"
                     aria-label="Filter tables"
                     size="sm"
                     testId="database-table-filter"
                     onChange={onFilterChange} />
      ) : null}
      <ul className="db-table-list">
        {filtered.map((table) => (
          <li key={table.name}>
            <button type="button"
                    className={`db-table-item${selectedTable === table.name ? ' db-table-item--active' : ''}`}
                    data-test-id="database-table-item"
                    data-table-name={table.name}
                    aria-current={selectedTable === table.name ? 'true' : undefined}
                    onClick={() => onSelect(table.name)}>
              <span className="db-table-item__name">{table.name}</span>
              <span className="db-table-item__count">{table.rowCount}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function DatabaseMigrationsPanel({
  migrations,
}: {
  readonly migrations: readonly IDatabaseMigrationRecord[];
}): ReactElement {
  return (
    <div className="db-main"
         data-test-id="database-migrations-panel">
      <div className="db-toolbar">
        <div className="db-toolbar__left">
          <h2 className="db-table-title">_mosetta_migrations</h2>
          <Badge tone="neutral"
                 size="sm">Strictly read-only</Badge>
        </div>
      </div>
      <DataTable columns={MIGRATION_COLUMNS}
                 rows={migrations}
                 rowKey={(row) => row.name}
                 empty={(
                   <EmptyState compact
                               title="No migrations recorded yet"
                               description="Run db.migrate([...]) from a server action to apply and track schema migrations here." />
                 )}
                 testId="database-migrations-table" />
    </div>
  );
}
