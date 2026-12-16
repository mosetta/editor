import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement, ReactNode, RefObject } from 'react';
import { TREE_WIDTH_MAX, TREE_WIDTH_MIN } from '../workbench/workspaceStorage';

interface ITreePanelProps {
  readonly children: ReactNode;
  readonly embedded?: boolean;
  readonly hidden?: boolean;
  readonly pending?: boolean;
  readonly width: number;
  readonly defaultWidth: number;
  readonly onCommit: (width: number) => void;
}

// Leave space for the canvas and the handle. A narrow window temporarily constrains
// the panel without replacing the user's saved width when the window grows again.
function usePanelBounds(panel: RefObject<HTMLElement | null>): number {
  const [maximum, setMaximum] = useState(TREE_WIDTH_MAX);
  useLayoutEffect(() => {
    const tree = panel.current;
    const desk = tree?.parentElement;
    const view = tree?.ownerDocument.defaultView;
    if (!tree || !desk || !view?.ResizeObserver) return undefined;
    function fitDesk(width: number): void {
      const room = Math.floor(width) - 320 - 6;
      setMaximum(Math.max(TREE_WIDTH_MIN, Math.min(TREE_WIDTH_MAX, room)));
    }
    fitDesk(desk.clientWidth);
    const observer = new view.ResizeObserver(([entry]) => fitDesk(entry.contentRect.width));
    observer.observe(desk);
    return () => observer.disconnect();
  }, [panel]);
  return maximum;
}

// A narrow canvas can wrap its tools onto a second line. Follow the visible
// toolbar, including canvases mounted lazily and tabs kept alive offscreen.
function useToolbarHeight(panel: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const tree = panel.current;
    const canvases = tree?.parentElement?.querySelector('[data-tree-canvases]');
    const view = tree?.ownerDocument.defaultView;
    if (!tree || !canvases || !view?.ResizeObserver) return undefined;
    const resize = new view.ResizeObserver((entries) => {
      for (const entry of entries) {
        const height = entry.borderBoxSize[0]?.blockSize;
        if (height) tree.style.setProperty('--mosetta-tree-toolbar-height', `${height}px`);
      }
    });
    function observeBars(root: Element): void {
      if (root.matches('.canvas-view__toolbar')) resize.observe(root);
      for (const bar of root.querySelectorAll('.canvas-view__toolbar')) resize.observe(bar);
    }
    observeBars(canvases);
    const mount = new view.MutationObserver((records) => {
      for (const record of records) {
        for (const added of record.addedNodes) if (added.nodeType === 1) observeBars(added as Element);
      }
    });
    mount.observe(canvases, { childList: true, subtree: true });
    return () => {
      mount.disconnect();
      resize.disconnect();
    };
  }, [panel]);
}

export function TreePanel({ children, embedded, hidden, pending, width, defaultWidth, onCommit }: ITreePanelProps): ReactElement {
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const maximum = usePanelBounds(panel);
  useToolbarHeight(panel);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const prefix = embedded ? 'mosetta-embedded-editor' : 'workbench';

  function fit(value: number): number {
    return Math.max(TREE_WIDTH_MIN, Math.min(maximum, Math.round(value)));
  }
  const visibleWidth = fit(preview ?? width);

  function start(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: visibleWidth };
    setPreview(visibleWidth);
  }

  function move(event: PointerEvent<HTMLDivElement>): void {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    setPreview(fit(current.startWidth + event.clientX - current.startX));
  }

  function stop(event: PointerEvent<HTMLDivElement>): void {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setPreview(null);
    if (event.type === 'pointerup' && event.clientX !== current.startX) {
      onCommit(fit(current.startWidth + event.clientX - current.startX));
    }
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (drag.current) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = visibleWidth - 10; break;
      case 'ArrowRight': next = visibleWidth + 10; break;
      case 'Home': next = TREE_WIDTH_MIN; break;
      case 'End': next = maximum; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    onCommit(fit(next));
  }

  return (
    <>
      <aside ref={panel}
             id={id}
             className={`${prefix}__tree${hidden ? ' workbench__pane--hidden' : ''}`}
             data-test-id={embedded ? 'embedded-editor-tree' : 'workbench-tree'}
             data-tree-panel
             data-tree-pending={pending || undefined}
             data-tree-width={visibleWidth}
             style={{ width: visibleWidth }}>
        {children}
      </aside>
      {!hidden && (
        <div className={`${prefix}__splitter`}
             role="separator"
             tabIndex={0}
             aria-controls={id}
             aria-orientation="vertical"
             aria-label="Resize the tree"
             aria-valuenow={visibleWidth}
             aria-valuemin={TREE_WIDTH_MIN}
             aria-valuemax={maximum}
             aria-valuetext={`${visibleWidth} pixels`}
             data-test-id={embedded ? 'embedded-editor-splitter' : 'workbench-splitter'}
             data-tree-resizing={preview !== null || undefined}
             data-tooltip="Drag or press ← / → to resize the tree. Double-click to reset."
             onKeyDown={resizeByKey}
             onDoubleClick={() => onCommit(defaultWidth)}
             onPointerDown={start}
             onPointerMove={move}
             onPointerUp={stop}
             onPointerCancel={stop}
             onLostPointerCapture={stop} />
      )}
    </>
  );
}
