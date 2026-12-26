// The STAND-IN in the preview's own copy of the page: where a block of a disconnected distribution
// or an unexpanded/deleted prefab stands, the agent shows a non-fatal placeholder instead of
// attempting to fetch a missing module script.
import type { IBlueprint } from '@mosetta/core';
import { unitOf, withoutDistributions } from '@mosetta/content/units';
import type { IBlueprintNodeDoc } from '@mosetta/content/units';

function withSlot(nodes: readonly IBlueprintNodeDoc[], slot: string | undefined): IBlueprintNodeDoc[] {
  return nodes.map((node) => {
    const { slot: own, ...rest } = node;
    void own;
    return slot === undefined ? rest : { ...rest, slot };
  });
}

function replaceUnexpandedPrefabs(
  nodes: readonly IBlueprintNodeDoc[],
  agentReference: string,
): { readonly nodes: IBlueprintNodeDoc[]; readonly changed: boolean } {
  let changed = false;
  const out: IBlueprintNodeDoc[] = [];
  for (const node of nodes) {
    const nested = node.children?.length
      ? replaceUnexpandedPrefabs(node.children, agentReference)
      : null;
    const body = nested ? nested.nodes : (node.children ?? []);
    if (unitOf(node.reference) !== null) {
      changed = true;
      out.push({
        id: node.id,
        reference: agentReference,
        ...(node.slot !== undefined ? { slot: node.slot } : {}),
        settings: { standIn: node.reference, standInReason: 'missing-prefab' },
        children: [],
        ssr: false,
      });
      if (body.length) out.push(...withSlot(body, node.slot));
      continue;
    }
    if (nested?.changed) {
      changed = true;
      out.push({ ...node, children: body });
    } else {
      out.push(node);
    }
  }
  return { nodes: out, changed };
}

/** Replaces blocks from disconnected tile palettes and missing/deleted prefabs with preview stand-in placeholders. */
export class PreviewStandInTree {
  static withStandIns(page: IBlueprint, disconnected: readonly string[], agentReference: string): IBlueprint {
    const base = disconnected.length
      ? withoutDistributions(page as unknown as IBlueprintNodeDoc, disconnected, (node) => ({
        id: node.id,
        reference: agentReference,
        ...(node.slot !== undefined ? { slot: node.slot } : {}),
        settings: { standIn: node.reference, standInReason: 'disconnected' },
        children: [],
        ssr: false,
      }))
      : (page as unknown as IBlueprintNodeDoc);
    const children = base.children ?? [];
    if (!children.length) return base as unknown as IBlueprint;
    const replaced = replaceUnexpandedPrefabs(children, agentReference);
    return (replaced.changed ? { ...base, children: replaced.nodes } : base) as unknown as IBlueprint;
  }
}
