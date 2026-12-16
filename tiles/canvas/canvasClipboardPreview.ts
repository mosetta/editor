import { DEFAULT_SLOT } from '@mosetta/content';
import type { IBlueprintNodeDoc } from '@mosetta/content';

interface IClipboardRow {
  readonly depth: number;
  readonly slot: string | null;
  readonly reference: string;
  readonly id: string;
}

const MAX_ROWS = 14;

/** One row per node, with its incoming slot on the same line. Count the entire forest. */
export function clipboardPreview(blocks: readonly IBlueprintNodeDoc[]) {
  const rows: IClipboardRow[] = [];
  let count = 0;
  const visit = (node: IBlueprintNodeDoc, depth: number): void => {
    count += 1;
    if (rows.length < MAX_ROWS) {
      rows.push({
        depth,
        slot: node.slot ?? (depth ? DEFAULT_SLOT : null),
        reference: node.reference,
        id: node.id,
      });
    }
    for (const child of node.children) visit(child, depth + 1);
  };
  for (const root of blocks) visit(root, 0);
  return { rows, count, more: count - rows.length };
}
