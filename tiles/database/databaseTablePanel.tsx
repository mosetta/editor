// Selected table panel: Data tab (DataTable, sort, search, pagination, inline/modal edit) and Schema tab.
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Badge, DataTable, EmptyState, ErrorNotice, SearchInput, SegmentedControl, Select } from '@mosetta/ui';
import type { IDataTableSort } from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/data-table.css';
import '@mosetta/ui/empty-state.css';
import '@mosetta/ui/error-notice.css';
import '@mosetta/ui/search-input.css';
import '@mosetta/ui/select.css';
import '@mosetta/ui/tabs.css';
import { PlusIcon } from '../content/workbenchIcons';
import type { IDatabaseColumnInfo, IDatabaseRowRecord, IDatabaseTablePage, TCellValue } from './databaseClient';
import { buildDataColumns, SCHEMA_COLUMNS } from './databaseDataCells';
import type { IInlineEditState } from './databaseDataCells';
import { buildPageSummary, coerceCellInput, PAGE_SIZE_OPTIONS, rowKeyFromPk } from './databaseModel';

type TTableSubTab = 'data' | 'schema';

function ChevronLeftIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M9.75 3.5L5.25 8l4.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

function ChevronRightIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M6.25 3.5L10.75 8l-4.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export interface IDatabaseTablePanelProps {
  readonly page: IDatabaseTablePage;
  readonly loading: boolean;
  readonly mutating: boolean;
  readonly searchInput: string;
  readonly onSearchInput: (value: string) => void;
  readonly onPageSizeChange: (limit: number) => void;
  readonly onOffsetChange: (offset: number) => void;
  readonly onSortChange: (sort: IDataTableSort | null) => void;
  readonly onInlineSave: (input: {
    readonly pk: Readonly<Record<string, TCellValue>>;
    readonly column: IDatabaseColumnInfo;
    readonly value: string | number | null;
  }) => Promise<void>;
  readonly onOpenCellModal: (row: IDatabaseRowRecord, column: IDatabaseColumnInfo) => void;
  readonly onInspectCell: (columnName: string, value: TCellValue) => void;
  readonly onOpenAddRow: () => void;
  readonly onAskDeleteRow: (row: IDatabaseRowRecord) => void;
}

