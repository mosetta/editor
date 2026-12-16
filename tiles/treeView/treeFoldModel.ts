import { isOutletReference, type IBlueprintNodeDoc, type IEditingState } from '@mosetta/content';
import type { IProjectPrefabs } from '../content/projectPrefabs';
import { TreeViewModel } from './treeViewModel';

export interface ITreeHeights {
  readonly available: number;
  readonly node: number;
  readonly slot: number;
}

// The read-only parts expand together with their owner. The outlet is itself a
// row, but what goes into it is already counted in the owner's slot sections.
function countParts(nodes: readonly IBlueprintNodeDoc[]): number {
  let count = nodes.length;
  for (const part of nodes) {
    if (!isOutletReference(part.reference)) count += countParts(part.children ?? []);
  }
  return count;
}

/** Fold decisions for a single document. Only manual choices survive the next canvas pick. */
export class TreeFoldModel {
  constructor(
    private readonly userPinned: ReadonlyMap<string, 'open' | 'closed'> = new Map(),
    private readonly following: readonly string[] = [],
  ) {}

  /** Charge the whole breadth of a level before revealing any of its children.
   * The root is always open, even when its immediate children alone overflow. */
  static initial(
    state: IEditingState,
    treeOf: IProjectPrefabs['treeOf'],
    heights: ITreeHeights,
  ): ReadonlySet<string> {
    const folded = new Set<string>();
    if (!state.doc) return folded;
    const slotOwners = new Set(state.declaredSlots.map((slot) => slot.parentId));
    if (state.selectedSlot) slotOwners.add(state.selectedSlot.parentId);
    let remaining = heights.available - heights.node;
    let level: IBlueprintNodeDoc[] = [state.doc];
    while (level.length) {
      const next: IBlueprintNodeDoc[] = [];
      const branches: string[] = [];
      for (const node of level) {
        const children = node.children ?? [];
        const prefab = treeOf(node.reference);
        if (!children.length && !slotOwners.has(node.id) && !prefab) continue;
        branches.push(node.id);
        next.push(...children);
        // Below the cutoff only record branch IDs. Opening one later reveals one level.
        if (remaining < 0) continue;
        const slots = TreeViewModel.slotSectionsOf(node, state).size;
        const parts = prefab ? countParts(prefab.doc.children) : 0;
        remaining -= slots * heights.slot + (children.length + parts) * heights.node;
      }
      if (remaining < 0 && level[0] !== state.doc) {
        for (const id of branches) folded.add(id);
      }
      level = next;
    }
    return folded;
  }

  folded(initial: ReadonlySet<string>): ReadonlySet<string> {
    const folded = new Set(initial);
    for (const [id, choice] of this.userPinned) {
      if (choice === 'closed') folded.add(id);
      else folded.delete(id);
    }
    for (const id of this.following) folded.delete(id);
    return folded;
  }

  follow(ancestors: readonly string[]): TreeFoldModel {
    return new TreeFoldModel(this.userPinned, ancestors);
  }

  toggle(doc: IBlueprintNodeDoc, id: string, wasFolded: boolean): TreeFoldModel {
    const pinned = new Map(this.userPinned);
    pinned.set(id, wasFolded ? 'open' : 'closed');
    // A branch opened inside a temporary path must still be reachable after the next pick.
    if (wasFolded) {
      for (const parent of TreeViewModel.ancestorsOf(doc, id)) pinned.set(parent, 'open');
    }
    return new TreeFoldModel(pinned, this.following.filter((ancestor) => ancestor !== id));
  }
}
