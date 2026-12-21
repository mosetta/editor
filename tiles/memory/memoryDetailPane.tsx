// Detail pane for selected shared project memory items (Notes, Resources, Journal).
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { IManagedProjectNotes, IProjectJournalEntry, IProjectResource } from '@mosetta/content';
import { SafeMarkdown, SafeMarkdownView } from '@mosetta/app-kit/markdown';
import '@mosetta/app-kit/markdown.css';
import { TrashIcon } from '../content/workbenchIcons';
import { RepositoryIcon, SiteIcon } from '../workbenchHome/repositoryPicker';
import { MemoryNotesEditor } from './memoryNotesEditor';
import { MemoryModel } from './memoryModel';
import type { IProjectMemoryItem } from './memoryModel';

function ResourceDetail({ resource, unlinking, onUnlink }: {
  readonly resource: IProjectResource;
  readonly unlinking: boolean;
  readonly onUnlink: (resource: IProjectResource) => Promise<void>;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const safeHref = SafeMarkdown.sanitizeHref(resource.href);
  const format = resource.kind === 'github' ? 'GitHub repository' : 'Web link';
  return (
    <article className="wb-panel wb-memory__detail-card"
             data-test-id="wb-memory-resource-detail"
             data-resource-id={resource.id}>
      <div className="wb-memory__detail-head">
        <div>
          <span className="wb-pill">Resource</span>
          <h2 className="wb-memory__detail-title wb-memory__detail-title--icon">
            <span className="wb-memory__resource-icon"
                  aria-hidden="true">{resource.kind === 'github' ? RepositoryIcon : SiteIcon}</span>
            <span>{resource.title}</span>
          </h2>
          <p className="wb-panel__lead">
            {resource.kind === 'github'
              ? 'Linked GitHub repository that the assistant can consult for code and structure.'
              : 'Linked external web address that the assistant knows about for this project.'}
          </p>
        </div>
        {resource.removable ? (
          <div className="wb-actions">
            {confirming ? (
              <>
                <button type="button"
                        className="wb-button wb-button--danger"
                        data-test-id="wb-memory-resource-unlink-confirm"
                        disabled={unlinking}
                        onClick={() => void onUnlink(resource).then(() => setConfirming(false))}>
                  <TrashIcon />
                  <span>{unlinking ? 'Unlinking…' : 'Confirm unlink'}</span>
                </button>
                <button type="button"
                        className="wb-button"
                        disabled={unlinking}
                        onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button"
                      className="wb-button wb-button--danger-muted"
                      data-test-id="wb-memory-resource-unlink"
                      onClick={() => setConfirming(true)}>
                <TrashIcon />
                <span>Unlink</span>
              </button>
            )}
          </div>
        ) : null}
      </div>
      <dl className="wb-memory__meta-grid"
          data-test-id="wb-memory-detail-meta">
        <div>
          <dt>Source</dt>
          <dd>{resource.addedBy.login} ({resource.addedBy.via})</dd>
        </div>
        <div>
          <dt>Scope</dt>
          <dd><span className="wb-chip">{resource.scopeId}</span></dd>
        </div>
        <div>
          <dt>Added</dt>
          <dd>{MemoryModel.formatExactTimestamp(resource.addedAt)}</dd>
        </div>
        <div>
          <dt>Format</dt>
          <dd>{format}</dd>
        </div>
      </dl>
      <div className="wb-memory__resource-url-box">
        <span className="wb-note">Address</span>
        {safeHref ? (
          <a className="nc-md__link wb-memory__resource-link"
             data-test-id="wb-memory-resource-href"
             href={safeHref}
             target="_blank"
             rel="noopener noreferrer">
            {safeHref}
          </a>
        ) : (
          <span className="wb-memory__resource-link"
                data-test-id="wb-memory-resource-href">{resource.href}</span>
        )}
      </div>
    </article>
  );
}

function JournalDetail({ entry }: { readonly entry: IProjectJournalEntry }): ReactElement {
  const source = entry.source === 'assistant'
    ? `Assistant for ${entry.by.login}`
    : `${entry.by.login} (editor)`;
  return (
    <article className="wb-panel wb-memory__detail-card"
             data-test-id="wb-memory-journal-detail">
      <div className="wb-memory__detail-head">
        <div>
          <span className="wb-pill wb-pill--warn">Journal</span>
          <h2 className="wb-memory__detail-title">{entry.action}</h2>
          <p className="wb-panel__lead">
            Recorded site activity visible to teammates and the assistant in this scope.
          </p>
        </div>
      </div>
      <dl className="wb-memory__meta-grid"
          data-test-id="wb-memory-detail-meta">
        <div>
          <dt>Source</dt>
          <dd>{source}</dd>
        </div>
        <div>
          <dt>Scope</dt>
          <dd><span className="wb-chip">{entry.scopeId}</span></dd>
        </div>
        <div>
          <dt>Recorded</dt>
          <dd>{MemoryModel.formatExactTimestamp(entry.at)} ({MemoryModel.formatFreshness(entry.at)})</dd>
        </div>
        <div>
          <dt>Format</dt>
          <dd>Journal log</dd>
        </div>
      </dl>
      <div className="wb-memory__markdown-body">
        <SafeMarkdownView source={entry.summary}
                          testId="wb-memory-journal-markdown" />
      </div>
    </article>
  );
}

export interface IMemoryDetailPaneProps {
  readonly selected: IProjectMemoryItem | null;
  readonly notes: IManagedProjectNotes | null;
  readonly forceNotesView: boolean;
  readonly startEditingNotes: boolean;
  readonly canEditNotes: boolean;
  readonly selectedScope: string;
  readonly unlinking: boolean;
  readonly onNotesSaved: (next: IManagedProjectNotes) => void;
  readonly onNotesReloaded: (next: IManagedProjectNotes | null) => void;
  readonly onNotesEditingChange: (editing: boolean) => void;
  readonly onUnlinkResource: (resource: IProjectResource) => Promise<void>;
}

/** Renders the selected shared memory record with safe Markdown and metadata. */
export function MemoryDetailPane(props: IMemoryDetailPaneProps): ReactElement {
  const {
    selected,
    notes,
    forceNotesView,
    startEditingNotes,
    canEditNotes,
    selectedScope,
    unlinking,
    onNotesSaved,
    onNotesReloaded,
    onNotesEditingChange,
    onUnlinkResource,
  } = props;

  if (forceNotesView || selected?.kind === 'notes') {
    return (
      <MemoryNotesEditor notes={notes}
                         canEdit={canEditNotes}
                         selectedScope={selectedScope}
                         startEditing={startEditingNotes}
                         onSaved={onNotesSaved}
                         onReloaded={onNotesReloaded}
                         onEditingChange={onNotesEditingChange} />
    );
  }
  if (selected?.kind === 'resources' && selected.resource) {
    return (
      <ResourceDetail resource={selected.resource}
                      unlinking={unlinking}
                      onUnlink={onUnlinkResource} />
    );
  }
  if (selected?.kind === 'journal' && selected.journal) {
    return <JournalDetail entry={selected.journal} />;
  }
  return (
    <div className="wb-panel wb-memory__detail-card"
         data-test-id="wb-memory-detail-placeholder">
      <h2 className="wb-panel__title">Select a memory entry</h2>
      <p className="wb-panel__lead">
        Pick a note, linked resource, or journal entry from the list to read its details and source.
      </p>
    </div>
  );
}
