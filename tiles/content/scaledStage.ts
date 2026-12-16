// A LIVE SPECIMEN in a card (the Distributions wall, a block's variants): observes viewport
// intersection for bounded lazy mounting and scales the specimen stage to fit the card width
// without ever mutating the card's reserved height (0 layout shifts / CLS).
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { DiContainer } from '@mosetta/di';
import { CARD_STAGE_WIDTH, SPECIMEN_VIEWPORT_HEIGHT } from './previewSize';
import { useMountedTree } from './useMountedTree';
import type { IMountSpec } from './mountedTree';

/** Default stage width a specimen is laid out at when the tile declares no `previewSize`. */
export const STAGE_WIDTH = CARD_STAGE_WIDTH;

export interface IViewportVisibility {
  /** True once the card has entered the viewport (+240px prefetch margin); sticky once true. */
  readonly seen: boolean;
  /** True while the card currently intersects the visible viewport (used for queue priority). */
  readonly visible: boolean;
}

/** Tracks both sticky near-viewport `seen` and live in-viewport `visible` state for a card. */
export function useViewportVisibility(element: RefObject<HTMLElement | null>): IViewportVisibility {
  const [state, setState] = useState<IViewportVisibility>({ seen: false, visible: false });
  useEffect(() => {
    const target = element.current;
    if (!target) return undefined;
    const view = target.ownerDocument.defaultView;
    if (!view?.IntersectionObserver) {
      setState({ seen: true, visible: true });
      return undefined;
    }
    const nearWatch = new view.IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setState((prev) => (prev.seen ? prev : { ...prev, seen: true }));
      }
    }, { rootMargin: '240px' });
    const exactWatch = new view.IntersectionObserver((entries) => {
      const intersecting = entries.some((entry) => entry.isIntersecting);
      setState((prev) => (prev.visible === intersecting ? prev : { seen: prev.seen || intersecting, visible: intersecting }));
    }, { rootMargin: '0px' });
    nearWatch.observe(target);
    exactWatch.observe(target);
    return () => {
      nearWatch.disconnect();
      exactWatch.disconnect();
    };
  }, [element]);
  return state;
}

/** Whether the element has come into sight (with a margin) — once seen, always seen. */
export function useSeen(element: RefObject<HTMLElement | null>): boolean {
  return useViewportVisibility(element).seen;
}

export interface IScaledStageOptions {
  readonly stageWidth?: number;
  readonly viewportHeight?: number;
  readonly parentDi?: DiContainer;
}

/**
 * Mounts the specimen inside the returned stage ref at `stageWidth`, scales it to fit `card`'s
 * width, and detects whether the scaled content exceeds `viewportHeight` (for a soft bottom fade).
 */
export function useScaledStage(
  card: RefObject<HTMLElement | null>,
  spec: IMountSpec | null,
  options: IScaledStageOptions | DiContainer = {},
): {
  stage: React.MutableRefObject<HTMLDivElement | null>;
  failed: boolean;
  ready: boolean;
  scale: number;
  height: number;
  overflows: boolean;
} {
  const normalized: IScaledStageOptions = options && 'stageWidth' in options || 'viewportHeight' in options || 'parentDi' in options
    ? options as IScaledStageOptions
    : { parentDi: options as DiContainer | undefined };
  const stageWidth = normalized.stageWidth ?? STAGE_WIDTH;
  const viewportHeight = normalized.viewportHeight ?? SPECIMEN_VIEWPORT_HEIGHT;
  const { ref: stage, failed, ready } = useMountedTree(spec, normalized.parentDi);
  const [scale, setScale] = useState(0.5);
  const [height, setHeight] = useState(0);
  const mounted = spec !== null;

  useEffect(() => {
    const frame = card.current;
    const element = stage.current;
    if (!frame || !element || typeof ResizeObserver === 'undefined') return undefined;
    const measure = (): void => {
      if (frame.clientWidth <= 0) return;
      const next = Math.min(1, frame.clientWidth / stageWidth);
      setScale(next);
      setHeight(element.scrollHeight * next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(frame);
    measure();
    return () => observer.disconnect();
  }, [card, stage, mounted, stageWidth]);

  return {
    stage,
    failed,
    ready,
    scale,
    height,
    overflows: ready && height > viewportHeight + 4,
  };
}
