import { useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { PaletteUpgradeTrigger } from './paletteUpgradeModal';
import type { ICatalogEntry, IDistributionEntry } from '@mosetta/content';
import { PaletteOffers } from './apiView';
import type { TLatestOf } from './blockVariants';
import type { IPaletteDraft } from './contentCommon';
import { DraftVersion } from './drafts';
import { DistributionVersionControl } from './distributionVersionControl';
import { PaletteServer } from './paletteServer';
import { PaletteCapabilitySettings } from './paletteCapabilitySettings';
import { PaletteExtensionSettings } from './paletteExtensionSettings';
import type { IPaletteServers } from './paletteServer';
import { PaletteToggle } from './palettesSwitch';
import type { IPalettesSwitch } from './palettesSwitch';
import { DEFAULT_PREVIEW_MOUNT_CONCURRENCY, PreviewMountQueue } from './previewMountQueue';
import { PreviewZoomModal } from './previewZoomModal';
import type { IZoomedSpecimen } from './previewZoomModal';
import { SpecimenCard } from './specimenCard';
import { EntityBadge } from '../workbench/entityBadge';

export const DISTRIBUTION_PARAM = 'palette';
export const VERSION_PARAM = 'version';
export const BLOCK_PARAM = 'block';

export interface IOpenedDistribution {
  readonly distribution: string | null;
  readonly version?: string | null;
  readonly block: string | null;
}

const readOpened = (): IOpenedDistribution => {
  if (typeof window === 'undefined') return { distribution: null, version: null, block: null };
  const search = new URLSearchParams(window.location.search);
  return { distribution: search.get(DISTRIBUTION_PARAM), version: search.get(VERSION_PARAM), block: search.get(BLOCK_PARAM) };
};

export function useOpenedDistribution(): [IOpenedDistribution, (next: IOpenedDistribution) => void] {
  const [opened, setOpened] = useState<IOpenedDistribution>(readOpened);
  useEffect(() => {
    const follow = (): void => setOpened(readOpened());
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  const open = (next: IOpenedDistribution): void => {
    const url = new URL(window.location.href);
    for (const [param, value] of [[DISTRIBUTION_PARAM, next.distribution], [VERSION_PARAM, next.version ?? null], [BLOCK_PARAM, next.block]] as const) {
      if (value) url.searchParams.set(param, value);
      else url.searchParams.delete(param);
    }
    window.history.pushState(window.history.state, '', url);
    setOpened(next);
  };
  return [opened, open];
}

function SourceLink({ href }: { href: string }): ReactElement {
  return (
    <a className="distributions__source"
       href={href}
       target="_blank"
       rel="noreferrer"
       data-test-id="distribution-source"
       onClick={(e) => e.stopPropagation()}>Repository&nbsp;↗</a>
  );
}

export function DistributionCard({ distribution, blocks, drafts, off, servedBy, onOpen }: {
  distribution: IDistributionEntry;
  blocks: number;
  drafts: number;
  off: boolean;
  servedBy: string | null;
  onOpen: () => void;
}): ReactElement {
  return (
    <button type="button"
            className={`distributions__card${off ? ' distributions__card--off' : ''}`}
            data-test-id="distribution-card"
            data-distribution={distribution.namespace}
            data-off={off || undefined}
            onClick={onOpen}>
      <span className="distributions__cover">
        {distribution.coverUrl ? (
          <img src={distribution.coverUrl}
               alt=""
               draggable={false} />
        ) : null}
      </span>
      <span className="distributions__card-body">
        <span className="distributions__card-head">
          {distribution.iconUrl ? (
            <img className="distributions__icon"
                 src={distribution.iconUrl}
                 alt=""
                 draggable={false} />
          ) : null}
          <span className="distributions__title">{distribution.title}</span>
          <EntityBadge target={{ kind: 'palette', id: distribution.namespace, version: distribution.version }}
                       passive
                       testId="distribution-card-badge" />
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

function DistributionServer({ shown, servers }: { readonly shown: IDistributionEntry; readonly servers: IPaletteServers }): ReactElement {
  return (
    <>
      <div className="distributions__server">
        <PaletteServer namespace={shown.namespace}
                       servers={servers}
                       roles={shown.workbench} />
      </div>
      <PaletteOffers namespace={shown.namespace} />
      <PaletteCapabilitySettings key={`${shown.namespace}@${shown.version}`}
                                 palette={shown.namespace}
                                 version={shown.version} />
      <PaletteExtensionSettings key={`ext:${shown.namespace}@${shown.version}`}
                                palette={shown.namespace}
                                version={shown.version} />
    </>
  );
}

export function DistributionDetailView(props: IDistributionDetailProps): ReactElement {
  const {
    shown, blocks, deployed, drafts, draft, off, switches,
    servers, libraryRoot, latest, onSetSwitch, onBack, onSelectVersion, onOpenBlock,
  } = props;
  const mountQueue = useMemo(
    () => new PreviewMountQueue(DEFAULT_PREVIEW_MOUNT_CONCURRENCY),
    [shown.namespace, shown.version],
  );
  const [zoomed, setZoomed] = useState<IZoomedSpecimen | null>(null);

  useEffect(() => {
    setZoomed(null);
    return () => mountQueue.clear();
  }, [mountQueue]);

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
          {shown.iconUrl ? (
            <img className="distributions__icon distributions__icon--large"
                 src={shown.iconUrl}
                 alt=""
                 draggable={false} />
          ) : null}
          <div>
            <h1 className="distributions__heading">{shown.title}</h1>
            {shown.description ? <p className="distributions__lead">{shown.description}</p> : null}
            <p className="distributions__meta">
              <span>{`${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}\u00A0· ${shown.namespace}`}</span>
              <DistributionVersionControl shown={shown}
                                          deployed={deployed}
                                          drafts={drafts}
                                          draft={draft}
                                          onSelectVersion={onSelectVersion} />
              {shown.source ? <SourceLink href={shown.source} /> : null}
            </p>
            {shown.changes ? (
              <details className="distributions__changes"
                       data-test-id="distribution-changes">
                <summary>{`What changed in ${shown.version}`}</summary>
                <pre>{shown.changes}</pre>
              </details>
            ) : null}
          </div>
          {draft ? null : (
            <>
              <EntityBadge target={{ kind: 'palette', id: shown.namespace, version: shown.version }}
                           testId="palette-entity-badge" />
              <PaletteUpgradeTrigger palette={shown.namespace}
                                     version={shown.version}
                                     versions={deployed} />
            </>
          )}
          {switches ? (
            <PaletteToggle namespace={shown.namespace}
                           title={shown.title}
                           switches={switches}
                           onSet={onSetSwitch} />
          ) : null}
        </div>
        {off ? (
          <p className="distributions__off-note"
             data-test-id="distribution-off-note">
            Off for this site: its blocks show on no page, and the editor does not offer them.
          </p>
        ) : null}
      </div>
      {draft ? (
        <DraftVersion palette={shown.namespace}
                      draft={draft} />
      ) : null}
      {draft ? null : <DistributionServer shown={shown}
                                          servers={servers} />}
      <div className="distributions__wall"
           data-test-id="distributions-wall"
           hidden={draft !== null}>
        {blocks.map((c, index) => (
          <SpecimenCard key={c.id}
                        component={c}
                        order={index}
                        queue={mountQueue}
                        libraryRoot={libraryRoot}
                        latest={latest}
                        onOpen={() => onOpenBlock(c.reference.name)}
                        onZoom={setZoomed} />
        ))}
      </div>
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
