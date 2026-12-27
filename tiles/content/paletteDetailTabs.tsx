// Tabbed detail surface for a palette page (/workbench/palettes/<pkg>?tab=...) (PM-0159).
import { startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { CONTENT_COMMAND_PATH } from '@mosetta/content';
import type { IDistributionEntry } from '@mosetta/content';
import { TabPanel, Tabs } from '@mosetta/ui';
import type { ITabItem } from '@mosetta/ui';
import '@mosetta/ui/tabs.css';
import { useHostCapability } from '../workbench/projectInfo';
import { PaletteOffers } from './apiView';
import { NativePaletteContent } from './nativePaletteContent';
import { PaletteCapabilitySettings } from './paletteCapabilitySettings';
import {
  paletteCapabilityPath,
  paletteExtensionsPath,
  paletteRequest,
  paletteServerVersionsPath,
} from './paletteConsentClient';
import type {
  IPaletteCapabilitySnapshot,
  IPaletteExtensionsSnapshot,
  IPaletteServerVersionsSnapshot,
} from './paletteConsentClient';
import { groupPaletteExtensions, PaletteExtensionSettings } from './paletteExtensionSettings';
import { hasPaletteServer, PaletteServer } from './paletteServer';
import type { IPaletteServers } from './paletteServer';
import { PaletteServerVersions } from './paletteServerVersions';

export type TPaletteDetailTab = 'blocks' | 'capabilities' | 'ui-slots' | 'data-extensions' | 'versions';

export const PALETTE_TAB_PARAM = 'tab';

const VALID_TABS = new Set<TPaletteDetailTab>(['blocks', 'capabilities', 'ui-slots', 'data-extensions', 'versions']);

function readTabFromUrl(): TPaletteDetailTab {
  if (typeof window === 'undefined') return 'blocks';
  const raw = new URLSearchParams(window.location.search).get(PALETTE_TAB_PARAM);
  if (raw && VALID_TABS.has(raw as TPaletteDetailTab)) return raw as TPaletteDetailTab;
  return 'blocks';
}

function writeTabToUrl(tab: TPaletteDetailTab): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (tab === 'blocks') url.searchParams.delete(PALETTE_TAB_PARAM);
  else url.searchParams.set(PALETTE_TAB_PARAM, tab);
  window.history.replaceState(window.history.state, '', url);
}

interface IPaletteTabMeta {
  readonly capabilitiesCount?: number;
  readonly uiSlotsCount?: number;
  readonly dataExtensionsCount?: number;
  readonly hasServerVersions: boolean;
  readonly hasManagedPages: boolean;
}

const EMPTY_META: IPaletteTabMeta = {
  hasServerVersions: false,
  hasManagedPages: false,
};

function usePaletteTabMeta(palette: string, version: string, activeVersion: string, enabled: boolean): IPaletteTabMeta {
  const palettes = useHostCapability('palettes');
  const [meta, setMeta] = useState<IPaletteTabMeta>(EMPTY_META);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    let alive = true;
    const capReq = palettes
      ? paletteRequest<IPaletteCapabilitySnapshot>(paletteCapabilityPath(palettes, { palette, version }), 'GET', { signal: controller.signal })
      : Promise.resolve(null);
    const extReq = palettes
      ? paletteRequest<IPaletteExtensionsSnapshot>(paletteExtensionsPath(palettes, { palette, version: activeVersion }), 'GET', { signal: controller.signal })
      : Promise.resolve(null);
    const verReq = palettes
      ? paletteRequest<IPaletteServerVersionsSnapshot>(paletteServerVersionsPath(palettes, { palette }), 'GET', { signal: controller.signal })
      : Promise.resolve(null);
    const contentReq = paletteRequest<{ ok: boolean; pages?: { entries?: unknown[] } | null }>(CONTENT_COMMAND_PATH, 'POST', {
      body: { action: 'managedReleaseOffer', input: { palette, version } },
      signal: controller.signal,
    });

    void Promise.all([capReq, extReq, verReq, contentReq]).then(([cap, ext, ver, content]) => {
      if (!alive || controller.signal.aborted) return;
      const capSnap = cap?.ok ? cap.value : null;
      const extSnap = ext?.ok ? ext.value : null;
      const verSnap = ver?.ok ? ver.value : null;
      const managedCount = content.ok && content.value.ok && Array.isArray(content.value.pages?.entries)
        ? content.value.pages.entries.length
        : 0;
      startTransition(() => {
        setMeta({
          capabilitiesCount: capSnap ? capSnap.capabilities.length : undefined,
          uiSlotsCount: extSnap ? groupPaletteExtensions(extSnap, 'slot').length : undefined,
          dataExtensionsCount: extSnap ? groupPaletteExtensions(extSnap, 'point').length : undefined,
          hasServerVersions: Boolean(verSnap?.hasServerActions || (verSnap?.legacyVersions.length ?? 0) > 0),
          hasManagedPages: managedCount > 0,
        });
      });
    });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [palettes, palette, version, activeVersion, enabled]);

  return meta;
}

