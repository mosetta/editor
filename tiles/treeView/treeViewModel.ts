// Pure document/outline tree helpers for the TreeView panel.
import { DEFAULT_SLOT } from '@mosetta/react/internal';
import { parseBlueprintRef } from '@mosetta/runtime/naming';
import { isOutletReference, PageTreeOps, unitOf } from '@mosetta/content';
import type { EditingSession, IBlueprintNodeDoc, IEditingState } from '@mosetta/content';
import { unitOwnerOf } from '@mosetta/content/units';

/** Computes outline labels, slot groups, fold paths, and move-mode exclusions for TreeView. */
export class TreeViewModel {
  static shortName(reference: string): string {
    const unit = unitOf(reference);
    if (unit !== null) return `prefab · ${unit.name}`;
    return parseBlueprintRef(reference)?.tile ?? reference;
  }

  /** Node ids above `id` from root downward; empty for root or unknown id. */
  static ancestorsOf(root: IBlueprintNodeDoc, id: string): string[] {
    const walk = (node: IBlueprintNodeDoc, trail: string[]): string[] | null => {
      if (node.id === id) return trail;
      for (const child of node.children ?? []) {
        const found = walk(child, [...trail, node.id]);
        if (found) return found;
      }
      return null;
    };
    return walk(root, []) ?? [];
  }

  /** Ancestor node ids to unfold so `id` (or its prefab owner) becomes visible in the tree. */
  static unfoldTargetsOf(doc: IBlueprintNodeDoc, id: string): string[] {
    const owner = unitOwnerOf(id);
    return owner === null
      ? TreeViewModel.ancestorsOf(doc, id)
      : [...TreeViewModel.ancestorsOf(doc, owner), owner];
  }

  static hasOutlet(nodes: readonly IBlueprintNodeDoc[]): boolean {
    return nodes.some((node) => isOutletReference(node.reference) || TreeViewModel.hasOutlet(node.children ?? []));
  }

  /** Collects the moving node and its whole subtree so move targets never form cycles. */
  static movingFamilyOf(doc: IBlueprintNodeDoc, movingId: string | null): Set<string> {
    const family = new Set<string>();
    if (!movingId) return family;
    const collect = (node: IBlueprintNodeDoc | null): void => {
      if (!node) return;
      family.add(node.id);
      for (const child of node.children ?? []) collect(child);
    };
    collect(PageTreeOps.findNode(doc, movingId));
    return family;
  }

  /** Builds ordered slot sections for a node, including empty declared slots and a selected slot. */
  static slotSectionsOf(node: IBlueprintNodeDoc, state: IEditingState): Map<string, IBlueprintNodeDoc[]> {
    const sections = new Map<string, IBlueprintNodeDoc[]>();
    for (const child of node.children ?? []) {
      const slotName = !child.slot || child.slot === DEFAULT_SLOT ? DEFAULT_SLOT : child.slot;
      const kids = sections.get(slotName);
      if (kids) kids.push(child);
      else sections.set(slotName, [child]);
    }
    for (const declared of state.declaredSlots) {
      if (declared.parentId === node.id && !sections.has(declared.slot)) sections.set(declared.slot, []);
    }
    const selSlot = state.selectedSlot;
    if (selSlot && selSlot.parentId === node.id && !sections.has(selSlot.slot)) {
      sections.set(selSlot.slot, []);
    }
    return sections;
  }

  static isNoOpMovePosition(kids: readonly IBlueprintNodeDoc[], movingId: string, index: number): boolean {
    return kids[index]?.id === movingId || kids[index - 1]?.id === movingId;
  }

  /** Adjacent nested slots can end on one line. Horizontal intent resolves these ties.
   * Keep the same hit tolerance at both edges after the insertion gap opens. */
  static landingAt<T extends { top: number; bottom: number; left: number }>(
    anchors: readonly T[], x: number, y: number,
  ): T | undefined {
    let best: T | undefined;
    let distance = 16;
    for (const anchor of anchors) {
      const dy = Math.max(anchor.top - y, y - anchor.bottom, 0);
      if (dy > distance) continue;
      if (best && dy === distance && Math.abs(x - best.left) <= Math.abs(x - anchor.left)) continue;
      best = anchor;
      distance = dy;
    }
    return best;
  }

  static acceptsMove(
    state: IEditingState, parentId: string, slot: string, kids: readonly IBlueprintNodeDoc[], movingId: string,
  ): boolean {
    const declared = state.declaredSlots.find((item) => item.parentId === parentId && item.slot === slot);
    if (!declared) return kids.length > 0 && !state.declaredSlots.some((item) => item.parentId === parentId);
    // Capacity is local to the editor. Older hosts supply only the slot identity.
    const max = 'max' in declared ? declared.max : 'many';
    return typeof max !== 'number' || kids.length < max || kids.some((kid) => kid.id === movingId);
  }

  /** Recheck the live document before starting a pointer move or finishing a keyboard move. */
  static commitMove(session: EditingSession, id: string, parentId: string, slot: string, index: number): boolean {
    const state = session.snapshot();
    const { doc, revision, movingNodeId } = state;
    if (!doc || revision !== null || id === doc.id || (movingNodeId && movingNodeId !== id)) return false;
    const parent = PageTreeOps.findNode(doc, parentId);
    const family = TreeViewModel.movingFamilyOf(doc, id);
    if (!parent || !family.size || family.has(parentId)) return false;
    // A selected slot alone can outlive its declaration.
    const kids = TreeViewModel.slotSectionsOf(parent, { ...state, selectedSlot: null }).get(slot);
    if (!kids || !Number.isInteger(index) || index < 0 || index > kids.length) return false;
    if (!TreeViewModel.acceptsMove(state, parentId, slot, kids, id)) return false;
    if (TreeViewModel.isNoOpMovePosition(kids, id, index)) return false;
    if (!movingNodeId) session.startMove(id);
    session.commitMove(parentId, slot, index);
    return session.snapshot().doc !== doc;
  }

  static foldKeyOf(kind: string, pageName: string | null, nodeId: string): string {
    return `${kind}/${pageName ?? ''}/${nodeId}`;
  }

  static foldedIdsForDocument(folded: ReadonlySet<string>, kind: string, pageName: string | null): Set<string> {
    const prefix = `${kind}/${pageName ?? ''}/`;
    const result = new Set<string>();
    for (const key of folded) {
      if (key.startsWith(prefix)) result.add(key.slice(prefix.length));
    }
    return result;
  }
}
