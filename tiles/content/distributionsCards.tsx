import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { PaletteUpgradeTrigger } from './paletteUpgradeModal';
import type { ICatalogEntry, IDistributionEntry } from '@mosetta/content';
import { PaletteOffers } from './apiView';
import type { TLatestOf } from './blockVariants';
import type { IPaletteDraft } from './contentCommon';
import { DraftVersion } from './drafts';
import { DistributionVersionControl } from './distributionVersionControl';
import { hasPaletteServer, PaletteServer, servedFrom } from './paletteServer';
import { PaletteCapabilitySettings } from './paletteCapabilitySettings';
import type { IPendingPaletteCapability } from './palettePendingCapabilities';
import { PaletteExtensionSettings } from './paletteExtensionSettings';
import { PaletteServerVersions } from './paletteServerVersions';
import type { IPaletteServers } from './paletteServer';
import { PaletteToggle } from './palettesSwitch';
import type { IPalettesSwitch } from './palettesSwitch';
import { PreviewZoomModal } from './previewZoomModal';
import type { IZoomedSpecimen } from './previewZoomModal';
import { SpecimenCard, SpecimenGrid, specimenSkylineItem } from './specimenCard';
import { EntityBadge } from '../workbench/entityBadge';

export const DISTRIBUTION_PARAM = 'palette';
export const VERSION_PARAM = 'version';
export const BLOCK_PARAM = 'block';

export interface IOpenedDistribution {
  readonly distribution: string | null;
  readonly version?: string | null;
  readonly block: string | null;
}

const readOpened = (initialDistribution?: string | null): IOpenedDistribution => {
  if (typeof window === 'undefined') return { distribution: initialDistribution ?? null, version: null, block: null };
  const search = new URLSearchParams(window.location.search);
  return {
    distribution: search.get(DISTRIBUTION_PARAM) ?? initialDistribution ?? null,
    version: search.get(VERSION_PARAM),
    block: search.get(BLOCK_PARAM),
  };
};

export function useOpenedDistribution(initialDistribution?: string | null): [IOpenedDistribution, (next: IOpenedDistribution) => void] {
  const [opened, setOpened] = useState<IOpenedDistribution>(() => readOpened(initialDistribution));
  useEffect(() => {
    setOpened(readOpened(initialDistribution));
  }, [initialDistribution]);
  useEffect(() => {
    const follow = (): void => setOpened(readOpened(initialDistribution));
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, [initialDistribution]);
  const open = (next: IOpenedDistribution): void => {
    const url = new URL(window.location.href);
    const palettesMarker = '/palettes/';
    const palettesAt = url.pathname.indexOf(palettesMarker);
    if (palettesAt !== -1) url.pathname = url.pathname.slice(0, palettesAt + '/palettes'.length);
    for (const [param, value] of [[DISTRIBUTION_PARAM, next.distribution], [VERSION_PARAM, next.version ?? null], [BLOCK_PARAM, next.block]] as const) {
      if (value) url.searchParams.set(param, value);
      else url.searchParams.delete(param);
    }
    window.history.pushState(window.history.state, '', url);
    setOpened(next);
  };
  return [opened, open];
}

function PaletteIcon({ palette }: { palette: IDistributionEntry }): ReactElement {
  return (
    <span className="distributions__icon" aria-hidden="true">
      {palette.iconUrl ? <img src={palette.iconUrl} alt="" draggable={false} /> : palette.title.slice(0, 1).toUpperCase()}
    </span>
  );
}

function PaletteCover({ palette }: { palette: IDistributionEntry }): ReactElement {
  const [failed, setFailed] = useState<string>();
  return (
    <span className="distributions__cover">
      {palette.coverUrl && failed !== palette.coverUrl ? (
        <img src={palette.coverUrl} alt="" draggable={false} onError={() => setFailed(palette.coverUrl)} />
      ) : (
        <span className="distributions__placeholder" aria-hidden="true">
          <PaletteIcon palette={palette} />
          <span>{palette.title}</span>
        </span>
      )}
    </span>
  );
}

function SourceLink({ href, button }: { href: string; button?: boolean }): ReactElement {
  return (
    <a className={button ? 'wb-button distributions__repository' : 'distributions__source'}
       href={href}
       target="_blank"
       rel="noreferrer"
       data-test-id="distribution-source"
       onClick={(e) => e.stopPropagation()}>
      {button ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
             strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 12V3a1.5 1.5 0 0 1 1.5-1.5H13V14H4.5a1.75 1.75 0 0 1 0-3.5H13M6 4v4" />
        </svg>
      ) : null}
      Repository&nbsp;↗
    </a>
  );
}

