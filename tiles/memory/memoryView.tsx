/**
 * @ui-surface workbench.memory — Project memory browser (Notes, Resources, Journal) and private Personal tab
 * @ui-case workbench.memory.browse-filter-markdown — Project memory lists Notes, Resources, and Journal with search, unified Select type filter, safe Markdown rendering, and metadata
 * @ui-case workbench.memory.notes-edit-and-conflict — Notes editor saves Markdown with revision check and recovers cleanly from 412 revision conflicts without losing the draft
 * @ui-case workbench.memory.personal-isolation — Personal tab displays only the signed-in user's conversations and never mixes them into shared project memory
 */
// Workbench Memory screen (`/workbench/memory`): Layer 3 UI over project & personal memory actions.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { IManagedProjectNotes, IProjectHomeMemory, IProjectResource } from '@mosetta/content';
import { useComponent, useRoute } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { useServerActionCall } from '@mosetta/react/server-action';
import { Modal, Select } from '@mosetta/ui';
import type { ISelectOption } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import '@mosetta/ui/select.css';
import '../content/workbenchPage.css';
import '../workbenchHome/workbenchAccess.css';
import { useHostDescription } from '../workbench/projectInfo';
import { useSelectedScope } from '../workbench/selectedScope';
import { WorkbenchAddress } from '../workbench/workbenchAddress';
import {
  linkResourceToken,
  readHomeMemoryToken,
  unlinkResourceToken,
} from './memoryCommon';
import type { TResourceLink } from './memoryCommon';
import { MemoryDetailPane } from './memoryDetailPane';
import { MemoryEmptyState, MemoryHeader, MemoryStateGuard, MemoryTabs, ProjectMemoryList } from './memoryListParts';
import { MEMORY_JOURNAL_LIMIT, MemoryModel } from './memoryModel';
import type { TMemoryTab, TProjectMemoryFilter } from './memoryModel';
import { MemoryNotesEditor } from './memoryNotesEditor';
import { MemoryPersonalPane } from './memoryPersonalPane';
import { MemoryResourceForm } from './memoryResourceForm';
import './memoryView.css';

