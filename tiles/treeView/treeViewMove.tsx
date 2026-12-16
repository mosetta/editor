import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement, RefObject } from 'react';
import type { EditingSession, IEditingState } from '@mosetta/content';
import type { EditingNotices } from '../content/editingNotices';
import { TreeDrag, type ITreeDrag } from './treeDrag';
import { TreeIcon, type TreeIconResolver } from './treeViewIcons';

export function TreeDragPreview({ drag, icons }: { drag: ITreeDrag; icons: TreeIconResolver }): ReactElement {
  return (
    <div className="tree-view__ghost" data-tree-ghost data-test-id="tree-drag-preview" aria-hidden="true"
         style={{ height: drag.height }}>
      {drag.rows.map((row, index) => (
        <div key={index} style={{ height: row.height, paddingLeft: 8 + row.depth * 14 }}>
          <TreeIcon icons={icons} reference={row.reference} slot={!row.reference} />
          {row.label}
          {!index && drag.count > 1 && <strong>{drag.count}</strong>}
        </div>
      ))}
    </div>
  );
}

export function useTreeMove(
  root: RefObject<HTMLDivElement | null>, session: EditingSession, state: IEditingState, notices: EditingNotices | null,
) {
  const gesture = useRef<TreeDrag | null>(null);
  const [drag, setDrag] = useState<ITreeDrag | null>(null);
  const keyboardSource = useRef<string | null>(null);
  useLayoutEffect(() => () => gesture.current?.cancel(), [session, state.doc, state.revision]);
  useLayoutEffect(() => {
    if (!root.current || !drag) return;
    root.current.style.setProperty('--tree-gap', `${drag.height}px`);
    gesture.current?.mount();
  }, [drag, root]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (state.movingNodeId) {
      keyboardSource.current = state.movingNodeId;
      const first = el.querySelector<HTMLButtonElement>('[data-test-id="tree-move-tip"]');
      if (first) first.focus();
      else session.cancelMove();
    } else if (keyboardSource.current) {
      const row = [...el.querySelectorAll<HTMLElement>('[data-node-id]')].find((item) => item.dataset.nodeId === keyboardSource.current);
      row?.querySelector<HTMLButtonElement>('[data-action="move"]')?.focus();
      keyboardSource.current = null;
    }
  }, [state.movingNodeId, root, session]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (drag && ['Tab', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      return;
    }
    if (!state.movingNodeId) return;
    const tips = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-test-id="tree-move-tip"]')];
    const current = tips.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    const positions: Record<string, number> = { ArrowUp: current - 1, ArrowDown: current + 1, Home: 0, End: tips.length - 1 };
    if (positions[event.key] === undefined) return;
    event.preventDefault();
    tips[positions[event.key]]?.focus();
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (!event.isPrimary || event.button || event.ctrlKey || event.metaKey || state.revision !== null || state.movingNodeId) return;
    const el = event.target as Element;
    if (el.closest('a, input, button:not([data-action="move"])')) return;
    const row = el.closest<HTMLElement>('[data-node-id]');
    if (!row || row.dataset.nodeId === state.doc?.id) return;
    gesture.current?.cancel();
    gesture.current = new TreeDrag(event.currentTarget, row, event.nativeEvent, session, notices, setDrag);
  }

  return { drag, onPointerDown, onKeyDown };
}
