// Pure read/discovery model for visual A/B testing in the editor:
// discovers connected `variantSlotSwitch` tiles, inspects active VariantSwitch nodes and branches,
// tracks active preview branches via `EditingSession.views`, and prunes preview trees without iframe reloads.
import { compareVersions, DEFAULT_SLOT, PageTreeOps } from '@mosetta/content';
import type { EditingSession, IBlueprintNodeDoc, ICatalogEntry, IPageDoc } from '@mosetta/content';
import type { IVariantSlotSwitch } from '@mosetta/core';
import { formatBlueprintRef, formatTileId, parseBlueprintRef } from '@mosetta/runtime/naming';
import { isPartId } from '../content/prefabParts';

/** Key in `EditingSession.state.views` storing active preview branches by switch key. */
export const AB_VIEW_KEY = 'mosetta.ab';

/** Default branch slots created when wrapping a node in 1 click. */
export const DEFAULT_AB_BRANCHES = ['A', 'B'] as const;

/** First-party experiments palette namespace. */
export const EXPERIMENTS_PALETTE = '@mosetta/experiments';

export interface IVariantSwitchInfo {
  readonly nodeId: string;
  readonly reference: string;
  readonly descriptor: IVariantSlotSwitch;
  readonly experimentId: string;
  readonly label: string;
  readonly switchKey: string;
  readonly defaultBranch: string;
  readonly branches: readonly string[];
  readonly childCountByBranch: Readonly<Record<string, number>>;
}

export interface IEnclosingVariantBranch {
  readonly switchId: string;
  readonly switchKey: string;
  readonly branch: string;
  readonly activeBranch: string;
  readonly isActive: boolean;
  readonly isSwitchSelf: boolean;
  readonly experimentId: string;
  readonly label: string;
}

export type TWrapTarget
  = | { readonly kind: 'node'; readonly nodeId: string; readonly label: string }
    | { readonly kind: 'root'; readonly label: string };

function canonicalTileId(reference: string): string | null {
  const parsed = parseBlueprintRef(reference);
  return parsed ? formatTileId({ pkg: parsed.pkg, version: parsed.version, tile: parsed.tile, facet: 'component' }) : null;
}

function shortTileName(reference: string): string {
  return parseBlueprintRef(reference)?.tile ?? reference;
}

export function readBranchViewMap(views: Readonly<Record<string, unknown>>): Readonly<Record<string, string>> {
  const raw = views[AB_VIEW_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value.length > 0) out[key] = value;
  }
  return out;
}

function sortedBranches(childSlots: readonly string[], defaultBranch: string): string[] {
  const seen = new Set<string>(childSlots);
  if (defaultBranch && defaultBranch !== DEFAULT_SLOT) seen.add(defaultBranch);
  if (seen.size === 0) return [...DEFAULT_AB_BRANCHES];
  const ordered: string[] = [];
  for (const name of ['A', 'B', 'C']) {
    if (seen.has(name)) {
      ordered.push(name);
      seen.delete(name);
    }
  }
  for (const name of [...seen].sort()) ordered.push(name);
  return ordered;
}

function experimentLabelOf(experimentId: string): string {
  if (!experimentId) return 'Unlinked A/B';
  const colon = experimentId.indexOf(':');
  return colon >= 0 && colon < experimentId.length - 1 ? experimentId.slice(colon + 1) : experimentId;
}

export function switchInfoOf(node: IBlueprintNodeDoc, descriptor: IVariantSlotSwitch): IVariantSwitchInfo {
  const rawExp = node.settings?.[descriptor.settingKey];
  const experimentId = typeof rawExp === 'string' ? rawExp.trim() : '';
  const rawDefault = descriptor.defaultBranchKey ? node.settings?.[descriptor.defaultBranchKey] : undefined;
  const defaultBranch = typeof rawDefault === 'string' && rawDefault.trim() ? rawDefault.trim() : 'A';
  const counts: Record<string, number> = {};
  const childSlots: string[] = [];
  for (const child of node.children ?? []) {
    const slot = child.slot && child.slot !== DEFAULT_SLOT ? child.slot : DEFAULT_SLOT;
    childSlots.push(slot);
    counts[slot] = (counts[slot] ?? 0) + 1;
  }
  const branches = sortedBranches(childSlots, defaultBranch);
  for (const branch of branches) {
    if (counts[branch] === undefined) counts[branch] = 0;
  }
  return {
    nodeId: node.id,
    reference: node.reference,
    descriptor,
    experimentId,
    label: experimentLabelOf(experimentId),
    switchKey: experimentId || node.id,
    defaultBranch: branches.includes(defaultBranch) ? defaultBranch : (branches[0] ?? 'A'),
    branches,
    childCountByBranch: counts,
  };
}