export function DatabaseTablePanel(props: IDatabaseTablePanelProps): ReactElement {
  const { page, loading, mutating } = props;
  const [subTab, setSubTab] = useState<TTableSubTab>('data');
  const [inlineEdit, setInlineEdit] = useState<IInlineEditState | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const canMutate = page.owner && !page.readOnly && page.pkMode !== 'none';
  const summary = buildPageSummary(page.offset, page.rows.length, page.total, page.limit);

  const commitInline = async (): Promise<void> => {
    if (!inlineEdit) return;
    setInlineError(null);
    try {
      const next = coerceCellInput(inlineEdit.draft, inlineEdit.column, false);
      await props.onInlineSave({ pk: inlineEdit.pk, column: inlineEdit.column, value: next });
      setInlineEdit(null);
    } catch (caught) {
      setInlineError(Errors.toError(caught).message);
    }
  };

  const dataColumns = useMemo(() => buildDataColumns({
    page,
    canMutate,
    inlineEdit,
    onDraftChange: (draft) => setInlineEdit((prev) => (prev ? { ...prev, draft } : null)),
    onStartInline: (state) => {
      setInlineError(null);
      setInlineEdit(state);
    },
    onCommitInline: () => void commitInline(),
    onCancelInline: () => {
      setInlineEdit(null);
      setInlineError(null);
    },
    onOpenCellModal: props.onOpenCellModal,
    onInspectCell: props.onInspectCell,
    onAskDeleteRow: props.onAskDeleteRow,
  }), [page, canMutate, inlineEdit]);

  const controlledSort: IDataTableSort | null = page.sort ? { key: page.sort.column, direction: page.sort.direction } : null;

  return (
    <div className={`db-main${mutating ? ' db-frozen' : ''}`}
         data-frozen={mutating ? 'true' : undefined}
         aria-busy={loading || mutating || undefined}>
      <div className="db-toolbar">
        <div className="db-toolbar__left">
          <h2 className="db-table-title"
              data-test-id="database-active-table">{page.table}</h2>
          <Badge size="sm">{`${page.total}\u00A0${page.total === 1 ? 'row' : 'rows'}`}</Badge>
          {page.pkMode === 'none' ? <Badge size="sm"
                                           tone="warn">Read-only (no PK)</Badge> : null}
        </div>
        <div className="db-toolbar__right">
          <SegmentedControl items={[
            { value: 'data', label: 'Data' },
            { value: 'schema', label: 'Schema', count: page.columns.length },
          ]}
                            value={subTab}
                            ariaLabel="Table view mode"
                            size="sm"
                            testId="database-table-mode"
                            onChange={setSubTab} />
          {canMutate ? (
            <button type="button"
                    className="wb-button wb-button--primary"
                    data-test-id="database-add-row-button"
                    onClick={props.onOpenAddRow}>
              <PlusIcon />
              <span>Add row</span>
            </button>
          ) : null}
        </div>
      </div>

      {subTab === 'schema' ? (
        <div className="db-table-scroll">
          <DataTable columns={SCHEMA_COLUMNS}
                     rows={page.columns}
                     rowKey={(col) => col.name}
                     testId="database-schema-table" />
        </div>
      ) : (
        <>
          <div className="db-search-row">
            <div className="db-search-box">
              <SearchInput value={props.searchInput}
                           placeholder={`Search rows in ${page.table}…`}
                           aria-label={`Search rows in ${page.table}`}
                           testId="database-row-search"
                           onChange={props.onSearchInput} />
            </div>
            <div className="db-page-size">
              <Select ariaLabel="Rows per page"
                      options={PAGE_SIZE_OPTIONS}
                      value={String(page.limit)}
                      testId="database-page-size"
                      onChange={(next) => props.onPageSizeChange(Number(next) || 50)} />
            </div>
          </div>

          {inlineError ? <ErrorNotice message={inlineError}
                                      testId="database-inline-error" /> : null}

          <div className="db-table-scroll">
            <DataTable columns={dataColumns}
                       rows={page.rows}
                       rowKey={(row, idx) => rowKeyFromPk(row.pk, idx)}
                       rowDataAttrs={(row, idx) => ({ 'data-test-id': 'database-data-row', 'data-row-key': rowKeyFromPk(row.pk, idx) })}
                       sort={controlledSort}
                       onSortChange={props.onSortChange}
                       empty={(
                         <EmptyState compact
                                     title={page.search ? 'No matching rows' : `Table "${page.table}" is empty`}
                                     description={page.search ? 'Try clearing or broadening your search filter.' : canMutate ? 'Insert the first row using Add row.' : 'No rows have been written to this table yet.'} />
                       )}
                       testId="database-data-table" />
          </div>

          <div className="db-pagination"
               data-test-id="database-pagination">
            <span className="db-pagination__meta">
              {summary.total === 0
                ? '0\u00A0rows'
                : `Showing ${summary.from}–${summary.to} of ${summary.total}\u00A0·\u00A0Page ${summary.page} of ${summary.totalPages}`}
            </span>
            <div className="db-pagination__controls">
              <button type="button"
                      className="wb-button"
                      disabled={!summary.hasPrev || loading}
                      data-test-id="database-page-prev"
                      onClick={() => props.onOffsetChange(Math.max(0, page.offset - page.limit))}>
                <ChevronLeftIcon />
                <span>Previous</span>
              </button>
              <button type="button"
                      className="wb-button"
                      disabled={!summary.hasNext || loading}
                      data-test-id="database-page-next"
                      onClick={() => props.onOffsetChange(page.offset + page.limit)}>
                <span>Next</span>
                <ChevronRightIcon />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
