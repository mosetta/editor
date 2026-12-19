// Checks which installed palettes have unapproved capabilities (`needsConsent`) so the
// Tile palettes list and the Assistant workspace can surface them before a tool fails silently.
import { useEffect, useMemo, useState } from 'react';
import { compareVersions } from '@mosetta/content';
import type { IDistributionEntry } from '@mosetta/content';
import type { TActionCapability } from '@mosetta/server-action/core';
import { ProjectInfoStore } from '../workbench/projectInfo';
import { paletteActionLabel } from './paletteCapabilitiesFields';
import { paletteCapabilityPath, paletteRequest } from './paletteConsentClient';
import type { IPaletteCapabilitySnapshot } from './paletteConsentClient';

export interface IPaletteSummaryRef {
  readonly palette: string;
  readonly title: string;
  readonly version: string;
}

export interface IPendingPaletteCapability {
  readonly palette: string;
  readonly title: string;
  readonly version: string;
  readonly capabilities: readonly TActionCapability[];
  readonly actions: readonly string[];
}

export interface IPendingCapabilityContextItem {
  readonly palette: string;
  readonly capabilities: readonly TActionCapability[];
  readonly actions: readonly string[];
}

const EMPTY: readonly IPendingPaletteCapability[] = [];

/** Extracts pending `needsConsent` capabilities and the actions they block from one snapshot. */
export function pendingCapabilitiesOf(
  snapshot: IPaletteCapabilitySnapshot,
  title: string,
): IPendingPaletteCapability | null {
  const capabilities = snapshot.capabilities.filter((offer) => offer.needsConsent).map((offer) => offer.name);
  if (!capabilities.length) return null;
  const blocked = new Set(capabilities);
  const actions = Array.from(new Set(
    snapshot.actions
      .filter((action) => action.required.some((cap) => blocked.has(cap)))
      .map(paletteActionLabel),
  ));
  return { palette: snapshot.palette, title, version: snapshot.version, capabilities, actions };
}

/** Formats pending capabilities into a minimal, secret-free array for assistant turn context. */
export function pendingCapabilitiesContextOf(
  items: readonly IPendingPaletteCapability[],
): readonly IPendingCapabilityContextItem[] {
  return items.map(({ palette, capabilities, actions }) => ({ palette, capabilities, actions }));
}

/** Loads pending capability approvals for a set of installed palettes when a host palettes door exists. */
export function usePendingPaletteCapabilities(
  palettesPath: string | null,
  items: readonly IPaletteSummaryRef[],
): readonly IPendingPaletteCapability[] {
  const [pending, setPending] = useState<readonly IPendingPaletteCapability[]>(EMPTY);
  const key = useMemo(
    () => (palettesPath ? items.map((item) => `${item.palette}@${item.version}`).sort().join('\0') : ''),
    [items, palettesPath],
  );

  useEffect(() => {
    if (!palettesPath || !items.length) {
      setPending(EMPTY);
      return undefined;
    }
    const controller = new AbortController();
    let alive = true;
    void Promise.all(items.map(async (item) => {
      const path = paletteCapabilityPath(palettesPath, { palette: item.palette, version: item.version });
      const reply = await paletteRequest<IPaletteCapabilitySnapshot>(path, 'GET', { signal: controller.signal });
      return reply.ok ? pendingCapabilitiesOf(reply.value, item.title) : null;
    })).then((results) => {
      if (!alive) return;
      const found = results.filter((entry): entry is IPendingPaletteCapability => entry !== null);
      setPending(found.length ? found : EMPTY);
    });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [key, palettesPath]);

  return pending;
}

function latestEnabledRefs(
  distributions: readonly IDistributionEntry[],
  disabled: readonly string[],
): IPaletteSummaryRef[] {
  const newest = new Map<string, IDistributionEntry>();
  for (const entry of distributions) {
    if (entry.internal || disabled.includes(entry.namespace)) continue;
    const held = newest.get(entry.namespace);
    if (!held || compareVersions(entry.version, held.version) > 0) newest.set(entry.namespace, entry);
  }
  return [...newest.values()].map((entry) => ({
    palette: entry.namespace,
    title: entry.title,
    version: entry.version,
  }));
}

/** Lazily checks host palette capability consent once catalog distributions are available. */
export function useCatalogPendingCapabilities(
  distributions: readonly IDistributionEntry[] | null,
): readonly IPendingPaletteCapability[] {
  const [host, setHost] = useState<{ readonly palettes: string | null; readonly disabled: readonly string[] } | null>(null);
  const hasDistributions = Boolean(distributions?.length);

  useEffect(() => {
    if (!hasDistributions) return undefined;
    let alive = true;
    void ProjectInfoStore.describe().then((info) => {
      if (alive) {
        setHost({
          palettes: info?.capabilities.palettes ?? null,
          disabled: info?.disabledDistributions ?? [],
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [hasDistributions]);

  const items = useMemo(
    () => (distributions?.length && host?.palettes ? latestEnabledRefs(distributions, host.disabled) : []),
    [distributions, host],
  );
  return usePendingPaletteCapabilities(host?.palettes ?? null, items);
}