/** Pure discovery, view-state, and preview-pruning helpers for A/B VariantSwitch nodes. */
export class AbTestingModel {
  static descriptorOf(reference: string, components: readonly ICatalogEntry[]): IVariantSlotSwitch | null {
    const exactId = canonicalTileId(reference);
    if (exactId) {
      const exact = components.find((entry) => entry.id === exactId && entry.variantSlotSwitch?.settingKey);
      if (exact?.variantSlotSwitch) return exact.variantSlotSwitch;
    }
    const parsed = parseBlueprintRef(reference);
    if (!parsed) return null;
    const byTile = components.find(
      (entry) => entry.reference.namespace === parsed.pkg
        && entry.reference.name === parsed.tile
        && Boolean(entry.variantSlotSwitch?.settingKey),
    );
    return byTile?.variantSlotSwitch ?? null;
  }

  static findSwitchEntry(components: readonly ICatalogEntry[]): ICatalogEntry | null {
    const candidates = components.filter((entry) => Boolean(entry.variantSlotSwitch?.settingKey) && !entry.internal);
    if (!candidates.length) return null;
    const firstParty = candidates.filter((entry) => entry.reference.namespace === EXPERIMENTS_PALETTE);
    const pool = firstParty.length ? firstParty : candidates;
    return [...pool].sort((a, b) => compareVersions(b.reference.version, a.reference.version))[0] ?? null;
  }

  static blueprintRefOf(entry: ICatalogEntry): string {
    return formatBlueprintRef({
      pkg: entry.reference.namespace,
      version: entry.reference.version,
      tile: entry.reference.name,
    });
  }

  static experimentsPaletteVersion(components: readonly ICatalogEntry[], reference?: string): string | null {
    if (reference) {
      const parsed = parseBlueprintRef(reference);
      if (parsed?.pkg === EXPERIMENTS_PALETTE) return parsed.version;
    }
    const entries = components.filter((entry) => entry.reference.namespace === EXPERIMENTS_PALETTE);
    if (!entries.length) return null;
    return [...entries].sort((a, b) => compareVersions(b.reference.version, a.reference.version))[0]?.reference.version ?? null;
  }

  static collectSwitches(doc: IBlueprintNodeDoc | null, components: readonly ICatalogEntry[]): IVariantSwitchInfo[] {
    if (!doc) return [];
    const found: IVariantSwitchInfo[] = [];
    const walk = (node: IBlueprintNodeDoc): void => {
      const descriptor = AbTestingModel.descriptorOf(node.reference, components);
      if (descriptor) found.push(switchInfoOf(node, descriptor));
      for (const child of node.children ?? []) walk(child);
    };
    walk(doc);
    return found;
  }

  static activeBranchOf(sw: IVariantSwitchInfo, views: Readonly<Record<string, unknown>>): string {
    const map = readBranchViewMap(views);
    const picked = map[sw.switchKey] ?? map[sw.nodeId];
    return picked && sw.branches.includes(picked) ? picked : sw.defaultBranch;
  }

  static nextViewsWithBranch(
    views: Readonly<Record<string, unknown>>,
    sw: IVariantSwitchInfo,
    branch: string,
  ): Record<string, string> {
    const next: Record<string, string> = { ...readBranchViewMap(views), [sw.switchKey]: branch };
    if (sw.nodeId !== sw.switchKey) next[sw.nodeId] = branch;
    return next;
  }

  static setActiveBranch(session: EditingSession, sw: IVariantSwitchInfo, branch: string): void {
    session.setView(AB_VIEW_KEY, AbTestingModel.nextViewsWithBranch(session.snapshot().views, sw, branch));
  }

