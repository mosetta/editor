// Header, visibility tabs, status guards, and shared project memory list subcomponents for `/workbench/memory`.
import type { ReactElement } from 'react';
import { ClearXIcon, EditPencilIcon, LinkChainIcon, PlusIcon, RefreshIcon, RepoBookIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { MemoryModel } from './memoryModel';
import type { IProjectMemoryItem, TMemoryTab, TProjectMemoryFilter } from './memoryModel';

export function MemoryStateGuard({ status, message, onRetry }: {
  readonly status: 'loading' | 'forbidden' | 'error';
  readonly message?: string;
  readonly onRetry: () => void;
}): ReactElement {
  if (status === 'loading') {
    return <WorkbenchSkeleton variant="table"
                              label="Loading project memory"
                              testId="wb-memory-loading" />;
  }
  if (status === 'forbidden') {
    return (
      <div className="wb-panel wb-memory__stub"
           data-test-id="wb-memory-forbidden"
           role="status">
        <h2 className="wb-panel__title">Project memory is restricted</h2>
        <p className="wb-panel__lead">{message}</p>
      </div>
    );
  }
  return (
    <div className="wb-panel wb-memory__stub"
         data-test-id="wb-memory-error"
         role="alert">
      <p className="wb-problem">{message}</p>
      <div className="wb-actions">
        <button type="button"
                className="wb-button"
                data-test-id="wb-memory-retry"
                onClick={onRetry}>
          <RefreshIcon />
          <span>Retry</span>
        </button>
      </div>
    </div>
  );
}

export function MemoryEmptyState(): ReactElement {
  return (
    <div className="wb-empty wb-empty--open"
         data-test-id="wb-memory-empty">
      <p>
        No project memory records yet. Use the actions above to create project notes or link a repository or web URL so the assistant starts with the right context.
      </p>
    </div>
  );
}

const KIND_LABELS: Readonly<Record<IProjectMemoryItem['kind'], string>> = {
  notes: 'Notes',
  resources: 'Resource',
  journal: 'Journal',
};

const KIND_PILL_CLASS: Readonly<Record<IProjectMemoryItem['kind'], string>> = {
  notes: 'wb-pill wb-pill--on',
  resources: 'wb-pill',
  journal: 'wb-pill wb-pill--warn',
};

export function MemoryHeader({ activeTab, totalCount, hasNotes, canEditNotes, hasRepositories, onWriteNotes, onAddResource }: {
  readonly activeTab: TMemoryTab;
  readonly totalCount: number | null;
  readonly hasNotes: boolean;
  readonly canEditNotes: boolean;
  readonly hasRepositories: boolean;
  readonly onWriteNotes: () => void;
  readonly onAddResource: (kind: 'repository' | 'site') => void;
}): ReactElement {
  return (
    <header className="wb-page__header wb-memory__header">
      <div>
        <h1 className="wb-page__heading"
            data-test-id="wb-memory-heading">
          {totalCount !== null && activeTab === 'project' ? `Memory\u00A0· ${totalCount}` : 'Memory'}
        </h1>
        <p className="wb-page__intro">
          Shared notes, linked repositories/sites, and activity journal used by the assistant — plus a separate Personal tab for your own conversations.
        </p>
      </div>
      {activeTab === 'project' && canEditNotes ? (
        <div className="wb-actions">
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="wb-memory-header-notes-btn"
                  onClick={onWriteNotes}>
            {hasNotes ? <EditPencilIcon /> : <PlusIcon />}
            <span>{hasNotes ? 'Edit notes' : 'Create note'}</span>
          </button>
          {hasRepositories ? (
            <button type="button"
                    className="wb-button"
                    data-test-id="wb-memory-link-repo-btn"
                    onClick={() => onAddResource('repository')}>
              <RepoBookIcon />
              <span>Link repository</span>
            </button>
          ) : null}
          <button type="button"
                  className="wb-button"
                  data-test-id="wb-memory-link-site-btn"
                  onClick={() => onAddResource('site')}>
            <LinkChainIcon />
            <span>Link URL</span>
          </button>
        </div>
      ) : null}
    </header>
  );
}

export function MemoryTabs({ activeTab, projectCount, onChange }: {
  readonly activeTab: TMemoryTab;
  readonly projectCount: number | null;
  readonly onChange: (tab: TMemoryTab) => void;
}): ReactElement {
  return (
    <div className="wb-memory__tabs"
         role="tablist"
         aria-label="Memory visibility scope">
      <button type="button"
              role="tab"
              aria-selected={activeTab === 'project'}
              className={`wb-memory__tab${activeTab === 'project' ? ' wb-memory__tab--active' : ''}`}
              data-test-id="wb-memory-tab-project"
              onClick={() => onChange('project')}>
        <span>Project memory</span>
        {projectCount !== null ? <span className="wb-memory__tab-count">{projectCount}</span> : null}
      </button>
      <button type="button"
              role="tab"
              aria-selected={activeTab === 'personal'}
              className={`wb-memory__tab${activeTab === 'personal' ? ' wb-memory__tab--active' : ''}`}
              data-test-id="wb-memory-tab-personal"
              onClick={() => onChange('personal')}>
        <span>Personal</span>
      </button>
    </div>
  );
}

export function ProjectMemoryList({ entries, selectedId, query, filter, onSelect, onClearFilters }: {
  readonly entries: readonly IProjectMemoryItem[];
  readonly selectedId: string | null;
  readonly query: string;
  readonly filter: TProjectMemoryFilter;
  readonly onSelect: (item: IProjectMemoryItem) => void;
  readonly onClearFilters: () => void;
}): ReactElement {
  if (entries.length === 0) {
    return (
      <div className="wb-empty wb-empty--open"
           data-test-id="wb-memory-no-match">
        <p>No project memory records match {query.trim() ? `“${query.trim()}”` : `the “${filter}” filter`}.</p>
        <button type="button"
                className="wb-button"
                data-test-id="wb-memory-clear-filters"
                onClick={onClearFilters}>
          <ClearXIcon />
          <span>Reset filters</span>
        </button>
      </div>
    );
  }
  return (
    <div className="wb-table-wrap">
      <table className="wb-data-table wb-memory__table"
             aria-label="Project memory entries"
             data-test-id="wb-memory-list">
        <thead>
          <tr>
            <th style={{ width: '115px' }}>Type</th>
            <th>Entry</th>
            <th style={{ width: '18%' }}>Source</th>
            <th style={{ width: '14%' }}>Scope</th>
            <th style={{ width: '14%' }}>Updated</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const active = entry.id === selectedId;
            return (
              <tr key={entry.id}
                  className={active ? 'wb-memory__row wb-memory__row--active' : 'wb-memory__row'}
                  data-test-id="wb-memory-item"
                  data-memory-kind={entry.kind}
                  data-memory-id={entry.id}
                  aria-selected={active || undefined}
                  onClick={() => onSelect(entry)}>
                <td>
                  <span className={KIND_PILL_CLASS[entry.kind]}>{KIND_LABELS[entry.kind]}</span>
                </td>
                <td>
                  <button type="button"
                          className="wb-table__title-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            onSelect(entry);
                          }}>{entry.title}</button>
                  {entry.excerpt ? (
                    <span className="wb-table__ellipsis wb-memory__row-excerpt"
                          title={entry.excerpt}>{entry.excerpt}</span>
                  ) : null}
                </td>
                <td>
                  <span className="wb-table__ellipsis"
                        title={entry.source}>{entry.source}</span>
                </td>
                <td>
                  <span className="wb-chip">{entry.scopeId}</span>
                </td>
                <td>
                  <span className="wb-memory__item-age">{MemoryModel.formatFreshness(entry.updatedAt)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
