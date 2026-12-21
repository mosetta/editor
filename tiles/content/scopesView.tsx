/**
 * @ui-surface workbench.scopes — Access scopes list, creation, and rename
 * @ui-case workbench.scopes.create-rename-and-move [browser] — Owner creates and renames a scope and moves pages into it
 */
// Scopes list view and scope detail page entry point.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { useComponent, useRoute } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { windowEvents } from '@mosetta/runtime/dom';
import { ConfirmDialog, Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { NEW_ITEM, WorkbenchAddress } from '../workbench/workbenchAddress';
import '../workbenchHome/workbenchAccess.css';
import { SCOPES_CHANGED, ScopePicker, useScopes } from './scopePicker';
import { ScopeModalBody, ScopePageView } from './scopesPage';
import type { IScopeShown } from './scopesRepository';
import { PlusIcon, RefreshIcon, SettingsGearIcon, TrashIcon } from './workbenchIcons';
import { WorkbenchSkeleton } from './workbenchSkeleton';
import './workbenchPage.css';
import { HelpPoint } from './helpPoint';

export { ScopePicker };

function deleteDisabledReason(scope: IScopeShown): string | null {
  if (scope.id === 'common') return 'The default Common scope cannot be deleted.';
  if (!scope.manage) return 'You do not have permission to delete this scope.';
  if (scope.resourceCount > 0) {
    return `Cannot delete: ${scope.resourceCount}\u00A0${scope.resourceCount === 1 ? 'resource is' : 'resources are'} still in this scope.`;
  }
  return null;
}

function useScopeBase(): string {
  const route = useRoute();
  return WorkbenchAddress.basePathOf(route?.pattern ?? null, route?.path ?? (typeof window === 'undefined' ? '/workbench' : window.location.pathname));
}

function scopesHref(base: string, id?: string): string {
  return WorkbenchAddress.pathOfView(base, id ? { view: 'scopes', scopeId: id } : { view: 'scopes' }).pathname;
}

function ScopesTable({ scopes, onEdit, onAskDelete }: {
  scopes: readonly IScopeShown[];
  onEdit: (scope: IScopeShown) => void;
  onAskDelete: (scope: IScopeShown) => void;
}): ReactElement {
  return (
    <div className="wb-table-wrap">
      <table className="wb-data-table"
             data-test-id="scopes-table">
        <thead>
          <tr>
            <th style={{ width: '32%' }}>Scope</th>
            <th>Description</th>
            <th className="wb-data-table__col-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          {scopes.map((scope) => {
            const blocked = deleteDisabledReason(scope);
            return (
              <tr key={scope.id}
                  data-test-id="scope-row"
                  data-scope-id={scope.id}>
                <td>
                  <div className="wb-table__primary">
                    <button type="button"
                            className="wb-table__title-btn"
                            onClick={() => onEdit(scope)}>{scope.title}</button>
                    {scope.id === 'common' ? <span className="wb-pill">Default</span> : null}
                  </div>
                </td>
                <td>
                  <span className="wb-table__ellipsis"
                        title={scope.description || undefined}>{scope.description || '—'}</span>
                </td>
                <td className="wb-data-table__col-actions">
                  <div className="wb-row-actions">
                    <button type="button"
                            className="wb-icon-btn"
                            aria-label={`${scope.manage ? 'Settings' : 'Details'} for ${scope.title}`}
                            title={scope.manage ? 'Settings' : 'Details'}
                            data-test-id="scope-settings"
                            onClick={() => onEdit(scope)}>
                      <SettingsGearIcon />
                    </button>
                    <button type="button"
                            className="wb-icon-btn wb-icon-btn--danger"
                            aria-label={`Delete ${scope.title}`}
                            title={blocked ?? `Delete ${scope.title}`}
                            disabled={Boolean(blocked)}
                            data-test-id="scope-delete"
                            onClick={() => onAskDelete(scope)}>
                      <TrashIcon />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Scope definitions as a compact aligned table; creating and editing opens a modal over the table. */
export function ScopesView(): ReactElement {
  const base = useScopeBase();
  const state = useScopes();
  const { path, data, repository, problem, reload } = state;
  const scopeClass = tileScopeClass(useComponent().reference);
  const [modalScopeId, setModalScopeId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<IScopeShown | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const confirmDelete = async (): Promise<void> => {
    if (!confirmTarget || !path || !data || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await repository.remove(path, data.revision, { scopeId: confirmTarget.id, scopeRevision: confirmTarget.revision });
      setConfirmTarget(null);
      await reload();
      windowEvents.emit(SCOPES_CHANGED, undefined);
    } catch (caught: unknown) {
      setDeleteError(Errors.toError(caught).message);
    } finally {
      setDeleting(false);
    }
  };

  const editingScope = modalScopeId && modalScopeId !== NEW_ITEM
    ? data?.scopes.find((one) => one.id === modalScopeId)
    : undefined;

  return (
    <section className="wb-page wb-access"
             data-test-id="workbench-scopes">
      <header className="wb-page__header">
        <div>
          <div className="wb-heading-row">
            <h1 className="wb-page__heading">Scopes</h1>
            <HelpPoint topic="scopes" />
          </div>
          <p className="wb-page__intro">Group resources and give roles access to each group.</p>
        </div>
        {data?.create ? (
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="scope-create"
                  onClick={() => setModalScopeId(NEW_ITEM)}>
            <PlusIcon />
            <span>Create scope</span>
          </button>
        ) : null}
      </header>
      {problem ? (
        <div className="wb-problem wb-actions"
             role="alert">
          <span>{problem}</span>
          <button type="button"
                  className="wb-button"
                  onClick={() => void reload().catch(() => undefined)}><RefreshIcon />Reload</button>
        </div>
      ) : null}
      {!data && !problem ? (
        <WorkbenchSkeleton variant="table"
                           label="Loading scopes" />
      ) : null}
      {data?.scopes.length ? (
        <ScopesTable scopes={data.scopes}
                     onEdit={(scope) => setModalScopeId(scope.id)}
                     onAskDelete={(scope) => {
                       setDeleteError(null);
                       setConfirmTarget(scope);
                     }} />
      ) : data ? <div className="wb-empty wb-empty--open"><p>No scopes available.</p></div> : null}
      <Modal open={modalScopeId !== null}
             title={modalScopeId === NEW_ITEM ? 'Create scope' : editingScope?.title ?? 'Scope settings'}
             description="Roles control access to the resources in this scope."
             size="md"
             scopeClassName={scopeClass}
             testId="scope-editor-modal"
             onClose={() => setModalScopeId(null)}>
        {modalScopeId ? (
          <ScopeModalBody key={modalScopeId}
                          id={modalScopeId}
                          base={base}
                          state={state}
                          scopesHref={scopesHref}
                          onClose={() => setModalScopeId(null)} />
        ) : null}
      </Modal>
      <ConfirmDialog open={Boolean(confirmTarget)}
                     title={confirmTarget ? `Delete ${confirmTarget.title}?` : 'Delete scope?'}
                     description="This empty scope will be removed permanently. Roles referencing this scope must be updated first."
                     confirmLabel="Delete scope"
                     tone="danger"
                     busy={deleting}
                     error={deleteError}
                     scopeClassName={scopeClass}
                     testId="scope-delete-dialog"
                     onConfirm={() => void confirmDelete()}
                     onCancel={() => {
                       if (!deleting) {
                         setConfirmTarget(null);
                         setDeleteError(null);
                       }
                     }} />
    </section>
  );
}

export function ScopePage({ id }: { id: string }): ReactElement {
  const base = useScopeBase();
  const state = useScopes();
  return (
    <ScopePageView id={id}
                   base={base}
                   state={state}
                   scopesHref={scopesHref} />
  );
}
