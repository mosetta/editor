// Modal dialog for inserting a new row based on the table's PRAGMA table_info columns.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Badge, Checkbox, ErrorNotice, Modal } from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/checkbox.css';
import '@mosetta/ui/dialog.css';
import '@mosetta/ui/error-notice.css';
import { ClearXIcon, PlusIcon } from '../content/workbenchIcons';
import type { IDatabaseColumnInfo } from './databaseClient';
import { coerceCellInput } from './databaseModel';

interface IAddRowDraft {
  readonly values: Readonly<Record<string, string>>;
  readonly nulls: Readonly<Record<string, boolean>>;
  readonly omitted: Readonly<Record<string, boolean>>;
}

function initialAddRowDraft(columns: readonly IDatabaseColumnInfo[]): IAddRowDraft {
  const values: Record<string, string> = {};
  const nulls: Record<string, boolean> = {};
  const omitted: Record<string, boolean> = {};
  for (const col of columns) {
    values[col.name] = '';
    const autoPk = col.pk > 0 && col.type.toUpperCase().includes('INT');
    omitted[col.name] = autoPk || col.defaultValue !== null;
    nulls[col.name] = false;
  }
  return { values, nulls, omitted };
}

export function AddRowModal({
  open,
  table,
  columns,
  scopeClassName,
  onInsert,
  onClose,
}: {
  readonly open: boolean;
  readonly table: string;
  readonly columns: readonly IDatabaseColumnInfo[];
  readonly scopeClassName: string;
  readonly onInsert: (values: Record<string, unknown>) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement | null {
  const [draft, setDraft] = useState<IAddRowDraft>(() => initialAddRowDraft(columns));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(initialAddRowDraft(columns));
    setSaving(false);
    setError(null);
  }, [open, table, columns]);

  if (!open) return null;

  const submit = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    const payload: Record<string, unknown> = {};
    for (const col of columns) {
      if (draft.omitted[col.name]) continue;
      payload[col.name] = coerceCellInput(draft.values[col.name] ?? '', col, Boolean(draft.nulls[col.name]));
    }
    try {
      await onInsert(payload);
      onClose();
    } catch (caught) {
      setError(Errors.toError(caught).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open
           title={`Add row to ${table}`}
           description="Provide values for the new row. Leave auto-generated or default columns checked to use SQLite defaults."
           scopeClassName={scopeClassName}
           closeDisabled={saving}
           testId="database-add-row-modal"
           onClose={onClose}
           footer={(
             <>
               <button type="button"
                       className="nc-dialog__btn"
                       disabled={saving}
                       data-test-id="database-add-row-cancel"
                       onClick={onClose}>
                 <ClearXIcon />
                 <span>Cancel</span>
               </button>
               <button type="button"
                       className="nc-dialog__btn nc-dialog__btn--primary"
                       disabled={saving}
                       data-test-id="database-add-row-submit"
                       onClick={() => void submit()}>
                 <PlusIcon />
                 <span>{saving ? 'Adding…' : 'Insert row'}</span>
               </button>
             </>
           )}>
      <div className="db-modal-form">
        {columns.map((col) => {
          const isOmitted = Boolean(draft.omitted[col.name]);
          const isNull = Boolean(draft.nulls[col.name]);
          const hasDefault = col.defaultValue !== null || (col.pk > 0 && col.type.toUpperCase().includes('INT'));
          return (
            <div key={col.name}
                 className="db-modal-field"
                 data-test-id="database-add-field"
                 data-column-name={col.name}>
              <div className="db-modal-field__head">
                <span className="db-modal-field__label">{col.name}</span>
                <span className="db-modal-field__meta">
                  <Badge size="sm">{col.type || 'ANY'}</Badge>
                  {col.pk > 0 ? <Badge size="sm"
                                       tone="accent">PK</Badge> : null}
                  {col.notNull ? <Badge size="sm"
                                        tone="warn">NOT NULL</Badge> : null}
                  {hasDefault ? (
                    <Checkbox checked={isOmitted}
                              label="Default"
                              disabled={saving}
                              onCheckedChange={(checked) => setDraft((prev) => ({
                                ...prev,
                                omitted: { ...prev.omitted, [col.name]: checked },
                              }))} />
                  ) : null}
                  {!col.notNull && !isOmitted ? (
                    <Checkbox checked={isNull}
                              label="NULL"
                              disabled={saving}
                              onCheckedChange={(checked) => setDraft((prev) => ({
                                ...prev,
                                nulls: { ...prev.nulls, [col.name]: checked },
                              }))} />
                  ) : null}
                </span>
              </div>
              <input className="db-modal-input"
                     aria-label={col.name}
                     placeholder={isOmitted ? 'Auto / default' : isNull ? 'NULL' : col.defaultValue ?? ''}
                     disabled={isOmitted || isNull || saving}
                     value={draft.values[col.name] ?? ''}
                     data-test-id={`database-add-input-${col.name}`}
                     onChange={(event) => {
                       const nextVal = event.target.value;
                       setDraft((prev) => ({
                         ...prev,
                         omitted: { ...prev.omitted, [col.name]: false },
                         values: { ...prev.values, [col.name]: nextVal },
                       }));
                     }} />
            </div>
          );
        })}
        {error ? <ErrorNotice message={error}
                              testId="database-add-row-error" /> : null}
      </div>
    </Modal>
  );
}
