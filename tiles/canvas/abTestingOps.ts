// Tree mutation operations for A/B VariantSwitch: 1-click wrap (A original + B deep copy)
// and safe winner rollout unwrap (removing the wrapper and all losing branches cleanly).
import { DEFAULT_SLOT, PageTreeOps } from '@mosetta/content';
import type { EditingSession, IBlueprintNodeDoc, ICatalogEntry, IPageDoc } from '@mosetta/content';
import { AB_VIEW_KEY, AbTestingModel, readBranchViewMap, switchInfoOf } from './abTestingModel';
import type { TWrapTarget } from './abTestingModel';

export type TUnwrapResult
  = | {
    readonly ok: true;
    readonly nextDoc: IPageDoc;
    readonly focusNodeId: string;
    readonly removedBranches: readonly string[];
    readonly winnerCount: number;
  }
  | {
    readonly ok: false;
    readonly code: 'NOT_FOUND' | 'NO_SWITCH' | 'INVALID_BRANCH';
    readonly message: string;
  };

function deepCloneNodes<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function applySlot(node: IBlueprintNodeDoc, slot: string | undefined): IBlueprintNodeDoc {
  const { slot: _old, ...rest } = node;
  if (!slot || slot === DEFAULT_SLOT) return rest;
  return { ...rest, slot };
}

