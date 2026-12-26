// Allowed redirect origins management section inside the Workbench Domains view.
// Owners can add/remove exact HTTPS origins or https://*.domain wildcards; other members view read-only.
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { ConfirmDialog, Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { PlusIcon, RefreshIcon, TrashIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import {
  fetchRedirectOrigins,
  isWildcardOriginRule,
  normalizeRedirectOriginRule,
  saveRedirectOrigins,
} from './redirectOriginsClient';
import type { IRedirectOriginsSnapshot } from './redirectOriginsClient';

type TOriginsState
  = | { readonly state: 'loading' }
    | { readonly state: 'unsupported' }
    | { readonly state: 'failed'; readonly message: string }
    | { readonly state: 'ready'; readonly data: IRedirectOriginsSnapshot };

interface IOriginRowProps {
  readonly origin: string;
  readonly canManage: boolean;
  readonly busy: boolean;
  readonly scopeClass?: string;
  readonly onRemove: () => Promise<boolean>;
}

function RedirectOriginRow({ origin, canManage, busy, scopeClass, onRemove }: IOriginRowProps): ReactElement {
  const [confirm, setConfirm] = useState(false);
  const wildcard = isWildcardOriginRule(origin);
  return (
    <tr data-test-id="workbench-redirect-origin-row"
        data-origin={origin}>
      <td>
        <code className="wb-domains__origin-code">{origin}</code>
      </td>
      <td>
        <span className={wildcard ? 'wb-chip' : 'wb-pill'}>
          {wildcard ? 'Wildcard' : 'Exact'}
        </span>
      </td>
      <td className="wb-data-table__col-actions">
        {canManage ? (
          <div className="wb-row-actions">
            <button className="wb-icon-btn wb-icon-btn--danger"
                    type="button"
                    aria-label={`Remove ${origin}`}
                    title={`Remove ${origin}`}
                    data-test-id="workbench-redirect-origin-remove"
                    disabled={busy}
                    onClick={() => setConfirm(true)}>
              <TrashIcon />
            </button>
          </div>
        ) : null}
        <ConfirmDialog open={confirm}
                       title={`Remove ${origin}?`}
                       description={`Remove ${origin} from allowed redirect origins? Server-side and client-side redirects to this origin will be blocked.`}
                       confirmLabel="Remove origin"
                       tone="danger"
                       busy={busy}
                       scopeClassName={scopeClass}
                       testId="workbench-redirect-origin-remove-dialog"
                       onConfirm={() => {
                         void onRemove().then((ok) => {
                           if (ok) setConfirm(false);
                         });
                       }}
                       onCancel={() => {
                         if (!busy) setConfirm(false);
                       }} />
      </td>
    </tr>
  );
}

function AddRedirectOriginForm({ busy, onAdd, onCancel }: {
  readonly busy: boolean;
  readonly onAdd: (normalized: string) => Promise<boolean>;
  readonly onCancel: () => void;
}): ReactElement {
  const [value, setValue] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const trimmed = value.trim();

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!trimmed || busy) return;
    const normalized = normalizeRedirectOriginRule(trimmed);
    if (!normalized) {
      setValidationError('Enter an exact HTTPS origin (e.g. https://login.example.com) or subdomain wildcard (e.g. https://*.clerk.accounts.dev).');
      return;
    }
    setValidationError(null);
    if (await onAdd(normalized)) setValue('');
  };

  return (
    <form className="wb-modal-form"
          onSubmit={(event) => void submit(event)}>
      {validationError ? <p className="wb-problem"
                            role="alert"
                            data-test-id="workbench-redirect-origin-validation">{validationError}</p> : null}
      <label className="wb-access__field">
        <span>Allowed origin</span>
        <input className="wb-input"
               data-test-id="workbench-redirect-origin-input"
               name="origin"
               value={value}
               disabled={busy}
               maxLength={253}
               placeholder="https://*.clerk.accounts.dev"
               autoComplete="off"
               spellCheck={false}
               onChange={(event) => {
                 setValue(event.target.value);
                 if (validationError) setValidationError(null);
               }} />
      </label>
      <p className="wb-note">
        HTTPS only. Supports exact origins or a leading subdomain wildcard with at least two domain labels. Paths, queries, and credentials are not allowed.
      </p>
      <div className="wb-form-footer">
        <span />
        <div className="wb-form-footer__primary">
          <button type="button"
                  className="wb-button"
                  disabled={busy}
                  onClick={onCancel}>Cancel</button>
          <button className="wb-button wb-button--main"
                  type="submit"
                  data-test-id="workbench-redirect-origin-submit"
                  disabled={busy || !trimmed}>
            <PlusIcon />
            <span>Add origin</span>
          </button>
        </div>
      </div>
    </form>
  );
}

