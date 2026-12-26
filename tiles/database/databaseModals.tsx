// Modal dialogs for editing cells (with NULL toggle) and inspecting JSON/long/BLOB values.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Checkbox, CopyButton, ErrorNotice, Modal } from '@mosetta/ui';
import '@mosetta/ui/checkbox.css';
import '@mosetta/ui/copy-button.css';
import '@mosetta/ui/dialog.css';
import '@mosetta/ui/error-notice.css';
import { ClearXIcon, SaveCheckIcon } from '../content/workbenchIcons';
import type { IDatabaseColumnInfo, TCellValue } from './databaseClient';
import { coerceCellInput, formatByteSize, isBlobCell, tryParseJsonText } from './databaseModel';

export { AddRowModal } from './databaseAddRowModal';

export interface ICellEditTarget {
  readonly table: string;
  readonly pk: Readonly<Record<string, TCellValue>>;
  readonly column: IDatabaseColumnInfo;
  readonly currentValue: TCellValue;
}

export interface ICellInspectTarget {
  readonly columnName: string;
  readonly value: TCellValue;
}

export function CellEditModal({
  target,
  scopeClassName,
  onSave,
  onClose,
}: {
  readonly target: ICellEditTarget | null;
  readonly scopeClassName: string;
  readonly onSave: (nextValue: string | number | null) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement | null {
  const [text, setText] = useState('');
  const [isNull, setIsNull] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setError(null);
    setSaving(false);
    if (target.currentValue === null) {
      setIsNull(true);
      setText('');
    } else if (isBlobCell(target.currentValue)) {
      setIsNull(false);
      setText('');
    } else {
      const raw = String(target.currentValue);
      const json = tryParseJsonText(raw);
      setIsNull(false);
      setText(json ? json.pretty : raw);
    }
  }, [target]);

  if (!target) return null;

  const isMultiline = text.includes('\n') || text.length > 80 || Boolean(tryParseJsonText(text));

  const submit = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const next = coerceCellInput(text, target.column, isNull);
      await onSave(next);
      onClose();
    } catch (caught) {
      setError(Errors.toError(caught).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open
           title={`Edit ${target.table}.${target.column.name}`}
           description={`Type: ${target.column.type || 'ANY'}${target.column.notNull ? '\u00A0·\u00A0NOT NULL' : '\u00A0·\u00A0Nullable'}`}
           scopeClassName={scopeClassName}
           closeDisabled={saving}
           testId="database-cell-edit-modal"
           onClose={onClose}
           footer={(
             <>
               <button type="button"
                       className="nc-dialog__btn"
                       disabled={saving}
                       data-test-id="database-cell-edit-cancel"
                       onClick={onClose}>
                 <ClearXIcon />
                 <span>Cancel</span>
               </button>
               <button type="button"
                       className="nc-dialog__btn nc-dialog__btn--primary"
                       disabled={saving}
                       data-test-id="database-cell-edit-save"
                       onClick={() => void submit()}>
                 <SaveCheckIcon />
                 <span>{saving ? 'Saving…' : 'Save cell'}</span>
               </button>
             </>
           )}>
      <div className="db-modal-form">
        {!target.column.notNull ? (
          <Checkbox checked={isNull}
                    label="Set value to NULL"
                    disabled={saving}
                    testId="database-cell-edit-null"
                    onCheckedChange={(checked) => setIsNull(checked)} />
        ) : null}
        {isMultiline ? (
          <textarea className="db-modal-textarea"
                    aria-label={`Value for ${target.column.name}`}
                    disabled={isNull || saving}
                    value={text}
                    data-test-id="database-cell-edit-input"
                    onChange={(event) => setText(event.target.value)} />
        ) : (
          <input className="db-modal-input"
                 aria-label={`Value for ${target.column.name}`}
                 disabled={isNull || saving}
                 value={text}
                 data-test-id="database-cell-edit-input"
                 onChange={(event) => setText(event.target.value)} />
        )}
        {error ? <ErrorNotice message={error}
                              testId="database-cell-edit-error" /> : null}
      </div>
    </Modal>
  );
}

export function CellInspectModal({
  target,
  scopeClassName,
  onClose,
}: {
  readonly target: ICellInspectTarget | null;
  readonly scopeClassName: string;
  readonly onClose: () => void;
}): ReactElement | null {
  if (!target) return null;
  const blob = isBlobCell(target.value) ? target.value : null;
  const rawText = target.value === null ? 'NULL' : blob ? blob.previewHex : String(target.value);
  const json = !blob && target.value !== null ? tryParseJsonText(rawText) : null;
  const display = json ? json.pretty : rawText;

  return (
    <Modal open
           title={target.columnName}
           description={blob ? `Binary BLOB (${formatByteSize(blob.byteLength)})\u00A0·\u00A0Read-only` : json ? 'Formatted JSON value' : 'Full cell value'}
           scopeClassName={scopeClassName}
           testId="database-cell-inspect-modal"
           onClose={onClose}
           footer={(
             <>
               {!blob ? <CopyButton value={display}
                                    label="Copy value"
                                    testId="database-cell-inspect-copy" /> : null}
               <button type="button"
                       className="nc-dialog__btn nc-dialog__btn--primary"
                       onClick={onClose}>
                 <span>Close</span>
               </button>
             </>
           )}>
      <pre className="db-pre"
           data-test-id="database-cell-inspect-content">
        {blob ? `Size: ${blob.byteLength} bytes\nHex prefix: 0x${blob.previewHex || '00'}` : display}
      </pre>
    </Modal>
  );
}
