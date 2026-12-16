import { TreeViewModel } from './treeViewModel';
import type { EditingSession } from '@mosetta/content';
import { blocksLabel, type EditingNotices } from '../content/editingNotices';

interface IDragRow {
  readonly reference?: string;
  readonly label: string;
  readonly depth: number;
  readonly height: number;
}

export interface ITreeDrag {
  readonly id: string;
  readonly rows: readonly IDragRow[];
  readonly count: number;
  readonly height: number;
}

// Measure the visible outline, including slot titles and expanded prefab parts.
// The model's child count doesn't tell us how tall a folded branch is.
function measureBranch(first: HTMLElement, panel: HTMLElement): ITreeDrag {
  const depth = Number(first.dataset.depth);
  const rows: IDragRow[] = [];
  const cap = Math.max(1, panel.clientHeight / 3);
  let count = 0;
  let height = 0;
  for (let row: Element | null = first; row instanceof HTMLElement; row = row.nextElementSibling) {
    const indent = Number(row.dataset.depth) - depth;
    if (row !== first && !(indent > 0)) break;
    const { reference, slot } = row.dataset;
    if (reference) count++;
    if (height >= cap) continue;
    const size = row.getBoundingClientRect().height;
    rows.push({ reference, label: reference ? TreeViewModel.shortName(reference) : '#' + slot, depth: indent, height: size });
    height += size;
  }
  return { id: first.dataset.nodeId!, rows, count, height: Math.min(height, Math.max(cap, rows[0].height)) };
}

interface IAnchor {
  readonly element: HTMLElement;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}

/** One gesture owns capture, transient layout and scrolling. It never edits the document during preview. */
export class TreeDrag {
  private readonly controller = new AbortController();
  private readonly panel: HTMLElement;
  private readonly view: Window;
  private readonly doc;
  private point: PointerEvent;
  private preview: HTMLElement | null = null;
  private active: HTMLElement | null = null;
  private anchors: IAnchor[] = [];
  private frame = 0;
  private started = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly row: HTMLElement,
    private readonly down: PointerEvent,
    private readonly session: EditingSession,
    private readonly notices: EditingNotices | null,
    private readonly show: (drag: ITreeDrag | null) => void,
  ) {
    this.panel = root.closest<HTMLElement>('[data-tree-panel]') ?? root;
    this.view = root.ownerDocument.defaultView!;
    this.doc = session.snapshot().doc;
    this.point = down;
    const options = { signal: this.controller.signal };
    this.view.addEventListener('pointermove', this.move, options);
    this.view.addEventListener('pointerup', this.release, options);
    this.view.addEventListener('pointercancel', this.cancelPointer, options);
    this.view.addEventListener('blur', this.cancel, options);
    this.view.addEventListener('keydown', this.escape, { ...options, capture: true });
    root.addEventListener('lostpointercapture', this.cancelPointer, options);
  }

  private readonly move = (event: PointerEvent): void => {
    if (event.pointerId !== this.down.pointerId) return;
    this.point = event;
    if (!this.started) {
      if (Math.hypot(event.clientX - this.down.clientX, event.clientY - this.down.clientY) < 5) return;
      if (!this.row.isConnected) return this.cancel();
      this.started = true;
      this.root.setPointerCapture(event.pointerId);
      this.show(measureBranch(this.row, this.panel));
    }
    this.schedule();
  };

  mount(): void {
    this.preview = this.root.querySelector('[data-tree-ghost]');
    this.measure();
    this.update();
  }

  private measure(): void {
    const root = this.root.getBoundingClientRect();
    this.anchors = Array.from(this.root.querySelectorAll<HTMLElement>('[data-move-parent]'), (element) => {
      const rect = element.getBoundingClientRect();
      return {
        element, top: rect.top - root.top, bottom: rect.bottom - root.top,
        left: 8 + Number(element.dataset.depth) * 14,
      };
    });
  }

  private contentTop(): number {
    return this.root.querySelector('.tree-view__header')!.getBoundingClientRect().bottom;
  }

  private target(): HTMLElement | null {
    const { clientX, clientY } = this.point;
    const bounds = this.panel.getBoundingClientRect();
    if (clientX < bounds.left || clientX >= bounds.right || clientY < this.contentTop() || clientY >= bounds.bottom) return null;
    const rect = this.root.getBoundingClientRect();
    const y = clientY - rect.top;
    const x = clientX - rect.left;
    return TreeViewModel.landingAt(this.anchors, x, y)?.element ?? null;
  }

  private place(next: HTMLElement | null): void {
    if (next === this.active) return;
    const reduce = this.view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rows = reduce ? [] : Array.from(this.root.querySelectorAll<HTMLElement>('[data-depth]:not([data-move-parent])'));
    const before = rows.map((row) => row.getBoundingClientRect().top);
    // Finish interrupted transitions against the new layout, not an intermediate transform.
    for (const row of rows) {
      for (const effect of row.getAnimations()) if (effect.id === 'tree-slide') effect.cancel();
    }
    this.active?.removeAttribute('data-landing');
    this.active = next;
    next?.setAttribute('data-landing', '');
    this.root.toggleAttribute('data-tree-landing', !!next);
    this.measure();
    const offsets = rows.map((row, i) => before[i] - row.getBoundingClientRect().top);
    rows.forEach((row, i) => {
      if (offsets[i]) row.animate([{ transform: `translateY(${offsets[i]}px)` }, { transform: 'none' }], {
        id: 'tree-slide', duration: 135, easing: 'ease-out',
      });
    });
  }

  private schedule(): void {
    if (!this.frame) this.frame = this.view.requestAnimationFrame(this.update);
  }

  private readonly update = (): void => {
    if (this.frame) this.view.cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.preview) return;
    const { clientX: x, clientY: y } = this.point;
    const top = this.contentTop();
    const { left, right, bottom } = this.panel.getBoundingClientRect();
    if (x >= left && x < right && y >= top && y < bottom) {
      const delta = Math.max(0, y - bottom + 36) - Math.max(0, top + 36 - y);
      const old = this.panel.scrollTop;
      if (delta) this.panel.scrollTop += delta / 3;
      if (old !== this.panel.scrollTop) this.schedule();
    }
    this.place(this.target());
    this.preview.style.transform = `translate3d(${x + 14}px, ${Math.min(y + 16, this.view.innerHeight - this.preview.offsetHeight - 4)}px, 0)`;
  };

  private readonly release = (event: PointerEvent): void => {
    if (event.pointerId !== this.down.pointerId) return;
    this.point = event;
    const zone = this.started && this.target();
    this.cancel();
    if (!zone || !zone.isConnected || this.session.snapshot().doc !== this.doc) return;
    const { moveParent, moveSlot, moveIndex } = zone.dataset;
    if (TreeViewModel.commitMove(this.session, this.row.dataset.nodeId!, moveParent!, moveSlot!, Number(moveIndex))) {
      this.notices?.show('move', blocksLabel('Moved', 1));
    }
  };

  private readonly escape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
  };

  private readonly cancelPointer = (event: PointerEvent): void => {
    if (event.pointerId === this.down.pointerId && (event.target === this.root || event.type === 'pointercancel')) this.cancel();
  };

  readonly cancel = (): void => {
    if (this.controller.signal.aborted) return;
    this.controller.abort();
    this.view.cancelAnimationFrame(this.frame);
    if (!this.started) return;
    if (this.root.hasPointerCapture(this.down.pointerId)) this.root.releasePointerCapture(this.down.pointerId);
    this.root.removeAttribute('data-tree-landing');
    this.root.style.removeProperty('--tree-gap');
    this.show(null);
  };
}
