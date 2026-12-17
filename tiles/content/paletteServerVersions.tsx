/** @ui-case workbench.distributions.server-versions — Owners inspect active and legacy server versions, open holding pages/endpoints/prefabs, upgrade in project, and emergency-retire or restore old versions */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { ConfirmDialog } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { useHostCapability } from '../workbench/projectInfo';
import { WorkbenchAddress } from '../workbench/workbenchAddress';
import {
  paletteRequest,
  paletteServerVersionsPath,
} from './paletteConsentClient';
import type {
  ILegacyServerVersionItem,
  IPaletteServerVersionsSnapshot,
} from './paletteConsentClient';
import { PaletteSettingsStatus, usePaletteSettings } from './paletteSettingsPanel';
import { PaletteUpgradeModal } from './paletteUpgradeModal';
import './paletteServerVersions.css';

function plural(count: number, singular: string, pluralWord: string): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

function keptAliveLabel(item: ILegacyServerVersionItem): string {
  const parts: string[] = [];
  if (item.pages.length > 0) parts.push(plural(item.pages.length, 'page', 'pages'));
  if (item.endpoints.length > 0) parts.push(plural(item.endpoints.length, 'API endpoint', 'API endpoints'));
  if (item.prefabs.length > 0) parts.push(plural(item.prefabs.length, 'prefab', 'prefabs'));
  return parts.length > 0 ? `Kept alive for ${parts.join(' / ')}` : 'Legacy version';
}

function holderCount(item: ILegacyServerVersionItem): number {
  return item.pages.length + item.endpoints.length + item.prefabs.length;
}

