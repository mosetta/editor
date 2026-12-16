import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { IEditingState } from '@mosetta/content';
import type { IProjectPrefabs } from '../content/projectPrefabs';
import { TreeViewModel } from './treeViewModel';
import { type ITreeHeights, TreeFoldModel } from './treeFoldModel';

type TRoot = RefObject<HTMLDivElement | null>;

function useTreeHeights(rootRef: TRoot, documentKey: string, moving: boolean): ITreeHeights {
  // Before the first measurement only mount the top level, even on a large page.
  const [heights, setHeights] = useState({ available: 0, node: 1, slot: 1 });
  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = root?.closest<HTMLElement>('[data-tree-panel]');
    if (!root || !panel || moving) return;
    const header = root.querySelector<HTMLElement>('.tree-view__header');
    const first = root.querySelector<HTMLElement>('[data-node-id]');
    if (!header || !first) return;
    function measure(): void {
      if (!panel?.clientHeight || !first?.offsetHeight || !header || root?.hasAttribute('data-tree-dragging')) return;
      const available = panel.clientHeight - header.offsetHeight;
      const node = first.offsetHeight;
      const slot = root?.querySelector<HTMLElement>('[data-slot-of]')?.offsetHeight ?? node;
      setHeights((prev) => prev.available === available && prev.node === node && prev.slot === slot
        ? prev : { available, node, slot });
    }
    measure();
    const Observer = root.ownerDocument.defaultView?.ResizeObserver;
    if (!Observer) return;
    const observer = new Observer(measure);
    observer.observe(panel);
    observer.observe(header);
    observer.observe(first);
    return () => observer.disconnect();
  }, [rootRef, documentKey, moving]);
  return heights;
}

export function useTreeFoldAndFollow(
  state: IEditingState,
  rootRef: TRoot,
  clickedHere: RefObject<string | null>,
  treeOf: IProjectPrefabs['treeOf'],
): { foldedHere: ReadonlySet<string>; toggleFold: (nodeId: string) => void } {
  const { doc, kind, pageName, selectedNodeId, selectionStamp } = state;
  const key = doc ? `${kind}/${pageName}` : '';
  const heights = useTreeHeights(rootRef, key, state.movingNodeId !== null);
  const initial = useMemo(() => TreeFoldModel.initial(state, treeOf, heights),
    [doc, state.declaredSlots, state.selectedSlot, treeOf, heights]);
  const [documents, setDocuments] = useState(() => new Map<string, TreeFoldModel>());
  const model = documents.get(key);
  const foldedHere = useMemo(() => model?.folded(initial) ?? initial, [model, initial]);
  const pendingScroll = useRef<TreeFoldModel | null>(null);
  const path = useMemo(() => doc && selectedNodeId ? TreeViewModel.unfoldTargetsOf(doc, selectedNodeId) : [],
    [doc, selectedNodeId]);
  // Moving the selection or undoing a move can change its path without a new selection stamp.
  const pathKey = JSON.stringify(path);

  function toggleFold(id: string): void {
    if (!doc) return;
    const next = (model ?? new TreeFoldModel()).toggle(doc, id, foldedHere.has(id));
    setDocuments(new Map(documents).set(key, next));
  }

  useLayoutEffect(() => {
    const here = clickedHere.current === selectedNodeId;
    clickedHere.current = null;
    // Starting a move clears selection. Keep the current path intact until a new pick.
    if (!doc || !selectedNodeId || here) return;
    const next = (model ?? new TreeFoldModel()).follow(path);
    pendingScroll.current = next;
    setDocuments(new Map(documents).set(key, next));
  }, [key, selectedNodeId, selectionStamp, pathKey]);

  // Wait for React to mount the revealed rows, including late-arriving prefab parts.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !selectedNodeId || pendingScroll.current !== model) return;
    const row = [...root.querySelectorAll<HTMLElement>('[data-node-id], [data-part-id]')]
      .find((el) => (el.dataset.nodeId ?? el.dataset.partId) === selectedNodeId);
    if (!row) return;
    pendingScroll.current = null;
    (row.querySelector('.tree-view__label') ?? row).scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }, [rootRef, model, foldedHere, selectedNodeId]);

  return { foldedHere, toggleFold };
}