export function DistributionCard({ distribution, blocks, drafts, off, servedBy, pendingCapabilities, onOpen }: {
  distribution: IDistributionEntry;
  blocks: number;
  drafts: number;
  off: boolean;
  servedBy: string | null;
  pendingCapabilities?: IPendingPaletteCapability;
  onOpen: () => void;
}): ReactElement {
  const consentTooltip = pendingCapabilities
    ? `Approval required for ${pendingCapabilities.capabilities.join(', ')}${pendingCapabilities.actions.length ? ` — blocks ${pendingCapabilities.actions.join(', ')}` : ''}`
    : undefined;
  return (
    <button type="button"
            className={`distributions__card${off ? ' distributions__card--off' : ''}`}
            data-test-id="distribution-card"
            data-distribution={distribution.namespace}
            data-off={off || undefined}
            data-needs-consent={pendingCapabilities ? 'true' : undefined}
            onClick={onOpen}>
      <PaletteCover palette={distribution} />
      <span className="distributions__card-body">
        <span className="distributions__card-head">
          <PaletteIcon palette={distribution} />
          <span className="distributions__title">{distribution.title}</span>
          <EntityBadge target={{ kind: 'palette', id: distribution.namespace, version: distribution.version }}
                       passive
                       testId="distribution-card-badge" />
          {pendingCapabilities ? (
            <span className="wb-pill wb-pill--warn"
                  data-test-id="distribution-needs-consent"
                  data-tooltip={consentTooltip}>Approval required</span>
          ) : null}
          {off ? <span className="distributions__off-badge">Off for this site</span> : null}
          {servedBy ? (
            <span className="distributions__off-badge distributions__served-badge"
                  data-test-id="distribution-served-by"
                  data-tooltip={`Its server runs at ${servedBy}, not on this site`}>{`Server at ${servedBy}`}</span>
          ) : null}
        </span>
        {distribution.description ? <span className="distributions__description">{distribution.description}</span> : null}
        <span className="distributions__meta">
          <span className="distributions__meta-info">
            <span className="distributions__meta-token">{`${blocks}\u00A0${blocks === 1 ? 'block' : 'blocks'}`}</span>
            <span className="distributions__meta-token">{`\u00A0·\u00A0${distribution.namespace}@${distribution.version}`}</span>
            {drafts ? <span className="distributions__meta-token">{`\u00A0·\u00A0${drafts}\u00A0${drafts === 1 ? 'draft' : 'drafts'}`}</span> : null}
          </span>
          {distribution.source ? <SourceLink href={distribution.source} /> : null}
        </span>
      </span>
    </button>
  );
}

export interface IDistributionDetailProps {
  readonly shown: IDistributionEntry;
  readonly blocks: readonly ICatalogEntry[];
  readonly deployed: readonly string[];
  readonly drafts: readonly IPaletteDraft[];
  readonly draft: IPaletteDraft | null;
  readonly off: boolean;
  readonly switches: IPalettesSwitch | null;
  readonly servers: IPaletteServers;
  readonly libraryRoot: string | undefined;
  readonly latest: TLatestOf;
  readonly onSetSwitch: (namespace: string, on: boolean) => Promise<string | null>;
  readonly onBack: () => void;
  readonly onSelectVersion: (value: string) => void;
  readonly onOpenBlock: (blockName: string) => void;
}

function DistributionServer({ shown, servers, deployed }: {
  readonly shown: IDistributionEntry;
  readonly servers: IPaletteServers;
  readonly deployed: readonly string[];
}): ReactElement {
  const activeVersion = deployed[0] ?? shown.version;
  return (
    <section className="distributions__settings">
      <h2 className="distributions__section-title">Capabilities, Extensions &amp; Content</h2>
      <div className="distributions__panels">
        <PaletteCapabilitySettings palette={shown.namespace} version={shown.version} />
        <PaletteExtensionSettings palette={shown.namespace} version={activeVersion} />
        <PaletteServerVersions palette={shown.namespace} versions={deployed} />
        <PaletteServer namespace={shown.namespace} servers={servers} roles={shown.workbench} />
        <PaletteOffers namespace={shown.namespace} />
      </div>
    </section>
  );
}