export function RedirectOriginsSection({ scopeClass, fetchImpl = fetch }: {
  readonly scopeClass?: string;
  readonly fetchImpl?: typeof fetch;
}): ReactElement {
  const [load, setLoad] = useState<TOriginsState>({ state: 'loading' });
  const [revision, setRevision] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const updating = useRef(false);

  useEffect(() => {
    let alive = true;
    setLoad({ state: 'loading' });
    void fetchRedirectOrigins(fetchImpl).then(
      (result) => {
        if (!alive) return;
        if (!result.supported) setLoad({ state: 'unsupported' });
        else setLoad({ state: 'ready', data: result.snapshot });
      },
      (error: unknown) => {
        if (alive) setLoad({ state: 'failed', message: Errors.toError(error).message });
      },
    );
    return () => {
      alive = false;
    };
  }, [fetchImpl, revision]);

  async function persist(nextOrigins: readonly string[]): Promise<boolean> {
    if (updating.current) return false;
    updating.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const snapshot = await saveRedirectOrigins(nextOrigins, fetchImpl);
      setLoad({ state: 'ready', data: snapshot });
      return true;
    } catch (error) {
      setProblem(Errors.toError(error).message);
      return false;
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  const canManage = load.state === 'ready' && load.data.canManage;

  return (
    <section className="wb-domains__redirects"
             data-test-id="workbench-redirect-origins"
             aria-busy={busy || load.state === 'loading'}>
      <header className="wb-domains__section-header">
        <div>
          <h2 className="wb-domains__section-heading">Allowed redirect origins</h2>
          <p className="wb-note">
            External HTTPS origins permitted for SSR and client-side redirects (such as third-party auth or checkout providers). Same-origin, canonical host, and platform sign-in origins are always allowed.
          </p>
        </div>
        {canManage ? (
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="workbench-redirect-origin-add-open"
                  disabled={busy}
                  onClick={() => {
                    setProblem(null);
                    setAddOpen(true);
                  }}>
            <PlusIcon />
            <span>Add origin</span>
          </button>
        ) : null}
      </header>
      {problem && !addOpen ? <p className="wb-problem"
                                role="alert">{problem}</p> : null}
      {load.state === 'failed' ? (
        <div className="wb-problem wb-actions"
             role="alert">
          <span>{load.message}</span>
          <button type="button"
                  className="wb-button"
                  onClick={() => setRevision((v) => v + 1)}>
            <RefreshIcon />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
      {load.state === 'loading' ? (
        <WorkbenchSkeleton variant="table"
                           label="Loading allowed redirect origins" />
      ) : load.state === 'unsupported' ? (
        <p className="wb-note">This host does not manage external redirect origin allowlists.</p>
      ) : load.state === 'ready' ? (
        <>
          {load.data.origins.length > 0 ? (
            <div className="wb-table-wrap">
              <table className="wb-data-table wb-domains__table"
                     aria-label="Allowed redirect origins"
                     data-test-id="redirect-origins-table">
                <thead>
                  <tr>
                    <th>Origin</th>
                    <th style={{ width: '130px' }}>Type</th>
                    <th className="wb-data-table__col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {load.data.origins.map((origin) => (
                    <RedirectOriginRow key={origin}
                                       origin={origin}
                                       canManage={load.data.canManage}
                                       busy={busy}
                                       scopeClass={scopeClass}
                                       onRemove={() => persist(load.data.origins.filter((entry) => entry !== origin))} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-note"
               data-test-id="workbench-redirect-origins-empty">
              No external redirect origins configured yet.
            </p>
          )}
          {!load.data.canManage ? (
            <p className="wb-note"
               data-test-id="workbench-redirect-origins-readonly">
              Only project owners can add or remove allowed redirect origins.
            </p>
          ) : null}
        </>
      ) : null}
      <Modal open={addOpen}
             title="Add allowed redirect origin"
             description="Permit server-side and client-side redirects from this project to an external HTTPS origin or subdomain wildcard."
             size="md"
             scopeClassName={scopeClass}
             testId="workbench-redirect-origin-add-modal"
             closeDisabled={busy}
             onClose={() => {
               if (!busy) {
                 setAddOpen(false);
                 setProblem(null);
               }
             }}>
        {problem ? <p className="wb-problem"
                      role="alert">{problem}</p> : null}
        <AddRedirectOriginForm busy={busy}
                               onAdd={async (normalized) => {
                                 if (load.state !== 'ready') return false;
                                 const merged = [...new Set([...load.data.origins, normalized])];
                                 const ok = await persist(merged);
                                 if (ok) setAddOpen(false);
                                 return ok;
                               }}
                               onCancel={() => {
                                 if (!busy) {
                                   setAddOpen(false);
                                   setProblem(null);
                                 }
                               }} />
      </Modal>
    </section>
  );
}
