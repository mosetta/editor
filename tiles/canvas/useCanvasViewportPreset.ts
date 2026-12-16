import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useDi } from '@mosetta/react';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { ensureViewportPreset, ViewportPresets } from './canvasViewportPresets';
import type { IViewportSettings, TViewportPreset } from './canvasViewportPresets';
import { TOP_TAB_HEIGHT } from './canvasSelectionLayout';
import type { IFrameSize } from './canvasFrameWatch';

// Leave six pixels on each side of the control row, plus the inspector tab.
const CONTROL_ROW = 32;
const GAP = 6;
const TOP = GAP + CONTROL_ROW + GAP + TOP_TAB_HEIGHT;
const BOTTOM = 32;

export function screenLayout(mode: TViewportPreset, options: IViewportSettings, stage: IFrameSize, fullscreen: boolean) {
  const framed = mode !== 'responsive' && !fullscreen;
  const choices = framed ? ViewportPresets.choices(mode, options) : [];
  const selected = framed ? choices.find((item) => item.label === options[mode]) : undefined;
  const width = fullscreen ? stage.width : selected?.width ?? options.width ?? stage.width;
  const height = fullscreen ? stage.height : selected?.height ?? options.height ?? stage.height;
  const availableWidth = Math.max(1, stage.width - (framed ? 88 : 0));
  const availableHeight = Math.max(1, stage.height - (framed ? TOP + BOTTOM : 0));
  const fit = (size: IFrameSize): number => Math.min(1, availableWidth / size.width, availableHeight / size.height);
  const own = fit({ width, height });
  const reference = Math.min(own, ...choices.map(fit));
  // Blend the common scale with an individual fit to keep smaller screens legible.
  const automatic = reference + (own - reference) * (mode === 'desktop' ? 0.55 : 0.25);
  const zoomKey = `${width}x${height}`;
  const minScale = Math.min(automatic, Math.max(0.1, own / 3));
  const requested = framed ? options.zoom[zoomKey] : undefined;
  const scale = Math.min(own, Math.max(minScale, requested ?? automatic));
  const x = (stage.width - width * scale) / 2;
  const y = (stage.height - height * scale + (framed ? TOP - BOTTOM : 0)) / 2;
  const controlsTop = Math.max(0, y - TOP_TAB_HEIGHT - GAP - CONTROL_ROW);
  const topRoom = Math.max(0, Math.min(TOP_TAB_HEIGHT, framed ? y - controlsTop - CONTROL_ROW - GAP : y));
  return { framed, choices, width, height, scale, x, y, stage, controlsTop, topRoom, zoomKey, minScale, maxScale: own };
}

export function useCanvasViewportPreset(fullscreen = false) {
  const store = ensureViewportPreset(useDi(DI_CONTAINER_TOKEN));
  const preset = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const options = useSyncExternalStore(store.subscribe, store.settings, store.settings);
  const [element, stageRef] = useState<HTMLDivElement | null>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!element) return;
    const measure = (): void => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (width && height) setStage((prev) => prev.width === width && prev.height === height ? prev : { width, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  const layout = screenLayout(preset, options, stage, fullscreen);
  return { preset, select: store.select, options, configure: store.configure, stageRef, layout };
}

export type TCanvasViewport = ReturnType<typeof useCanvasViewportPreset>;
