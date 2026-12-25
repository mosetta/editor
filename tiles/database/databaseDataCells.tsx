// DataTable column builders and inline cell editor for DatabaseTablePanel.
import type { KeyboardEvent, ReactElement } from 'react';
import { Badge, IconButton } from '@mosetta/ui';
import type { IDataTableColumn } from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/icon-button.css';
import { ClearXIcon, EditPencilIcon, SaveCheckIcon, TrashIcon } from '../content/workbenchIcons';
import type { IDatabaseColumnInfo, IDatabaseRowRecord, IDatabaseTablePage, TCellValue } from './databaseClient';
import { formatCellDisplay, rowKeyFromPk } from './databaseModel';

export interface IInlineEditState {
  readonly rowKey: string;
  readonly pk: Readonly<Record<string, TCellValue>>;
  readonly column: IDatabaseColumnInfo;
  readonly draft: string;
}

export const SCHEMA_COLUMNS: readonly IDataTableColumn<IDatabaseColumnInfo>[] = [
  { key: 'name', header: 'Column', rowHeader: true, cell: (col) => <span className="db-cell__text">{col.name}</span> },
  { key: 'type', header: 'Type', cell: (col) => <Badge size="sm">{col.type || 'ANY'}</Badge> },
  {
    key: 'pk',
    header: 'Key',
    cell: (col) => (col.pk > 0 ? <Badge size="sm"
                                        tone="accent">{`PK #${col.pk}`}</Badge> : <span className="db-readonly-note">—</span>),
  },
  {
    key: 'nullable',
    header: 'Nullable',
    cell: (col) => (col.notNull ? <Badge size="sm"
                                         tone="warn">NOT NULL</Badge> : <span className="db-readonly-note">Nullable</span>),
  },
  {
    key: 'default',
    header: 'Default',
    cell: (col) => (col.defaultValue !== null ? <span className="db-cell__text">{col.defaultValue}</span> : <span className="db-readonly-note">—</span>),
  },
];

export interface IDataColumnsOptions {
  readonly page: IDatabaseTablePage;
  readonly canMutate: boolean;
  readonly inlineEdit: IInlineEditState | null;
  readonly onDraftChange: (draft: string) => void;
  readonly onStartInline: (state: IInlineEditState) => void;
  readonly onCommitInline: () => void;
  readonly onCancelInline: () => void;
  readonly onOpenCellModal: (row: IDatabaseRowRecord, column: IDatabaseColumnInfo) => void;
  readonly onInspectCell: (columnName: string, value: TCellValue) => void;
  readonly onAskDeleteRow: (row: IDatabaseRowRecord) => void;
}

function InlineEditorCell({
  columnName,
  draft,
  onDraftChange,
  onCommit,
  onCancel,
}: {
  readonly columnName: string;
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly onCommit: () => void;
  readonly onCancel: () => void;
}): ReactElement {
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onCommit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };
  return (
    <span className="db-inline-editor">
      <input className="db-inline-editor__input"
             aria-label={`Inline edit ${columnName}`}
             value={draft}
             autoFocus
             data-test-id="database-inline-input"
             onKeyDown={onKeyDown}
             onChange={(event) => onDraftChange(event.target.value)} />
      <IconButton aria-label="Save cell"
                  tooltip="Save cell value"
                  size="sm"
                  testId="database-inline-save"
                  onClick={onCommit}>
        <SaveCheckIcon />
      </IconButton>
      <IconButton aria-label="Cancel edit"
                  tooltip="Cancel inline edit"
                  size="sm"
                  testId="database-inline-cancel"
                  onClick={onCancel}>
        <ClearXIcon />
      </IconButton>
    </span>
  );
}

/** Builds DataTable column definitions with NULL/JSON/BLOB badges, inline editing, and owner row actions. */
export function buildDataColumns(opts: IDataColumnsOptions): readonly IDataTableColumn<IDatabaseRowRecord>[] {
  const { page, canMutate, inlineEdit } = opts;
  const cols: IDataTableColumn<IDatabaseRowRecord>[] = page.columns.map((col) => ({
    key: col.name,
    header: col.pk > 0 ? `${col.name}\u00A0(PK)` : col.name,
    sortable: true,
    cell: (row, rowIndex) => {
      const key = rowKeyFromPk(row.pk, rowIndex);
      const raw = row.values[col.name] ?? null;
      const formatted = formatCellDisplay(raw);
      if (inlineEdit?.rowKey === key && inlineEdit.column.name === col.name) {
        return (
          <InlineEditorCell columnName={col.name}
                            draft={inlineEdit.draft}
                            onDraftChange={opts.onDraftChange}
                            onCommit={opts.onCommitInline}
                            onCancel={opts.onCancelInline} />
        );
      }
      const editableCell = canMutate && formatted.kind !== 'blob';
      const openEdit = (): void => {
        if (!editableCell) return;
        if (formatted.kind === 'json' || formatted.kind === 'long' || formatted.kind === 'null') {
          opts.onOpenCellModal(row, col);
        } else {
          opts.onStartInline({ rowKey: key, pk: row.pk, column: col, draft: formatted.fullText });
        }
      };
      return (
        <span className={`db-cell${editableCell ? ' db-cell--editable' : ''}`}
              data-test-id="database-cell"
              data-column={col.name}
              data-tooltip={editableCell ? 'Double-click to edit cell' : undefined}
              onDoubleClick={openEdit}>
          {formatted.kind === 'null' ? <span className="db-cell__null">NULL</span>
            : formatted.kind === 'blob' ? <span className="db-cell__blob">{formatted.preview}</span>
              : <span className="db-cell__text">{formatted.preview}</span>}
          {formatted.kind === 'json' || formatted.kind === 'long' || formatted.kind === 'blob' ? (
            <button type="button"
                    className="db-cell__inspect"
                    onClick={(event) => {
                      event.stopPropagation();
                      opts.onInspectCell(col.name, raw);
                    }}>
              {formatted.kind === 'json' ? 'JSON' : formatted.kind === 'blob' ? 'Info' : 'View'}
            </button>
          ) : null}
        </span>
      );
    },
  }));

  if (canMutate) {
    cols.push({
      key: '__actions__',
      header: 'Actions',
      align: 'right',
      cell: (row) => {
        const editableCol = page.columns.find((c) => !page.pkColumns.includes(c.name)) ?? page.columns[0];
        return (
          <div className="wb-row-actions">
            {editableCol ? (
              <IconButton aria-label={`Edit row in ${page.table}`}
                          tooltip={`Edit ${editableCol.name} in modal (supports NULL and JSON)`}
                          size="sm"
                          testId="database-row-edit"
                          onClick={() => opts.onOpenCellModal(row, editableCol)}>
                <EditPencilIcon />
              </IconButton>
            ) : null}
            <IconButton aria-label={`Delete row from ${page.table}`}
                        tooltip="Delete this row (asks for confirmation)"
                        variant="danger"
                        size="sm"
                        testId="database-row-delete"
                        onClick={() => opts.onAskDeleteRow(row)}>
              <TrashIcon />
            </IconButton>
          </div>
        );
      },
    });
  }
  return cols;
}
