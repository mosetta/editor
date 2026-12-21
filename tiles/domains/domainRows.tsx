import { useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { ConfirmDialog } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { CheckCircleIcon, ExternalLinkIcon, PlusIcon, TrashIcon } from '../content/workbenchIcons';
import type { IProjectDomain } from './domainsCommon';

export function AddDomainForm({ busy, onAdd, onCancel }: {
  readonly busy: boolean;
  readonly onAdd: (domain: string) => Promise<boolean>;
  readonly onCancel?: () => void;
}): ReactElement {
  const [domain, setDomain] = useState('');
  const trimmed = domain.trim();
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!trimmed || busy) return;
    if (await onAdd(trimmed)) setDomain('');
  };
  return (
    <form className="wb-modal-form"
          onSubmit={(event) => void submit(event)}>
      <label className="wb-access__field">
        <span>Custom domain</span>
        <input className="wb-input"
               data-test-id="workbench-domain-input"
               name="domain"
               value={domain}
               disabled={busy}
               maxLength={254}
               placeholder="shop.example.com"
               autoComplete="off"
               spellCheck={false}
               onChange={(event) => setDomain(event.target.value)} />
      </label>
      <div className="wb-form-footer">
        <span />
        <div className="wb-form-footer__primary">
          {onCancel ? (
            <button type="button"
                    className="wb-button"
                    disabled={busy}
                    onClick={onCancel}>Cancel</button>
          ) : null}
          <button className="wb-button wb-button--main"
                  type="submit"
                  data-test-id="workbench-domain-submit"
                  disabled={busy || !trimmed}>
            <PlusIcon />
            <span>Add domain</span>
          </button>
        </div>
      </div>
    </form>
  );
}

function DnsRecords({ item, cnameTarget, canManage }: {
  readonly item: IProjectDomain;
  readonly cnameTarget: string;
  readonly canManage: boolean;
}): ReactElement {
  return (
    <details className="wb-domains__records"
             data-test-id="workbench-domain-dns"
             open={item.status === 'pending' || undefined}>
      <summary>DNS records</summary>
      <dl>
        {canManage ? (
          <>
            <dt>Ownership <code>TXT</code></dt>
            <dd><code>{`_mosetta.${item.domain}`}</code><span aria-hidden="true">&nbsp;→ </span><code>{item.verificationToken}</code></dd>
          </>
        ) : null}
        <dt>Routing <code>CNAME</code></dt>
        <dd><code>{item.domain}</code><span aria-hidden="true">&nbsp;→ </span><code>{cnameTarget}</code></dd>
      </dl>
      <p className="wb-note">For a root domain, use your DNS provider&apos;s ALIAS, ANAME, or CNAME flattening.</p>
    </details>
  );
}

interface IDomainRowProps {
  readonly item: IProjectDomain;
  readonly cnameTarget: string;
  readonly canManage: boolean;
  readonly busy: boolean;
  readonly scopeClass?: string;
  readonly notice?: string;
  readonly onVerify: () => void;
  readonly onRemove: () => Promise<boolean>;
}

export function DomainRow({ item, cnameTarget, canManage, busy, scopeClass, notice, onVerify, onRemove }: IDomainRowProps): ReactElement {
  const [confirm, setConfirm] = useState(false);
  const verified = item.status === 'verified';
  return (
    <tr data-test-id="workbench-custom-domain"
        data-domain={item.domain}>
      <td>
        <div className="wb-domains__cell-main">
          <strong className="wb-domains__host">{item.domain}</strong>
          <DnsRecords item={item}
                      cnameTarget={cnameTarget}
                      canManage={canManage} />
          {verified ? (
            <p className="wb-note">Certificate status is unavailable here. Check HTTPS after routing propagates.</p>
          ) : (
            <p className="wb-note">HTTPS is available after ownership verification and DNS routing are complete.</p>
          )}
          {notice ? <p className="wb-note"
                       role="status">{notice}</p> : null}
        </div>
      </td>
      <td><span className="wb-chip">Custom</span></td>
      <td>
        <span className={`wb-pill ${verified ? 'wb-pill--on' : 'wb-pill--warn'}`}>
          {verified ? 'Ownership verified' : 'Pending DNS'}
        </span>
      </td>
      <td className="wb-data-table__col-actions">
        <div className="wb-row-actions">
          {verified ? (
            <a className="wb-icon-btn"
               href={`https://${item.domain}`}
               target="_blank"
               rel="noreferrer"
               aria-label={`Open ${item.domain} over HTTPS`}
               title="Open over HTTPS">
              <ExternalLinkIcon />
            </a>
          ) : null}
          {canManage && !verified ? (
            <button className="wb-icon-btn"
                    type="button"
                    aria-label="Verify DNS"
                    title="Verify DNS"
                    data-test-id="workbench-domain-verify"
                    disabled={busy}
                    onClick={onVerify}>
              <CheckCircleIcon />
            </button>
          ) : null}
          {canManage ? (
            <button className="wb-icon-btn wb-icon-btn--danger"
                    type="button"
                    aria-label="Disconnect"
                    title={`Disconnect ${item.domain}`}
                    data-test-id="workbench-domain-disconnect"
                    disabled={busy}
                    onClick={() => setConfirm(true)}>
              <TrashIcon />
            </button>
          ) : null}
        </div>
        <ConfirmDialog open={confirm}
                       title={`Disconnect ${item.domain}?`}
                       description={`Disconnect ${item.domain} from this site? Requests to this hostname will stop routing here.`}
                       confirmLabel="Disconnect domain"
                       tone="danger"
                       busy={busy}
                       scopeClassName={scopeClass}
                       testId="workbench-domain-disconnect-dialog"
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