function LegacyHolders({ item, base }: { readonly item: ILegacyServerVersionItem; readonly base: string }): ReactElement | null {
  const total = holderCount(item);
  if (total === 0) return null;
  return (
    <details className="palette-sv__holders"
             open={total <= 6}
             data-test-id="server-version-holders"
             data-version={item.version}>
      <summary>{`Used by ${plural(total, 'published item', 'published items')}`}</summary>
      <ul className="palette-sv__links">
        {item.pages.map((page) => (
          <li key={`page:${page.name}`}>
            <Link className="palette-sv__link"
                  data-test-id="server-version-holder-link"
                  data-holder-kind="page"
                  href={WorkbenchAddress.pathOfView(base, { view: 'editor', kind: 'pages', page: page.name }).pathname}>
              <span className="palette-sv__link-kind">Page</span>
              <span>{page.path}</span>
            </Link>
          </li>
        ))}
        {item.endpoints.map((ep) => (
          <li key={`endpoint:${ep.name}`}>
            <Link className="palette-sv__link"
                  data-test-id="server-version-holder-link"
                  data-holder-kind="endpoint"
                  href={WorkbenchAddress.pathOfView(base, { view: 'api', address: ep.name }).pathname}>
              <span className="palette-sv__link-kind">API</span>
              <span>{ep.path}</span>
            </Link>
          </li>
        ))}
        {item.prefabs.map((prefab) => (
          <li key={`prefab:${prefab.id}`}>
            <Link className="palette-sv__link"
                  data-test-id="server-version-holder-link"
                  data-holder-kind="prefab"
                  href={WorkbenchAddress.pathOfView(base, { view: 'editor', kind: 'prefabs', page: prefab.id }).pathname}>
              <span className="palette-sv__link-kind">Prefab</span>
              <span>{prefab.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

function LegacyVersionRow(props: {
  readonly item: ILegacyServerVersionItem;
  readonly base: string;
  readonly owner: boolean;
  readonly busy: boolean;
  readonly onUpgrade: () => void;
  readonly onRetire: (version: string) => void;
  readonly onRestore: (version: string) => void;
}): ReactElement {
  const { item, base, owner, busy, onUpgrade, onRetire, onRestore } = props;
  return (
    <li className={`palette-sv__row${item.retired ? ' palette-sv__row--retired' : ''}`}
        data-test-id="server-version-legacy-row"
        data-version={item.version}
        data-retired={item.retired ? 'true' : 'false'}>
      <div className="palette-sv__row-head">
        <div className="palette-sv__row-main">
          <span className="palette-sv__version">{`v${item.version}`}</span>
          {item.retired ? (
            <span className="wb-pill wb-pill--off"
                  data-test-id="server-version-status-badge">Retired (404)</span>
          ) : (
            <span className="wb-pill wb-pill--warn"
                  data-test-id="server-version-status-badge">{keptAliveLabel(item)}</span>
          )}
        </div>
        <div className="palette-sv__actions">
          <button type="button"
                  className="wb-button"
                  data-test-id="server-version-upgrade-btn"
                  disabled={busy}
                  onClick={onUpgrade}>Upgrade in project</button>
          {owner ? (
            item.retired ? (
              <button type="button"
                      className="wb-button"
                      data-test-id="server-version-restore-btn"
                      disabled={busy}
                      onClick={() => onRestore(item.version)}>Restore</button>
            ) : (
              <button type="button"
                      className="wb-button wb-button--danger-muted"
                      data-test-id="server-version-retire-btn"
                      disabled={busy}
                      onClick={() => onRetire(item.version)}>Retire now</button>
            )
          ) : null}
        </div>
      </div>
      <LegacyHolders item={item} base={base} />
    </li>
  );
}

function ServerVersionsBody(props: {
  readonly palettes: string;
  readonly initial: IPaletteServerVersionsSnapshot;
  readonly versions: readonly string[];
}): ReactElement {
  const { palettes, initial, versions } = props;
  const scopeClass = tileScopeClass(useComponent().reference);
  const pathname = typeof window === 'undefined' ? '/workbench' : window.location.pathname;
  const base = pathname === '/' ? '/workbench' : WorkbenchAddress.basePathOf(null, pathname);
  const [snapshot, setSnapshot] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [confirmRetire, setConfirmRetire] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const mutate = async (method: 'POST' | 'DELETE', targetVersion: string): Promise<void> => {
    if (busy || !snapshot.owner) return;
    setBusy(true);
    setError(null);
    setNote(null);
    const url = method === 'POST'
      ? paletteServerVersionsPath(palettes, { palette: snapshot.palette, source: snapshot.source ?? undefined })
      : paletteServerVersionsPath(palettes, { palette: snapshot.palette, version: targetVersion, source: snapshot.source ?? undefined });
    try {
      const reply = await paletteRequest<IPaletteServerVersionsSnapshot>(
        url,
        method,
        method === 'POST' ? { body: { version: targetVersion } } : {},
      );
      if (!reply.ok) {
        setError(reply.message);
        return;
      }
      setSnapshot(reply.value);
      setNote(method === 'POST'
        ? `Retired v${targetVersion}. Direct ServerAction requests now return 404.`
        : `Restored v${targetVersion}.`);
    } finally {
      setBusy(false);
      setConfirmRetire(null);
    }
  };

  if (!snapshot.hasServerActions) {
    return (
      <section className="wb-panel palette-sv"
               data-test-id="palette-server-versions">
        <div className="wb-heading-row">
          <h3 className="wb-panel__title">Active server versions</h3>
          <span className="wb-pill"
                data-test-id="server-versions-client-only-badge">Client only</span>
        </div>
        <p className="wb-panel__lead"
           data-test-id="server-versions-empty">No server actions — client-only palette.</p>
      </section>
    );
  }

  const hasLegacy = snapshot.legacyVersions.length > 0;
  const activeCaption = hasLegacy
    ? 'New blocks, data extensions (incl. A/B selectors), and MCP tools'
    : snapshot.external
      ? 'Pinned release — powers blocks, API endpoints, data extensions (incl. A/B selectors), and MCP tools.'
      : 'Powers blocks, API endpoints, data extensions (incl. A/B selectors), and MCP tools. No older server versions are reachable.';

  return (
    <section className={`wb-panel palette-sv${busy ? ' wb-busy' : ''}`}
             data-test-id="palette-server-versions"
             aria-busy={busy || undefined}
             data-frozen={busy ? '1' : undefined}>
      <div className="wb-heading-row">
        <h3 className="wb-panel__title">Active server versions</h3>
      </div>
      <ul className="palette-sv__list"
          data-test-id="server-versions-list">
        {snapshot.activeVersion ? (
          <li className="palette-sv__row"
              data-test-id="server-version-active-row"
              data-version={snapshot.activeVersion}>
            <div className="palette-sv__row-main">
              <span className="palette-sv__version">{`v${snapshot.activeVersion}`}</span>
              <span className="wb-pill wb-pill--on"
                    data-test-id="server-version-active-badge">Active</span>
              <span className="palette-sv__caption">{activeCaption}</span>
            </div>
          </li>
        ) : null}
        {snapshot.legacyVersions.map((item) => (
          <LegacyVersionRow key={item.version}
                            item={item}
                            base={base}
                            owner={snapshot.owner}
                            busy={busy}
                            onUpgrade={() => setUpgradeOpen(true)}
                            onRetire={(ver) => setConfirmRetire(ver)}
                            onRestore={(ver) => void mutate('DELETE', ver)} />
        ))}
      </ul>
      {error ? <p className="wb-problem"
                  role="alert"
                  data-test-id="server-versions-error">{error}</p> : null}
      {note || busy ? <p className="wb-panel__lead"
                         role="status"
                         data-test-id="server-versions-status">{busy ? 'Saving changes…' : note}</p> : null}
      <ConfirmDialog open={confirmRetire !== null}
                     title={confirmRetire ? `Retire v${confirmRetire} now?` : 'Retire version?'}
                     description={confirmRetire
                       ? `Requests to ServerActions of v${confirmRetire} will immediately return 404 until pages and API endpoints are upgraded.`
                       : undefined}
                     confirmLabel="Retire now"
                     tone="danger"
                     busy={busy}
                     scopeClassName={scopeClass}
                     testId="server-version-retire-confirm"
                     onCancel={() => setConfirmRetire(null)}
                     onConfirm={() => {
                       if (confirmRetire) void mutate('POST', confirmRetire);
                     }} />
      <PaletteUpgradeModal open={upgradeOpen}
                           palette={snapshot.palette}
                           initialVersion={snapshot.activeVersion ?? versions[0] ?? ''}
                           versions={versions}
                           onClose={() => setUpgradeOpen(false)} />
    </section>
  );
}

/** Shows the palette's active server version and any legacy versions held alive by published content. */
export function PaletteServerVersions(props: {
  readonly palette: string;
  readonly versions: readonly string[];
}): ReactElement {
  const { palette, versions } = props;
  const palettes = useHostCapability('palettes');
  const path = palettes ? paletteServerVersionsPath(palettes, { palette }) : null;
  const { loaded, retry } = usePaletteSettings<IPaletteServerVersionsSnapshot>(path);
  if (!palettes || !path || !loaded?.ok) {
    return (
      <section className="wb-panel palette-sv"
               data-test-id="palette-server-versions">
        <div className="wb-heading-row">
          <h3 className="wb-panel__title">Active server versions</h3>
        </div>
        <PaletteSettingsStatus path={path} loaded={loaded} retry={retry} />
      </section>
    );
  }
  return <ServerVersionsBody palettes={palettes} initial={loaded.value} versions={versions} />;
}