export function DistributionDetailView(props: IDistributionDetailProps): ReactElement {
  const {
    shown, blocks, deployed, drafts, draft, off, switches,
    servers, libraryRoot, latest, onSetSwitch, onBack, onSelectVersion, onOpenBlock,
  } = props;
  const count = draft ? draft.blocks.length : blocks.length;
  const blockCount = `${count} ${count === 1 ? 'block' : 'blocks'}`;
  const server = hasPaletteServer(servers, shown.namespace);
  const publisher = servedFrom(servers, shown.namespace);
  const [zoomed, setZoomed] = useState<IZoomedSpecimen | null>(null);

  useEffect(() => {
    setZoomed(null);
  }, [shown.namespace, shown.version]);

  return (
    <div className="distributions"
         data-test-id="distributions"
         data-opened={shown.namespace}>
      <div className="distributions__header">
        <button type="button"
                className="distributions__back"
                data-test-id="distributions-back"
                onClick={onBack}>← All tile palettes</button>
        <div className="distributions__header-main">
          <div className="distributions__identity">
            <PaletteIcon palette={shown} />
            <div className="distributions__title-row">
              <h1 className="distributions__heading">{shown.title}</h1>
              {draft ? null : <EntityBadge target={{ kind: 'palette', id: shown.namespace, version: shown.version }}
                                           testId="palette-entity-badge" />}
            </div>
            {shown.description ? <p className="distributions__lead">{shown.description}</p> : null}
            <div className="distributions__meta">
              <span>{blockCount}</span>
              <span>· {shown.namespace}</span>
              <span>·</span>
              <DistributionVersionControl shown={shown}
                                          deployed={deployed}
                                          drafts={drafts}
                                          draft={draft}
                                          onSelectVersion={onSelectVersion} />
              <span className="wb-pill"
                    data-test-id="palette-server-mode"
                    data-tooltip={publisher ? `Server at ${publisher}` : server ? 'Server code runs on this site' : undefined}>
                {server ? 'Server code' : servers.modules ? 'Client only' : 'Checking…'}
              </span>
            </div>
            {shown.changes ? (
              <details className="distributions__changes"
                       data-test-id="distribution-changes">
                <summary>{`What changed in ${shown.version}`}</summary>
                <pre>{shown.changes}</pre>
              </details>
            ) : null}
          </div>
          <div className="distributions__actions">
            {shown.source ? <SourceLink href={shown.source} button /> : null}
            {draft ? null : <PaletteUpgradeTrigger palette={shown.namespace}
                                                   version={shown.version}
                                                   versions={deployed} />}
            {switches ? (
              <PaletteToggle namespace={shown.namespace}
                             title={shown.title}
                             switches={switches}
                             onSet={onSetSwitch} />
            ) : null}
          </div>
        </div>
        {off ? (
          <p className="distributions__off-note"
             data-test-id="distribution-off-note">
            Off for this site: its blocks show on no page, and the editor does not offer them.
          </p>
        ) : null}
      </div>
      <section className="distributions__blocks">
        <h2 className="distributions__section-title">Blocks <span className="wb-pill">{blockCount}</span></h2>
        {draft ? <DraftVersion palette={shown.namespace} draft={draft} /> : (
          <SpecimenGrid key={shown.id}
                        items={blocks.map(specimenSkylineItem)}>
            {(mountQueue, layout) => blocks.map((c, index) => (
              <SpecimenCard key={c.id}
                            component={c}
                            order={index}
                            queue={mountQueue}
                            libraryRoot={libraryRoot}
                            latest={latest}
                            placement={layout?.byId.get(c.id)}
                            onOpen={() => onOpenBlock(c.reference.name)}
                            onZoom={setZoomed} />
            ))}
          </SpecimenGrid>
        )}
      </section>
      {draft ? null : <DistributionServer key={shown.id} shown={shown} servers={servers} deployed={deployed} />}
      {zoomed ? (
        <PreviewZoomModal item={zoomed}
                          onClose={() => setZoomed(null)}
                          onOpenBlock={() => {
                            const name = zoomed.component.reference.name;
                            setZoomed(null);
                            onOpenBlock(name);
                          }} />
      ) : null}
    </div>
  );
}