type TProjectMemoryState
  = | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly memory: IProjectHomeMemory }
  | { readonly status: 'forbidden'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

function useProjectMemoryLoader(known: boolean, canRead: boolean | null, reloadNonce: number) {
  const readHomeMemory = useServerActionCall(readHomeMemoryToken);
  const [state, setState] = useState<TProjectMemoryState>({ status: 'loading' });

  useEffect(() => {
    if (!known) {
      setState({ status: 'loading' });
      return undefined;
    }
    if (canRead === false) {
      setState({
        status: 'forbidden',
        message: 'Project memory requires signing in with content.read access to this project.',
      });
      return undefined;
    }
    let alive = true;
    setState({ status: 'loading' });
    void readHomeMemory({ journalLimit: MEMORY_JOURNAL_LIMIT }).then(
      (memory) => {
        if (alive) setState({ status: 'ready', memory });
      },
      (caught: unknown) => {
        if (!alive) return;
        const classified = MemoryModel.classifyError(caught);
        setState({ status: classified.kind, message: classified.message });
      },
    );
    return () => {
      alive = false;
    };
  }, [known, canRead, readHomeMemory, reloadNonce]);

  return [state, setState] as const;
}

/** Main `/workbench/memory` view showing shared Project memory and isolated Personal memory. */
export function MemoryView(): ReactElement {
  const route = useRoute();
  const scopeClass = tileScopeClass(useComponent().reference);
  const pathname = route?.path ?? (typeof window === 'undefined' ? '/workbench/memory' : window.location.pathname);
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, pathname);
  const selectedScope = useSelectedScope();
  const { info, known } = useHostDescription();
  const linkResource = useServerActionCall(linkResourceToken);
  const unlinkResource = useServerActionCall(unlinkResourceToken);

  const canRead = MemoryModel.canReadProjectMemory(info);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [state, setState] = useProjectMemoryLoader(known, canRead, reloadNonce);

  const [activeTab, setActiveTab] = useState<TMemoryTab>('project');
  const [filter, setFilter] = useState<TProjectMemoryFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notesModalOpen, setNotesModalOpen] = useState(false);
  const [addingResource, setAddingResource] = useState<'repository' | 'site' | null>(null);
  const [mutating, setMutating] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const entries = useMemo(() => (
    state.status === 'ready' ? MemoryModel.buildProjectEntries(state.memory) : []
  ), [state]);

  const filtered = useMemo(
    () => MemoryModel.filterProjectEntries(entries, { filter, query }),
    [entries, filter, query],
  );

  const effectiveSelected = useMemo(() => {
    if (selectedId) {
      const match = filtered.find((e) => e.id === selectedId) ?? entries.find((e) => e.id === selectedId);
      if (match) return match;
    }
    return filtered[0] ?? null;
  }, [entries, filtered, selectedId]);

  const notes = state.status === 'ready' ? state.memory.notes : null;
  const noteScope = notes?.scopeId ?? selectedScope;
  const canEditNotes = MemoryModel.canEditNotes(info, noteScope) !== false;
  const repositories = info?.capabilities.repositories ?? null;

  const filterOptions: readonly ISelectOption[] = useMemo(() => {
    const notesCount = entries.filter((e) => e.kind === 'notes').length;
    const resourcesCount = entries.filter((e) => e.kind === 'resources').length;
    const journalCount = entries.filter((e) => e.kind === 'journal').length;
    return [
      { value: 'all', label: `All types (${entries.length})` },
      { value: 'notes', label: `Notes (${notesCount})` },
      { value: 'resources', label: `Resources (${resourcesCount})` },
      { value: 'journal', label: `Journal (${journalCount})` },
    ];
  }, [entries]);

  const handleNotesSaved = useCallback((updated: IManagedProjectNotes): void => {
    setState((prev) => (prev.status === 'ready' ? { status: 'ready', memory: { ...prev.memory, notes: updated } } : prev));
    setSelectedId('notes');
    setNotesModalOpen(false);
  }, [setState]);

  const handleNotesReloaded = useCallback((fresh: IManagedProjectNotes | null): void => {
    setState((prev) => (prev.status === 'ready' ? { status: 'ready', memory: { ...prev.memory, notes: fresh } } : prev));
  }, [setState]);

  const handleLinkResource = useCallback(async (link: TResourceLink): Promise<void> => {
    setMutating(true);
    setMutationError(null);
    try {
      const res = await linkResource({ scopeId: selectedScope, link });
      if (!res.ok) {
        setMutationError(res.message);
        return;
      }
      setAddingResource(null);
      setReloadNonce((n) => n + 1);
    } catch (caught: unknown) {
      setMutationError(MemoryModel.classifyError(caught).message);
    } finally {
      setMutating(false);
    }
  }, [linkResource, selectedScope]);

  const handleUnlinkResource = useCallback(async (resource: IProjectResource): Promise<void> => {
    setMutating(true);
    setMutationError(null);
    try {
      const res = await unlinkResource({ target: resource.target });
      if (!res.ok) {
        setMutationError(res.message);
        return;
      }
      setSelectedId(null);
      setReloadNonce((n) => n + 1);
    } catch (caught: unknown) {
      setMutationError(MemoryModel.classifyError(caught).message);
    } finally {
      setMutating(false);
    }
  }, [unlinkResource]);

  const openNotesModal = (): void => {
    setActiveTab('project');
    setAddingResource(null);
    setNotesModalOpen(true);
  };

  return (
    <div className="wb-page wb-access wb-memory"
         data-test-id="wb-memory-page">
      <MemoryHeader activeTab={activeTab}
                    totalCount={state.status === 'ready' ? entries.length : null}
                    hasNotes={Boolean(notes?.text.trim())}
                    canEditNotes={canEditNotes && state.status === 'ready'}
                    hasRepositories={Boolean(repositories)}
                    onWriteNotes={openNotesModal}
                    onAddResource={(kind) => {
                      setMutationError(null);
                      setAddingResource(kind);
                    }} />
      <MemoryTabs activeTab={activeTab}
                  projectCount={state.status === 'ready' ? entries.length : null}
                  onChange={(tab) => {
                    setActiveTab(tab);
                    setAddingResource(null);
                    setMutationError(null);
                  }} />
      {activeTab === 'personal' ? (
        <MemoryPersonalPane base={base}
                            signedIn={Boolean(info?.signedIn ?? !info)}
                            userLogin={info?.signedIn?.login ?? null} />
      ) : state.status !== 'ready' ? (
        <MemoryStateGuard status={state.status}
                          message={state.status === 'loading' ? undefined : state.message}
                          onRetry={() => setReloadNonce((n) => n + 1)} />
      ) : (
        <section className="wb-memory__project"
                 data-test-id="wb-memory-project-pane">
          {mutationError && !addingResource ? (
            <p className="wb-problem"
               data-test-id="wb-memory-mutation-error"
               role="alert">{mutationError}</p>
          ) : null}
          {entries.length === 0 ? (
            <MemoryEmptyState />
          ) : (
            <>
              <div className="wb-memory__toolbar">
                <input type="search"
                       className="wb-input wb-memory__search"
                       data-test-id="wb-memory-search"
                       aria-label="Search project memory"
                       placeholder="Search notes, resources, journal, scopes…"
                       value={query}
                       onChange={(event) => setQuery(event.target.value)} />
                <div className="wb-memory__filter-wrap">
                  <Select className="wb-input"
                          testId="wb-memory-type-filter"
                          ariaLabel="Filter memory by type"
                          value={filter}
                          options={filterOptions}
                          onChange={(value) => setFilter(value as TProjectMemoryFilter)} />
                </div>
              </div>
              <ProjectMemoryList entries={filtered}
                                 selectedId={effectiveSelected?.id ?? null}
                                 query={query}
                                 filter={filter}
                                 onSelect={(item) => setSelectedId(item.id)}
                                 onClearFilters={() => {
                                   setQuery('');
                                   setFilter('all');
                                 }} />
              {effectiveSelected ? (
                <div className="wb-memory__detail-open">
                  <MemoryDetailPane selected={effectiveSelected}
                                    notes={notes}
                                    forceNotesView={false}
                                    startEditingNotes={false}
                                    canEditNotes={canEditNotes}
                                    selectedScope={selectedScope}
                                    unlinking={mutating}
                                    onNotesSaved={handleNotesSaved}
                                    onNotesReloaded={handleNotesReloaded}
                                    onNotesEditingChange={() => undefined}
                                    onUnlinkResource={handleUnlinkResource} />
                </div>
              ) : null}
            </>
          )}
          <Modal open={addingResource !== null}
                 title={addingResource === 'repository' ? 'Link repository' : 'Link URL'}
                 description={addingResource === 'repository'
                   ? 'Connect a GitHub repository so teammates and the assistant can consult it.'
                   : 'Add a reference site or documentation URL so teammates and the assistant can consult it.'}
                 size="md"
                 scopeClassName={scopeClass}
                 testId="wb-memory-resource-modal"
                 closeDisabled={mutating}
                 onClose={() => {
                   if (!mutating) {
                     setAddingResource(null);
                     setMutationError(null);
                   }
                 }}>
            {mutationError ? (
              <p className="wb-problem"
                 data-test-id="wb-memory-mutation-error"
                 role="alert">{mutationError}</p>
            ) : null}
            {addingResource ? (
              <MemoryResourceForm mode={addingResource}
                                  repositories={repositories}
                                  resources={state.memory.resources}
                                  busy={mutating}
                                  modal
                                  onLink={handleLinkResource}
                                  onClose={() => {
                                    if (!mutating) {
                                      setAddingResource(null);
                                      setMutationError(null);
                                    }
                                  }} />
            ) : null}
          </Modal>
          <Modal open={notesModalOpen}
                 title={notes?.text.trim() ? 'Edit project notes' : 'Create project note'}
                 description="Shared Markdown context loaded at the start of every assistant session for this project."
                 size="md"
                 className="nc-dialog--lg wb-modal--wide"
                 scopeClassName={scopeClass}
                 testId="wb-memory-notes-modal"
                 onClose={() => setNotesModalOpen(false)}>
            <MemoryNotesEditor notes={notes}
                               canEdit={canEditNotes}
                               selectedScope={selectedScope}
                               startEditing
                               modal
                               onSaved={handleNotesSaved}
                               onReloaded={handleNotesReloaded}
                               onEditingChange={(isEditing) => {
                                 if (!isEditing) setNotesModalOpen(false);
                               }} />
          </Modal>
        </section>
      )}
    </div>
  );
}
