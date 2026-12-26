/**
 * @ui-surface workbench.domains — Site address and custom domain management
 * @ui-case workbench.domains.manage-and-read [browser] — Users with the management permission add, check DNS, and disconnect domains, while project members can view them
 * @ui-case workbench.domains.theme-and-layout [browser] — Domains fits the Workbench in both themes at 1440 and 900 pixels
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { useServerActionCall } from '@mosetta/react/server-action';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { ExternalLinkIcon, PlusIcon, RefreshIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { useHostDescription } from '../workbench/projectInfo';
import { AddDomainForm, DomainRow } from './domainRows';
import { RedirectOriginsSection } from './redirectOriginsSection';
import { addProjectDomainToken, listProjectDomainsToken, removeProjectDomainToken, verifyProjectDomainToken } from './domainsCommon';
import type { IDomainsSnapshot } from './domainsCommon';
import '../content/workbenchPage.css';
import '../workbenchHome/workbenchAccess.css';
import './domainsView.css';
import { HelpPoint } from '../content/helpPoint';

function vercelRewrites(origin: string): string {
  return JSON.stringify({
    trailingSlash: false,
    rewrites: [
      { source: '/blog', destination: `${origin}/blog` },
      { source: '/blog/:path*', destination: `${origin}/blog/:path*` },
      { source: '/:lang([a-z]{2})/blog', destination: `${origin}/:lang/blog` },
      { source: '/:lang([a-z]{2})/blog/:path*', destination: `${origin}/:lang/blog/:path*` },
      { source: '/blog-sitemap.xml', destination: `${origin}/sitemap.xml` },
    ],
  }, null, 2);
}

function VercelRewrites({ origin }: { readonly origin: string }): ReactElement {
  return (
    <details className="wb-domains__vercel wb-domains__records">
      <summary>Serve blog paths through Vercel</summary>
      <p className="wb-note">Add these rewrites to the Vercel project that serves your domain.</p>
      <textarea className="wb-input wb-domains__rewrites"
                aria-label="Vercel rewrite configuration"
                readOnly
                rows={12}
                spellCheck={false}
                value={vercelRewrites(origin)} />
    </details>
  );
}

type TDomainsState
  = | { readonly state: 'loading' }
    | { readonly state: 'failed'; readonly message: string }
    | { readonly state: 'ready'; readonly data: IDomainsSnapshot };

function useDomainsList(enabled: boolean) {
  const list = useServerActionCall(listProjectDomainsToken);
  const [load, setLoad] = useState<TDomainsState>({ state: 'loading' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    setLoad({ state: 'loading' });
    void list({}).then(
      (data) => {
        if (alive) setLoad({ state: 'ready', data });
      },
      (error: unknown) => {
        if (alive) setLoad({ state: 'failed', message: Errors.toError(error).message });
      },
    );
    return () => {
      alive = false;
    };
  }, [enabled, list, revision]);
  return { load, setLoad, retry: () => setRevision((value) => value + 1) };
}

export function DomainsView(): ReactElement {
  const { info, known } = useHostDescription();
  const scopeClass = tileScopeClass(useComponent().reference);
  const origin = info?.domainsOrigin ?? info?.publicOrigin ?? (typeof window === 'undefined' ? null : window.location.origin);
  const supportsCustom = Boolean(known && info?.domainsOrigin);
  const { load, setLoad, retry } = useDomainsList(supportsCustom);
  const add = useServerActionCall(addProjectDomainToken);
  const verify = useServerActionCall(verifyProjectDomainToken);
  const remove = useServerActionCall(removeProjectDomainToken);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; message: string } | null>(null);
  const updating = useRef(false);

  async function update<T extends IDomainsSnapshot>(call: () => Promise<T>): Promise<T | null> {
    if (updating.current) return null;
    updating.current = true;
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      const data = await call();
      setLoad({ state: 'ready', data });
      return data;
    } catch (error) {
      setProblem(Errors.toError(error).message);
      return null;
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  async function verifyDomain(id: string): Promise<void> {
    const result = await update(() => verify({ id }));
    if (result && !result.verified) setNotice({ id, message: result.reason ?? 'The DNS ownership record is still pending.' });
  }

  const canManage = supportsCustom && load.state === 'ready' && load.data.canManage;

  return (
    <section className="wb-page wb-access wb-domains"
             data-test-id="workbench-domains"
             aria-busy={busy || (supportsCustom && load.state === 'loading')}>
      <header className="wb-page__header">
        <div>
          <div className="wb-heading-row">
            <h1 className="wb-page__heading">Domains</h1>
            <HelpPoint topic="domains" />
          </div>
          <p className="wb-page__intro">Site address and custom hostnames routed to this project.</p>
        </div>
        {canManage ? (
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="workbench-domain-add-open"
                  onClick={() => {
                    setProblem(null);
                    setAddOpen(true);
                  }}>
            <PlusIcon />
            <span>Add domain</span>
          </button>
        ) : null}
      </header>
      <div className="wb-domains__body">
        {problem && !addOpen ? <p className="wb-problem"
                                  role="alert">{problem}</p> : null}
        {supportsCustom && load.state === 'failed' ? (
          <div className="wb-problem wb-actions"
               role="alert">
            <span>{load.message}</span>
            <button type="button"
                    className="wb-button"
                    onClick={retry}><RefreshIcon />Retry</button>
          </div>
        ) : null}
        {!known || (supportsCustom && load.state === 'loading') ? (
          <WorkbenchSkeleton variant="table"
                             label="Loading domains" />
        ) : (
          <>
            <div className="wb-table-wrap">
              <table className="wb-data-table wb-domains__table"
                     aria-label="Project domains"
                     data-test-id="domains-table">
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th style={{ width: '130px' }}>Type</th>
                    <th style={{ width: '170px' }}>Status</th>
                    <th className="wb-data-table__col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  <tr data-test-id="workbench-default-domain">
                    <td>
                      {origin ? (
                        <a className="wb-domains__link"
                           data-test-id="workbench-site-address"
                           href={origin}
                           target="_blank"
                           rel="noreferrer">{origin}</a>
                      ) : <span className="wb-note">Loading site address…</span>}
                    </td>
                    <td><span className="wb-pill">Default</span></td>
                    <td><span className="wb-pill wb-pill--on">Active</span></td>
                    <td className="wb-data-table__col-actions">
                      <div className="wb-row-actions">
                        {origin ? (
                          <a className="wb-icon-btn"
                             href={origin}
                             target="_blank"
                             rel="noreferrer"
                             aria-label="Open site address"
                             title="Open site">
                            <ExternalLinkIcon />
                          </a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {supportsCustom && load.state === 'ready' ? load.data.domains.map((item) => (
                    <DomainRow key={item.id}
                               item={item}
                               cnameTarget={load.data.cnameTarget}
                               canManage={load.data.canManage}
                               busy={busy}
                               scopeClass={scopeClass}
                               notice={notice?.id === item.id ? notice.message : undefined}
                               onVerify={() => void verifyDomain(item.id)}
                               onRemove={async () => Boolean(await update(() => remove({ id: item.id })))} />
                  )) : null}
                </tbody>
              </table>
            </div>
            {!supportsCustom ? (
              <p className="wb-note">This host does not manage custom domains.</p>
            ) : load.state === 'ready' ? (
              <>
                {!load.data.canManage ? (
                  <p className="wb-note">You need the Manage custom domains permission to change these settings.</p>
                ) : null}
                {load.data.domains.length === 0 ? (
                  <p className="wb-note">No custom domains connected yet.</p>
                ) : null}
              </>
            ) : null}
          </>
        )}
        <RedirectOriginsSection scopeClass={scopeClass} />
        {info?.domainsOrigin ? <VercelRewrites origin={info.domainsOrigin} /> : null}
      </div>
      <Modal open={addOpen}
             title="Add custom domain"
             description="Connect a hostname you own; we will generate the TXT and CNAME records to verify it."
             size="md"
             scopeClassName={scopeClass}
             testId="workbench-domain-add-modal"
             closeDisabled={busy}
             onClose={() => {
               if (!busy) {
                 setAddOpen(false);
                 setProblem(null);
               }
             }}>
        {problem ? <p className="wb-problem"
                      role="alert">{problem}</p> : null}
        <AddDomainForm busy={busy}
                       onAdd={async (domain) => {
                         const ok = Boolean(await update(() => add({ domain })));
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