  static findEnclosingBranch(
    doc: IBlueprintNodeDoc | null,
    nodeId: string | null,
    components: readonly ICatalogEntry[],
    views: Readonly<Record<string, unknown>>,
  ): IEnclosingVariantBranch | null {
    if (!doc || !nodeId) return null;
    const walk = (node: IBlueprintNodeDoc, enclosing: IEnclosingVariantBranch | null): IEnclosingVariantBranch | null => {
      const descriptor = AbTestingModel.descriptorOf(node.reference, components);
      const info = descriptor ? switchInfoOf(node, descriptor) : null;
      const activeBranch = info ? AbTestingModel.activeBranchOf(info, views) : null;
      if (node.id === nodeId) {
        if (!info || !activeBranch) return enclosing;
        return {
          switchId: info.nodeId,
          switchKey: info.switchKey,
          branch: activeBranch,
          activeBranch,
          isActive: true,
          isSwitchSelf: true,
          experimentId: info.experimentId,
          label: info.label,
        };
      }
      for (const child of node.children ?? []) {
        const slot = child.slot && child.slot !== DEFAULT_SLOT ? child.slot : DEFAULT_SLOT;
        const nextEnclosing: IEnclosingVariantBranch | null = info && activeBranch
          ? {
            switchId: info.nodeId,
            switchKey: info.switchKey,
            branch: slot,
            activeBranch,
            isActive: slot === activeBranch,
            isSwitchSelf: false,
            experimentId: info.experimentId,
            label: info.label,
          }
          : enclosing;
        const hit = walk(child, nextEnclosing);
        if (hit) return hit;
      }
      return null;
    };
    return walk(doc, null);
  }

  static canWrapTarget(
    doc: IPageDoc | null,
    selectedNodeId: string | null,
    components: readonly ICatalogEntry[],
  ): TWrapTarget | null {
    if (!doc || !AbTestingModel.findSwitchEntry(components)) return null;
    if (selectedNodeId && isPartId(selectedNodeId)) return null;
    if (selectedNodeId && selectedNodeId !== doc.id) {
      const node = PageTreeOps.findNode(doc, selectedNodeId);
      if (!node || AbTestingModel.descriptorOf(node.reference, components)) return null;
      return { kind: 'node', nodeId: node.id, label: shortTileName(node.reference) };
    }
    const contentKids = (doc.children ?? []).filter((child) => (child.slot ?? DEFAULT_SLOT) === DEFAULT_SLOT);
    if (!contentKids.length) return null;
    if (contentKids.length === 1 && AbTestingModel.descriptorOf(contentKids[0].reference, components)) return null;
    return { kind: 'root', label: 'page content' };
  }

  static pruneDocumentForPreview(
    doc: IPageDoc,
    components: readonly ICatalogEntry[],
    views: Readonly<Record<string, unknown>>,
  ): IPageDoc {
    const visit = (node: IBlueprintNodeDoc): IBlueprintNodeDoc => {
      const children = node.children ?? [];
      if (!children.length) return node;
      const descriptor = AbTestingModel.descriptorOf(node.reference, components);
      const activeBranch = descriptor ? AbTestingModel.activeBranchOf(switchInfoOf(node, descriptor), views) : null;
      let changed = false;
      const nextChildren: IBlueprintNodeDoc[] = [];
      for (const child of children) {
        const slot = child.slot && child.slot !== DEFAULT_SLOT ? child.slot : DEFAULT_SLOT;
        if (activeBranch !== null && slot !== activeBranch) {
          changed = true;
          continue;
        }
        const visited = visit(child);
        if (visited !== child) changed = true;
        nextChildren.push(visited);
      }
      return changed ? { ...node, children: nextChildren } : node;
    };
    return visit(doc) as IPageDoc;
  }

  static suggestExperimentKey(pageName: string | null, label: string): string {
    const raw = `${pageName ?? 'page'}_${label}_ab`
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^[^a-z]+/, '')
      .replace(/_+/g, '_')
      .slice(0, 64)
      .replace(/[_-]+$/, '');
    return raw || 'page_ab_test';
  }
}