function replaceNodeWithMany(
  node: IBlueprintNodeDoc,
  targetId: string,
  replacements: readonly IBlueprintNodeDoc[],
): IBlueprintNodeDoc {
  const children = node.children ?? [];
  const index = children.findIndex((child) => child.id === targetId);
  if (index >= 0) {
    return { ...node, children: [...children.slice(0, index), ...replacements, ...children.slice(index + 1)] };
  }
  let changed = false;
  const nextChildren = children.map((child) => {
    const updated = replaceNodeWithMany(child, targetId, replacements);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

function finishWrap(
  session: EditingSession,
  options: {
    readonly switchId: string;
    readonly experimentId: string;
    readonly originals: readonly IBlueprintNodeDoc[];
  },
): string {
  const { switchId, experimentId, originals } = options;
  const clonesForB = deepCloneNodes(originals);
  originals.forEach((child, idx) => {
    session.startMove(child.id);
    session.commitMove(switchId, 'A', idx);
  });
  session.selectSlot(switchId, 'B');
  session.pasteNodes(clonesForB);
  const branchBNodeId = session.snapshot().selectedNodeId;
  const switchKey = experimentId || switchId;
  const nextViews = { ...readBranchViewMap(session.snapshot().views), [switchKey]: 'B', [switchId]: 'B' };
  session.setView(AB_VIEW_KEY, nextViews);
  if (branchBNodeId) session.selectNode(branchBNodeId);
  return switchId;
}

/** Pure and session-level wrap/unwrap mutations for A/B VariantSwitch nodes. */
export class AbTestingOps {
  static wrapInSession(
    session: EditingSession,
    switchEntry: ICatalogEntry,
    target: TWrapTarget,
    experimentId = '',
  ): string | null {
    const initial = session.snapshot();
    const doc = initial.doc;
    const descriptor = switchEntry.variantSlotSwitch;
    if (!doc || initial.revision !== null || !descriptor) return null;

    const switchRef = AbTestingModel.blueprintRefOf(switchEntry);
    const switchSettings: Record<string, unknown> = {
      [descriptor.settingKey]: experimentId,
      ...(descriptor.defaultBranchKey ? { [descriptor.defaultBranchKey]: 'A' } : {}),
    };

    if (target.kind === 'node') {
      const node = PageTreeOps.findNode(doc, target.nodeId);
      const parent = node ? PageTreeOps.findParent(doc, target.nodeId) : null;
      if (!node || !parent) return null;
      const slot = node.slot ?? DEFAULT_SLOT;
      const siblings = (parent.children ?? []).filter((child) => (child.slot ?? DEFAULT_SLOT) === slot);
      const index = siblings.findIndex((child) => child.id === node.id);
      if (index < 0) return null;
      session.setInsertionPoint({ parentId: parent.id, slot, index });
      session.insertNode(switchRef, switchSettings);
      const switchId = session.snapshot().selectedNodeId;
      return switchId ? finishWrap(session, { switchId, experimentId, originals: [node] }) : null;
    }

    const contentKids = (doc.children ?? []).filter((child) => (child.slot ?? DEFAULT_SLOT) === DEFAULT_SLOT);
    if (!contentKids.length) return null;
    session.setInsertionPoint({ parentId: doc.id, slot: DEFAULT_SLOT, index: 0 });
    session.insertNode(switchRef, switchSettings);
    const switchId = session.snapshot().selectedNodeId;
    return switchId ? finishWrap(session, { switchId, experimentId, originals: contentKids }) : null;
  }

  static unwrapSwitch(
    doc: IPageDoc,
    switchId: string,
    winnerBranch: string,
    components: readonly ICatalogEntry[],
  ): TUnwrapResult {
    const switchNode = PageTreeOps.findNode(doc, switchId);
    if (!switchNode) return { ok: false, code: 'NOT_FOUND', message: 'This A/B wrapper is no longer on the page.' };
    const descriptor = AbTestingModel.descriptorOf(switchNode.reference, components);
    if (!descriptor) return { ok: false, code: 'NO_SWITCH', message: 'Selected block is not a VariantSwitch.' };
    const parent = PageTreeOps.findParent(doc, switchId);
    if (!parent) return { ok: false, code: 'NO_SWITCH', message: 'Cannot unwrap the page root itself.' };
    const info = switchInfoOf(switchNode, descriptor);
    if (!info.branches.includes(winnerBranch)) {
      return { ok: false, code: 'INVALID_BRANCH', message: `Branch "${winnerBranch}" does not exist on this test.` };
    }
    const winners = (switchNode.children ?? [])
      .filter((child) => (child.slot && child.slot !== DEFAULT_SLOT ? child.slot : DEFAULT_SLOT) === winnerBranch)
      .map((child) => applySlot(child, switchNode.slot));
    const removedBranches = info.branches.filter((branch) => branch !== winnerBranch);
    const unwrapped = replaceNodeWithMany(doc, switchId, winners) as IPageDoc;
    const nextDoc = PageTreeOps.recordAction(doc, { type: 'remove', nodeId: switchId }, unwrapped);
    return {
      ok: true,
      nextDoc,
      focusNodeId: winners[0]?.id ?? parent.id,
      removedBranches,
      winnerCount: winners.length,
    };
  }

  static unwrapInSessionOffline(
    session: EditingSession,
    switchId: string,
    winnerBranch: string,
    components: readonly ICatalogEntry[],
  ): boolean {
    const state = session.snapshot();
    const doc = state.doc;
    if (!doc || state.revision !== null) return false;
    const switchNode = PageTreeOps.findNode(doc, switchId);
    const parent = switchNode ? PageTreeOps.findParent(doc, switchId) : null;
    if (!switchNode || !parent || !AbTestingModel.descriptorOf(switchNode.reference, components)) return false;
    const targetSlot = switchNode.slot ?? DEFAULT_SLOT;
    const siblings = (parent.children ?? []).filter((child) => (child.slot ?? DEFAULT_SLOT) === targetSlot);
    const insertAt = siblings.findIndex((child) => child.id === switchId);
    if (insertAt < 0) return false;
    const winners = (switchNode.children ?? []).filter(
      (child) => (child.slot && child.slot !== DEFAULT_SLOT ? child.slot : DEFAULT_SLOT) === winnerBranch,
    );
    winners.forEach((child, offset) => {
      session.startMove(child.id);
      session.commitMove(parent.id, targetSlot, insertAt + offset);
    });
    session.removeNode(switchId);
    if (winners[0]) session.selectNode(winners[0].id);
    return true;
  }

  static firstChildInBranch(doc: IPageDoc | null, switchId: string, branch: string): string | null {
    if (!doc) return null;
    const sw = PageTreeOps.findNode(doc, switchId);
    const match = (sw?.children ?? []).find(
      (child) => (child.slot && child.slot !== DEFAULT_SLOT ? child.slot : DEFAULT_SLOT) === branch,
    );
    return match?.id ?? null;
  }
}
