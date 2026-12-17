// Windowed virtualized grid for Media 2.0: renders only visible rows (+ overscan) even at 1,000+ items
// and triggers infinite pagination as the user scrolls near the end.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';

const MIN_CARD_WIDTH = 204;
const GRID_GAP = 14;
const CARD_BODY_HEIGHT = 122;
const OVERSCAN_ROWS = 2;
const DEFAULT_VIEWPORT_HEIGHT = 900;
const DEFAULT_CONTAINER_WIDTH = 960;

interface IMediaVirtualGridProps<T> {
  readonly items: readonly T[];
  readonly keyOf: (item: T) => string;
  readonly renderItem: (item: T) => ReactElement;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly onLoadMore: () => void;
  readonly busy?: boolean;
}

function findScrollContainer(el: HTMLElement | null): HTMLElement | Window {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return window;
}

export function MediaVirtualGrid<T>({
  items,
  keyOf,
  renderItem,
  hasMore,
  loadingMore,
  onLoadMore,
  busy = false,
}: IMediaVirtualGridProps<T>): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_CONTAINER_WIDTH);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const measureWidth = (): void => {
      const next = el.clientWidth;
      if (next > 0) setWidth(next);
    };
    measureWidth();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measureWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const scroller = findScrollContainer(el);
    let raf = 0;
    const updateScroll = (): void => {
      raf = 0;
      if (scroller === window) {
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || DEFAULT_VIEWPORT_HEIGHT;
        setViewportHeight(vh);
        setScrollTop(Math.max(0, -rect.top));
      } else {
        const container = scroller as HTMLElement;
        const vh = container.clientHeight || DEFAULT_VIEWPORT_HEIGHT;
        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        setViewportHeight(vh);
        setScrollTop(Math.max(0, containerRect.top - elRect.top));
      }
    };
    const schedule = (): void => {
      if (!raf) raf = window.requestAnimationFrame(updateScroll);
    };
    updateScroll();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  const columns = Math.max(1, Math.floor((width + GRID_GAP) / (MIN_CARD_WIDTH + GRID_GAP)));
  const cardWidth = Math.max(MIN_CARD_WIDTH, (width - GRID_GAP * (columns - 1)) / columns);
  const cardHeight = Math.ceil((cardWidth * 10) / 16) + CARD_BODY_HEIGHT;
  const rowHeight = cardHeight + GRID_GAP;
  const totalRows = Math.ceil(items.length / columns);
  const totalHeight = Math.max(0, totalRows * rowHeight - (totalRows > 0 ? GRID_GAP : 0));

  const { startRow, endRow, visibleItems } = useMemo(() => {
    const first = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN_ROWS);
    const visibleCount = Math.ceil(viewportHeight / rowHeight) + OVERSCAN_ROWS * 2;
    const last = Math.min(totalRows, first + Math.max(4, visibleCount));
    const startIndex = first * columns;
    const endIndex = Math.min(items.length, last * columns);
    return { startRow: first, endRow: last, visibleItems: items.slice(startIndex, endIndex) };
  }, [items, columns, scrollTop, viewportHeight, totalRows, rowHeight]);

  useEffect(() => {
    if (!hasMore || loadingMore || totalRows === 0) return;
    if (endRow >= totalRows - 1) onLoadMore();
  }, [hasMore, loadingMore, endRow, totalRows, onLoadMore]);

  const offsetY = startRow * rowHeight;

  return (
    <div ref={hostRef} className="wb-media__virtual-host" data-test-id="media-virtual-grid"
         aria-busy={busy} inert={busy || undefined}>
      <div className="wb-media__virtual-spacer" style={{ height: `${totalHeight}px` }}>
        <div
          className="wb-media__grid wb-media__grid--windowed"
          style={{
            transform: `translateY(${offsetY}px)`,
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gridAutoRows: `${cardHeight}px`,
          }}
        >
          {visibleItems.map((item) => <div key={keyOf(item)} className="wb-media__cell">{renderItem(item)}</div>)}
        </div>
      </div>
      {hasMore && (
        <div className="wb-media__more">
          <button type="button" className="wb-button" data-test-id="media-load-more"
                  disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? 'Loading more…' : 'Load more'}
          </button>
        </div>
      )}
    </div>
  );
}
