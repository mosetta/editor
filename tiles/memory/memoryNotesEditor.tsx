// Project Notes Markdown viewer and revision-safe editor for `/workbench/memory`.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { IManagedProjectNotes } from '@mosetta/content';
import { useServerActionCall } from '@mosetta/react/server-action';
import { SafeMarkdownView } from '@mosetta/app-kit/markdown';
import '@mosetta/app-kit/markdown.css';
import { EditPencilIcon, PlusIcon } from '../content/workbenchIcons';
import { readNotesToken, writeNotesToken } from './memoryCommon';
import { MemoryModel } from './memoryModel';
import { NotesEditForm, NotesMetadata } from './memoryNotesForm';

export interface IMemoryNotesEditorProps {
  readonly notes: IManagedProjectNotes | null;
  readonly canEdit: boolean;
  readonly selectedScope: string;
  readonly startEditing?: boolean;
  readonly modal?: boolean;
  readonly onSaved: (next: IManagedProjectNotes) => void;
  readonly onReloaded: (next: IManagedProjectNotes | null) => void;
  readonly onEditingChange?: (editing: boolean) => void;
}

/** Displays Project Notes as safe Markdown and provides revision-checked editing. */
export function MemoryNotesEditor(props: IMemoryNotesEditorProps): ReactElement {
  const { notes, canEdit, selectedScope, startEditing = false, modal = false, onSaved, onReloaded, onEditingChange } = props;
  const readNotes = useServerActionCall(readNotesToken);
  const writeNotes = useServerActionCall(writeNotesToken);

  const [editing, setEditing] = useState(startEditing && canEdit);
  const [draft, setDraft] = useState(notes?.text ?? '');
  const [previewTab, setPreviewTab] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const [serverNotes, setServerNotes] = useState<IManagedProjectNotes | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startEditing && canEdit && !editing) {
      setDraft(notes?.text ?? '');
      setEditing(true);
      setPreviewTab(false);
      setConflicted(false);
      setServerNotes(null);
      setError(null);
    }
  }, [startEditing, canEdit, editing, notes?.text]);

  const setEditMode = (next: boolean): void => {
    setEditing(next);
    onEditingChange?.(next);
  };

  const beginEdit = (): void => {
    setDraft(notes?.text ?? '');
    setPreviewTab(false);
    setConflicted(false);
    setServerNotes(null);
    setError(null);
    setEditMode(true);
  };

  const cancelEdit = (): void => {
    setConflicted(false);
    setServerNotes(null);
    setError(null);
    setEditMode(false);
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const currentRev = notes?.rev ?? 0;
      const result = await writeNotes({
        target: notes?.target ?? null,
        ...(notes ? {} : { scopeId: selectedScope }),
        text: draft,
        rev: currentRev,
      });
      if (result.ok && result.rev !== undefined) {
        const updated: IManagedProjectNotes = {
          target: result.target,
          scopeId: notes?.scopeId ?? selectedScope,
          text: draft.trim(),
          rev: result.rev,
          at: new Date().toISOString(),
          by: notes?.by ?? null,
        };
        onSaved(updated);
        setConflicted(false);
        setServerNotes(null);
        setEditMode(false);
        return;
      }
      if (result.ok) {
        setConflicted(true);
        setError('Notes were saved without a new revision number. Reload the latest revision before editing again.');
        return;
      }
      if (result.code === 'CONFLICT') {
        setConflicted(true);
        return;
      }
      setError(result.message);
    } catch (caught: unknown) {
      if (MemoryModel.isConflictError(caught)) {
        setConflicted(true);
      } else {
        setError(MemoryModel.classifyError(caught).message);
      }
    } finally {
      setSaving(false);
    }
  };

  const reloadLatest = async (): Promise<void> => {
    setReloading(true);
    setError(null);
    try {
      const fresh = await readNotes({});
      onReloaded(fresh.notes);
      setServerNotes(fresh.notes);
      setConflicted(false);
    } catch (caught: unknown) {
      setError(MemoryModel.classifyError(caught).message);
    } finally {
      setReloading(false);
    }
  };

  const adoptServer = (): void => {
    setDraft(serverNotes?.text ?? '');
    setConflicted(false);
    setServerNotes(null);
    setError(null);
  };

  return (
    <article className={modal ? 'wb-modal-form' : 'wb-panel wb-memory__detail-card'}
             data-test-id="wb-memory-notes-detail">
      {modal ? null : (
        <div className="wb-memory__detail-head">
          <div>
            <span className="wb-pill wb-pill--on">Notes</span>
            <h2 className="wb-memory__detail-title">Project notes</h2>
            <p className="wb-panel__lead">
              Shared context loaded at the start of every assistant session for this project.
            </p>
          </div>
          {!editing ? (
            canEdit ? (
              <button type="button"
                      className="wb-button wb-button--main"
                      data-test-id="wb-memory-notes-edit"
                      onClick={beginEdit}>
                {notes?.text.trim() ? <EditPencilIcon /> : <PlusIcon />}
                <span>{notes?.text.trim() ? 'Edit notes' : 'Write notes'}</span>
              </button>
            ) : (
              <span className="wb-pill"
                    data-test-id="wb-memory-notes-readonly">Read-only</span>
            )
          ) : null}
        </div>
      )}
      <NotesMetadata notes={notes}
                     selectedScope={selectedScope} />
      {editing ? (
        <NotesEditForm draft={draft}
                       previewTab={previewTab}
                       shownText={notes?.text ?? ''}
                       conflicted={conflicted}
                       serverNotes={serverNotes}
                       saving={saving}
                       reloading={reloading}
                       error={error}
                       onDraft={setDraft}
                       onPreviewTab={setPreviewTab}
                       onCancel={cancelEdit}
                       onReload={() => void reloadLatest()}
                       onAdoptServer={adoptServer}
                       onDismissServer={() => setServerNotes(null)}
                       onSave={() => void save()} />
      ) : notes?.text.trim() ? (
        <div className="wb-memory__markdown-body">
          <SafeMarkdownView source={notes.text}
                            testId="wb-memory-notes-markdown" />
        </div>
      ) : (
        <div className="wb-empty"
             data-test-id="wb-memory-notes-empty">
          <p>No project notes yet. Write architecture decisions, brand voice, or guidelines the assistant should follow.</p>
        </div>
      )}
    </article>
  );
}
