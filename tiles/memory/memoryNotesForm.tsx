// Subcomponents for Project Notes metadata, 412 conflict notice, and Markdown write/preview form.
import type { ReactElement } from 'react';
import { NOTES_MAX } from '@mosetta/content';
import type { IManagedProjectNotes } from '@mosetta/content';
import { SafeMarkdownView } from '@mosetta/app-kit/markdown';
import '@mosetta/app-kit/markdown.css';
import { MemoryModel } from './memoryModel';

export function NotesMetadata({ notes, selectedScope }: {
  readonly notes: IManagedProjectNotes | null;
  readonly selectedScope: string;
}): ReactElement {
  return (
    <dl className="wb-memory__meta-grid"
        data-test-id="wb-memory-detail-meta">
      <div>
        <dt>Source</dt>
        <dd>{notes?.by ?? 'Project notes'}</dd>
      </div>
      <div>
        <dt>Scope</dt>
        <dd><span className="wb-chip">{notes?.scopeId ?? selectedScope}</span></dd>
      </div>
      <div>
        <dt>Updated</dt>
        <dd>{notes ? MemoryModel.formatExactTimestamp(notes.at) : 'Not created yet'}</dd>
      </div>
      <div>
        <dt>Format</dt>
        <dd>Markdown · {notes ? `rev ${notes.rev}` : 'new'}</dd>
      </div>
    </dl>
  );
}

function NotesConflictNotice({ conflicted, serverNotes, reloading, onReload, onAdoptServer, onDismissServer }: {
  readonly conflicted: boolean;
  readonly serverNotes: IManagedProjectNotes | null;
  readonly reloading: boolean;
  readonly onReload: () => void;
  readonly onAdoptServer: () => void;
  readonly onDismissServer: () => void;
}): ReactElement {
  return (
    <div className="wb-memory__conflict"
         data-test-id={conflicted ? 'wb-memory-notes-conflict' : 'wb-memory-notes-reloaded'}
         role="alert">
      <div className="wb-memory__conflict-head">
        <strong>{conflicted ? 'Revision conflict (412)' : 'Latest revision loaded'}</strong>
        <span>
          {conflicted
            ? 'Someone else saved newer notes. Reload the latest revision before saving — your draft is preserved below.'
            : 'Review the latest server revision below, merge any changes into your draft, and save again.'}
        </span>
      </div>
      {serverNotes ? (
        <div className="wb-memory__conflict-latest">
          <span className="wb-memory__conflict-label">
            Latest saved revision (rev {serverNotes.rev}{serverNotes.by ? ` · ${serverNotes.by}` : ''}):
          </span>
          <pre className="wb-memory__conflict-preview">{serverNotes.text || '(empty)'}</pre>
        </div>
      ) : null}
      <div className="wb-actions">
        {conflicted ? (
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="wb-memory-notes-reload"
                  disabled={reloading}
                  onClick={onReload}>
            {reloading ? 'Reloading…' : 'Reload latest revision'}
          </button>
        ) : null}
        {serverNotes ? (
          <button type="button"
                  className="wb-button"
                  data-test-id="wb-memory-notes-use-server"
                  onClick={onAdoptServer}>
            Replace draft with server version
          </button>
        ) : null}
        {!conflicted && serverNotes ? (
          <button type="button"
                  className="wb-button"
                  onClick={onDismissServer}>
            Dismiss notice
          </button>
        ) : null}
      </div>
    </div>
  );
}

export interface INotesEditFormProps {
  readonly draft: string;
  readonly previewTab: boolean;
  readonly shownText: string;
  readonly conflicted: boolean;
  readonly serverNotes: IManagedProjectNotes | null;
  readonly saving: boolean;
  readonly reloading: boolean;
  readonly error: string | null;
  readonly onDraft: (value: string) => void;
  readonly onPreviewTab: (preview: boolean) => void;
  readonly onCancel: () => void;
  readonly onReload: () => void;
  readonly onAdoptServer: () => void;
  readonly onDismissServer: () => void;
  readonly onSave: () => void;
}

export function NotesEditForm(props: INotesEditFormProps): ReactElement {
  const {
    draft, previewTab, shownText, conflicted, serverNotes, saving, reloading, error,
    onDraft, onPreviewTab, onCancel, onReload, onAdoptServer, onDismissServer, onSave,
  } = props;
  return (
    <div className={`wb-memory__editor${saving ? ' wb-busy' : ''}`}
         data-test-id="wb-memory-notes-editor"
         aria-busy={saving || undefined}>
      <div className="wb-memory__editor-tabs"
           role="tablist"
           aria-label="Notes editor mode">
        <button type="button"
                role="tab"
                aria-selected={!previewTab}
                className={`wb-memory__mode-tab${!previewTab ? ' wb-memory__mode-tab--active' : ''}`}
                data-test-id="wb-memory-notes-mode-write"
                onClick={() => onPreviewTab(false)}>
          Write
        </button>
        <button type="button"
                role="tab"
                aria-selected={previewTab}
                className={`wb-memory__mode-tab${previewTab ? ' wb-memory__mode-tab--active' : ''}`}
                data-test-id="wb-memory-notes-mode-preview"
                onClick={() => onPreviewTab(true)}>
          Preview
        </button>
        <span className="wb-memory__char-count">{draft.length} / {NOTES_MAX}</span>
      </div>
      {conflicted || serverNotes ? (
        <NotesConflictNotice conflicted={conflicted}
                             serverNotes={serverNotes}
                             reloading={reloading}
                             onReload={onReload}
                             onAdoptServer={onAdoptServer}
                             onDismissServer={onDismissServer} />
      ) : null}
      {error ? (
        <p className="wb-problem"
           data-test-id="wb-memory-notes-error"
           role="alert">{error}</p>
      ) : null}
      {previewTab ? (
        <div className="wb-memory__preview-box"
             data-test-id="wb-memory-notes-live-preview">
          {draft.trim() ? (
            <SafeMarkdownView source={draft} />
          ) : (
            <p className="wb-note">Nothing to preview yet.</p>
          )}
        </div>
      ) : (
        <textarea className="wb-input wb-memory__textarea"
                  data-test-id="wb-memory-notes-input"
                  rows={14}
                  maxLength={NOTES_MAX}
                  aria-label="Project notes in Markdown"
                  placeholder="# Project context&#10;&#10;- Brand voice, goals, and key decisions..."
                  value={draft}
                  onChange={(event) => onDraft(event.target.value)} />
      )}
      <div className="wb-form-footer">
        <span className="wb-note">Supports headings, lists, links, code blocks, and quotes. Raw HTML is rendered as text.</span>
        <div className="wb-form-footer__primary">
          <button type="button"
                  className="wb-button"
                  data-test-id="wb-memory-notes-cancel"
                  onClick={onCancel}>
            Cancel
          </button>
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="wb-memory-notes-save"
                  disabled={saving || conflicted || draft.trim() === shownText.trim()}
                  onClick={onSave}>
            {saving ? 'Saving…' : 'Save notes'}
          </button>
        </div>
      </div>
    </div>
  );
}