export interface IPaletteDetailTabsProps {
  readonly shown: IDistributionEntry;
  readonly blockCount: number;
  readonly deployed: readonly string[];
  readonly isDraft: boolean;
  readonly servers: IPaletteServers;
  readonly blocksContent: ReactNode;
}

/** Tabbed layout for a palette's detail page: Blocks, Capabilities, UI Slots, Data Extension Points, and Versions & Content. */
export function PaletteDetailTabs({
  shown,
  blockCount,
  deployed,
  isDraft,
  servers,
  blocksContent,
}: IPaletteDetailTabsProps): ReactElement {
  const activeVersion = deployed[0] ?? shown.version;
  const [tab, setTabState] = useState<TPaletteDetailTab>(() => (isDraft ? 'blocks' : readTabFromUrl()));
  const meta = usePaletteTabMeta(shown.namespace, shown.version, activeVersion, !isDraft);
  const hasServer = hasPaletteServer(servers, shown.namespace);
  const showVersionsTab = !isDraft && (meta.hasServerVersions || meta.hasManagedPages || hasServer || tab === 'versions');

  useEffect(() => {
    const sync = (): void => setTabState(isDraft ? 'blocks' : readTabFromUrl());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [isDraft]);

  useEffect(() => {
    if (isDraft && tab !== 'blocks') setTabState('blocks');
  }, [isDraft, tab]);

  const selectTab = useCallback((next: TPaletteDetailTab): void => {
    setTabState(next);
    writeTabToUrl(next);
  }, []);

  const items = useMemo<readonly ITabItem<TPaletteDetailTab>[]>(() => {
    const list: ITabItem<TPaletteDetailTab>[] = [
      { value: 'blocks', label: 'Blocks', count: blockCount },
    ];
    if (!isDraft) {
      list.push(
        { value: 'capabilities', label: 'Capabilities', count: meta.capabilitiesCount },
        { value: 'ui-slots', label: 'UI Slots', count: meta.uiSlotsCount },
        { value: 'data-extensions', label: 'Data Extension Points', count: meta.dataExtensionsCount },
      );
      if (showVersionsTab) {
        list.push({ value: 'versions', label: 'Versions & Content' });
      }
    }
    return list;
  }, [blockCount, isDraft, meta.capabilitiesCount, meta.uiSlotsCount, meta.dataExtensionsCount, showVersionsTab]);

  return (
    <div className="distributions__tabs-shell"
         data-test-id="palette-detail-tabs-shell">
      <Tabs items={items}
            value={tab}
            idPrefix="palette-detail"
            ariaLabel="Palette sections"
            className="distributions__tabs"
            testId="palette-detail-tabs"
            onChange={selectTab} />

      <TabPanel value="blocks"
                activeValue={tab}
                idPrefix="palette-detail"
                className="distributions__tab-panel"
                testId="palette-panel-blocks">
        {blocksContent}
      </TabPanel>

      {!isDraft ? (
        <>
          <TabPanel value="capabilities"
                    activeValue={tab}
                    idPrefix="palette-detail"
                    className="distributions__tab-panel"
                    testId="palette-panel-capabilities">
            <PaletteCapabilitySettings palette={shown.namespace}
                                       version={shown.version}
                                       tabular
                                       includeNativeContent={false} />
          </TabPanel>

          <TabPanel value="ui-slots"
                    activeValue={tab}
                    idPrefix="palette-detail"
                    className="distributions__tab-panel"
                    testId="palette-panel-ui-slots">
            <PaletteExtensionSettings palette={shown.namespace}
                                      version={activeVersion}
                                      kind="slot"
                                      tabular />
          </TabPanel>

          <TabPanel value="data-extensions"
                    activeValue={tab}
                    idPrefix="palette-detail"
                    className="distributions__tab-panel"
                    testId="palette-panel-data-extensions">
            <PaletteExtensionSettings palette={shown.namespace}
                                      version={activeVersion}
                                      kind="point"
                                      tabular />
          </TabPanel>

          {showVersionsTab ? (
            <TabPanel value="versions"
                      activeValue={tab}
                      idPrefix="palette-detail"
                      className="distributions__tab-panel distributions__versions-stack"
                      testId="palette-panel-versions">
              <PaletteServerVersions palette={shown.namespace}
                                     versions={deployed} />
              <NativePaletteContent palette={shown.namespace}
                                    version={shown.version} />
              <PaletteServer namespace={shown.namespace}
                             servers={servers}
                             roles={shown.workbench} />
              <PaletteOffers namespace={shown.namespace} />
            </TabPanel>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
