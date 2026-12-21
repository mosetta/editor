/**
 * @ui-surface workbench.api — Project API addresses, MCP connector form, and new address creation
 * @ui-case workbench.api.mcp-and-new-address [browser] — API tab opens MCP connector form and New address creation screen
 */
// THE SITE'S ADDRESSES — its API (`/workbench/api`): routes of the site answered by a palette's
// handler or action instead of a page. Cards list every address; detail and creation views open on
// their own pages (`/workbench/api/<name>` and `/workbench/api/new`).
import { useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { IPageDoc } from '@mosetta/content';
import { Link, useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { NEW_ITEM } from '../workbench/workbenchAddress';
import './apiView.css';
import './workbenchPage.css';
import '../workbenchHome/workbenchAccess.css';
import { NewAddress } from './apiAddressCreate';
import type { IInstallTarget } from './apiAddressCreate';
import { Address } from './apiAddressEdit';
import {
  ApiOffersModel,
  INSTALL_AS_PARAM,
  INSTALL_PARAM,
  useAddressEntries,
  useCatalogCtx,
  useContentCall,
  useSiteOffers,
  useWorkbenchNavigate,
} from './apiClient';
import type { IAddressListed, ICatalogCtx, IOffered } from './apiClient';
import { loadPageToken } from './contentCommon';
import { HelpPoint } from './helpPoint';
import { PlusIcon, SettingsGearIcon } from './workbenchIcons';
import { WorkbenchSkeleton } from './workbenchSkeleton';

function addressRowSummary(doc: IPageDoc | null, offers: readonly IOffered[], live: number | null): {
  readonly description: string;
  readonly handler: string;
} {
  if (!doc) {
    return {
      description: live ? 'Reading what answers it…' : 'Nothing answers it until it is published.',
      handler: '—',
    };
  }
  const offered = ApiOffersModel.offeredFor(doc, offers);
  const parts = ApiOffersModel.moduleParts(doc.reference);
  const named = doc.endpoint?.kind === 'action' ? doc.endpoint.action : doc.endpoint?.handler ?? '';
  const description = offered
    ? `${offered.title}${offered.description ? ` — ${offered.description}` : ''}`
    : `${parts.name}.${named} — no longer among the site's palettes`;
  const handler = `${parts.palette} · ${parts.name}.${named}`;
  return { description, handler };
}

/** One address as a DataTable row; clicking opens its settings modal over the table. */
function AddressTableRow({ listed, offers, onEdit }: {
  listed: IAddressListed;
  offers: readonly IOffered[];
  onEdit: (listed: IAddressListed) => void;
}): ReactElement {
  const call = useContentCall();
  const [doc, setDoc] = useState<IPageDoc | null>(null);
  useEffect(() => {
    if (!listed.live) return undefined;
    let live = true;
    call<{ page: { doc: IPageDoc } }>(loadPageToken.actionName, { name: listed.name })
      .then(({ page }) => live && setDoc(page.doc))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [listed.name, listed.live]);
  const summary = addressRowSummary(doc, offers, listed.live);
  return (
    <tr data-test-id="api-item"
        data-address={listed.name}>
      <td>
        <button type="button"
                className="wb-table__title-btn wb-table__title-btn--mono"
                onClick={() => onEdit(listed)}>{listed.route ?? listed.name}</button>
      </td>
      <td>
        <span className={`wb-pill${listed.live ? ' wb-pill--on' : ''}`}>
          {listed.live ? 'Live' : 'Not published'}
        </span>
      </td>
      <td>
        <span className="wb-table__ellipsis"
              title={summary.description}>{summary.description}</span>
      </td>
      <td>
        <span className="wb-chip"
              title={summary.handler}>{summary.handler}</span>
      </td>
      <td className="wb-data-table__col-actions">
        <div className="wb-row-actions">
          <button type="button"
                  className="wb-icon-btn"
                  aria-label={`Edit ${listed.route ?? listed.name}`}
                  title="Edit address"
                  data-test-id="api-item-edit"
                  onClick={() => onEdit(listed)}>
            <SettingsGearIcon />
          </button>
        </div>
      </td>
    </tr>
  );
}

export function ApiView(): ReactElement {
  const offers = useSiteOffers();
  const catalog = useCatalogCtx();
  const scopeClass = tileScopeClass(useComponent().reference);
  const [round, setRound] = useState(0);
  const { entries, failed } = useAddressEntries(round);
  const [creating, setCreating] = useState(false);
  const [editingName, setEditingName] = useState<string | null>(null);
  const addresses = useMemo(() => (entries ? ApiOffersModel.listedOf(entries) : []), [entries]);
  const offered = useMemo(() => ApiOffersModel.offeredOf(offers.modules ?? []), [offers.modules]);
  const taken = useMemo(() => new Set([NEW_ITEM, ...(entries ?? []).map((e) => e.name)]), [entries]);
  const editingListed = editingName ? addresses.find((a) => a.name === editingName) ?? null : null;
  const loading = entries === null || offers.modules === null;

  return (
    <section className="wb-page wb-access"
             data-test-id="api-view">
      <header className="wb-page__header">
        <div>
          <div className="wb-heading-row">
            <h1 className="wb-page__heading">API</h1>
            <HelpPoint topic="mcp" />
          </div>
          <p className="wb-page__intro">Addresses of the site that answer with its code instead of a page: a connector for assistants (MCP), a webhook, a feed. Each is published like a page and lives at its own route.</p>
        </div>
        <button type="button"
                className="wb-button wb-button--main"
                data-test-id="api-new-open"
                onClick={() => setCreating(true)}>
          <PlusIcon />
          <span>New address</span>
        </button>
      </header>
      {failed || offers.failed ? <p className="wb-problem"
                                    role="alert">{`Could not read the site's addresses: ${failed ?? offers.failed}`}</p> : null}
      {loading && !failed && !offers.failed ? (
        <WorkbenchSkeleton variant="table"
                           label="Reading the site's addresses" />
      ) : null}
      {!loading ? (
        addresses.length ? (
          <div className="wb-table-wrap">
            <table className="wb-data-table"
                   aria-label="Site API addresses"
                   data-test-id="api-list">
              <thead>
                <tr>
                  <th style={{ width: '20%' }}>Route</th>
                  <th style={{ width: '130px' }}>Status</th>
                  <th>Description</th>
                  <th style={{ width: '24%' }}>Handler</th>
                  <th className="wb-data-table__col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {addresses.map((a) => (
                  <AddressTableRow key={a.name}
                                   listed={a}
                                   offers={offered}
                                   onEdit={(item) => setEditingName(item.name)} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="wb-empty wb-empty--open"
               data-test-id="api-list">
            <p>No addresses yet. An address is a route of the site answered by a handler one of its palettes offers — a connector for assistants, a webhook.</p>
            <button type="button"
                    className="wb-button wb-button--main"
                    onClick={() => setCreating(true)}>
              <PlusIcon />
              <span>Create the first one</span>
            </button>
          </div>
        )
      ) : null}
      <Modal open={creating}
             title="New API address"
             description="Expose a palette handler or action at a route on this site."
             size="md"
             className="wb-modal--wide"
             scopeClassName={scopeClass}
             testId="api-new-modal"
             onClose={() => setCreating(false)}>
        {catalog ? (
          <NewAddress offers={offered}
                      catalog={catalog}
                      taken={taken}
                      install={null}
                      modal
                      onCreated={(created) => {
                        setCreating(false);
                        setRound((n) => n + 1);
                        setEditingName(created);
                      }}
                      onCancel={() => setCreating(false)} />
        ) : <WorkbenchSkeleton variant="form" label="Loading catalog" />}
      </Modal>
      <Modal open={Boolean(editingListed)}
             title={editingListed?.route ?? editingName ?? 'API address'}
             size="md"
             className="wb-modal--wide"
             scopeClassName={scopeClass}
             testId="api-editor-modal"
             onClose={() => setEditingName(null)}>
        {editingListed && catalog ? (
          <Address key={editingListed.name}
                   listed={editingListed}
                   offers={offered}
                   catalog={catalog}
                   modal
                   onChanged={() => setRound((n) => n + 1)}
                   onDeleted={() => {
                     setEditingName(null);
                     setRound((n) => n + 1);
                   }} />
        ) : <WorkbenchSkeleton variant="form" label="Loading address" />}
      </Modal>
    </section>
  );
}

function readInstallTarget(): IInstallTarget | null {
  const raw = ApiOffersModel.readParam(INSTALL_PARAM) ?? '';
  const slash = raw.lastIndexOf('/');
  const module = slash > 0 ? raw.slice(0, slash) : '';
  const asked = slash > 0 ? raw.slice(slash + 1) : '';
  const as = ApiOffersModel.readParam(INSTALL_AS_PARAM);
  return module && asked && (as === 'handler' || as === 'action') ? { module, name: asked, as } : null;
}

function AddressPageBody({ name, offered, catalog, taken, install, listed, onCreated, onCancel, onChanged, onDeleted }: {
  name: string;
  offered: readonly IOffered[];
  catalog: ICatalogCtx;
  taken: ReadonlySet<string>;
  install: IInstallTarget | null;
  listed: IAddressListed | null;
  onCreated: (created: string) => void;
  onCancel: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}): ReactElement {
  if (name === NEW_ITEM) {
    return (
      <NewAddress key={`${install?.module ?? ''}/${install?.name ?? ''}`}
                  offers={offered}
                  catalog={catalog}
                  taken={taken}
                  install={install}
                  onCreated={onCreated}
                  onCancel={onCancel} />
    );
  }
  if (listed) {
    return (
      <Address key={listed.name}
               listed={listed}
               offers={offered}
               catalog={catalog}
               onChanged={onChanged}
               onDeleted={onDeleted} />
    );
  }
  return (
    <p className="wb-note"
       data-test-id="api-missing">{`The site has no address called “${name}”.`}</p>
  );
}

/** one address on a page of its own — its settings to change — or a new one (NEW_ITEM) */
export function ApiAddressPage({ name }: { name: string }): ReactElement {
  const offers = useSiteOffers();
  const catalog = useCatalogCtx();
  const go = useWorkbenchNavigate();
  const [round, setRound] = useState(0);
  const { entries, failed } = useAddressEntries(round);
  const [install] = useState<IInstallTarget | null>(readInstallTarget);
  const listed = entries ? ApiOffersModel.listedOf(entries).find((a) => a.name === name) ?? null : null;
  const taken = useMemo(() => new Set([NEW_ITEM, ...(entries ?? []).map((e) => e.name)]), [entries]);
  const offered = useMemo(() => ApiOffersModel.offeredOf(offers.modules ?? []), [offers.modules]);
  const loading = entries === null || offers.modules === null || catalog === null;
  const problem = failed ?? offers.failed;
  return (
    <div className="wb-page wb-page--narrow"
         data-test-id="api-page">
      <Link className="wb-back"
            data-test-id="api-back"
            href={ApiOffersModel.apiHref()}>All addresses</Link>
      {problem ? <p className="wb-problem">{`Could not read the site's addresses: ${problem}`}</p> : null}
      {loading && !problem ? <p className="wb-note">Reading the address…</p> : null}
      {!loading && catalog ? (
        <AddressPageBody name={name}
                         offered={offered}
                         catalog={catalog}
                         taken={taken}
                         install={install}
                         listed={listed}
                         onCreated={(created) => go(ApiOffersModel.apiHref(created), true)}
                         onCancel={() => go(ApiOffersModel.apiHref())}
                         onChanged={() => setRound((n) => n + 1)}
                         onDeleted={() => go(ApiOffersModel.apiHref(), true)} />
      ) : null}
    </div>
  );
}

/**
 * What a palette's server code offers the site — its handlers and its tools — shown in the
 * palette's page with a way to put each to use: Install takes it to the site's API.
 */
export function PaletteOffers({ namespace }: { namespace: string }): ReactElement | null {
  const { modules } = useSiteOffers();
  const own = (modules ?? []).filter((m) => ApiOffersModel.moduleParts(m.module).palette === namespace);
  const handlers = own.flatMap((m) => m.handlers.map((handler) => ({ module: m.module, handler })));
  const tools = own.flatMap((m) => m.actions.filter((a) => a.tool).map((action) => ({ module: m.module, action })));
  const atAddresses = own.flatMap((m) => m.actions.filter((a) => a.address).map((action) => ({ module: m.module, action })));
  if (!handlers.length && !tools.length && !atAddresses.length) return null;
  return (
    <section className="api-offers"
             data-test-id="palette-offers">
      <h2 className="api-offers__title">Server code</h2>
      <p className="api-offers__lead">What this palette's code offers the site: handlers — put one at an address of the site — and actions that offer themselves as tools to assistants.</p>
      <ul className="api-offers__list">
        {handlers.map((h) => (
          <li key={`${h.module}/h/${h.handler.name}`}
              className="api-offers__item">
            <span className="api-view__badge api-view__badge--handler">Handler</span>
            <span className="api-offers__name">{`${ApiOffersModel.moduleParts(h.module).name}.${h.handler.name}`}</span>
            <span className="api-offers__about">{h.handler.description}</span>
            <Link className="api-offers__install"
                  data-test-id={`palette-offer-install-${h.handler.name}`}
                  href={ApiOffersModel.installHref(h.module, h.handler.name, 'handler')}>Install</Link>
          </li>
        ))}
        {atAddresses.map((a) => (
          <li key={`${a.module}/a/${a.action.name}`}
              className="api-offers__item">
            <span className="api-view__badge api-view__badge--handler">Action</span>
            <span className="api-offers__name">{`${ApiOffersModel.moduleParts(a.module).name}.${a.action.name}`}</span>
            <span className="api-offers__about">{a.action.description}</span>
            <Link className="api-offers__install"
                  data-test-id={`palette-offer-install-${a.action.name}`}
                  href={ApiOffersModel.installHref(a.module, a.action.name, 'action')}>Install</Link>
          </li>
        ))}
        {tools.map((t) => (
          <li key={`${t.module}/t/${t.action.name}`}
              className="api-offers__item">
            <span className="api-view__badge api-view__badge--mcp">Tool</span>
            <span className="api-offers__name">{t.action.tool ?? t.action.name}</span>
            <span className="api-offers__about">{t.action.description}</span>
            <span />
          </li>
        ))}
      </ul>
    </section>
  );
}
