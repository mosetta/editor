// Full-width zoom modal for inspecting large or wide tile previews from the palette wall.
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { ICatalogEntry } from '@mosetta/content';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { usePlatformTheme } from '@mosetta/ui';
import type { IMountSpec } from './mountedTree';
import {
  CARD_STAGE_WIDTH,
  COMPACT_STAGE_WIDTH,
  WIDE_STAGE_WIDTH,
} from './previewSize';
import type { IResolvedPreviewSize } from './previewSize';
import { useMountedTree } from './useMountedTree';

export interface IZoomedSpecimen {
  readonly component: ICatalogEntry;
  readonly spec: IMountSpec;
  readonly previewSize: IResolvedPreviewSize;
  readonly trigger?: HTMLElement | null;
}

type TZoomWidthChoice = 'declared' | 'compact' | 'card' | 'wide' | 'full';

const WIDTH_CHOICES: readonly { readonly id: Exclude<TZoomWidthChoice, 'declared'>; readonly label: string; readonly width: number | null }[] = [
  { id: 'compact', label: '320px', width: COMPACT_STAGE_WIDTH },
  { id: 'card', label: '520px', width: CARD_STAGE_WIDTH },
  { id: 'wide', label: '1024px', width: WIDE_STAGE_WIDTH },
  { id: 'full', label: 'Full', width: null },
];

function initialChoiceFor(size: IResolvedPreviewSize): TZoomWidthChoice {
  if (size.preset === 'compact' || size.preset === 'card' || size.preset === 'wide') return size.preset;
  return 'declared';
}

function targetWidthOf(choice: TZoomWidthChoice, declared: IResolvedPreviewSize): number | null {
  if (choice === 'declared') return declared.width;
  const hit = WIDTH_CHOICES.find((item) => item.id === choice);
  return hit ? hit.width : declared.width;
}

/**
 * Accessible full-width preview dialog portalled to `document.body`, respecting dark/light theme
 * and scaling wide stages cleanly on narrow viewports so nothing is clipped.
 */
export function PreviewZoomModal({ item, onClose, onOpenBlock }: {
  readonly item: IZoomedSpecimen;
  readonly onClose: () => void;
  readonly onOpenBlock: () => void;
}): ReactElement | null {
  const self = useComponent().reference;
  const { theme } = usePlatformTheme('dark');
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const { ref: stageRef, failed, ready } = useMountedTree(item.spec);
  const [choice, setChoice] = useState<TZoomWidthChoice>(() => initialChoiceFor(item.previewSize));
  const [availableWidth, setAvailableWidth] = useState<number>(0);
  const [stageHeight, setStageHeight] = useState<number>(0);

  useEffect(() => {
    setChoice(initialChoiceFor(item.previewSize));
  }, [item.component.id, item.previewSize]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      item.trigger?.focus?.();
    };
  }, [onClose, item.trigger]);

  useEffect(() => {
    const el = canvasRef.current;
    const stage = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measure = (): void => {
      setAvailableWidth(Math.max(0, el.clientWidth - 32));
      if (stage) setStageHeight(stage.scrollHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (stage) observer.observe(stage);
    measure();
    return () => observer.disconnect();
  }, [stageRef, ready, choice]);

  if (typeof document === 'undefined') return null;

  const chosenWidth = targetWidthOf(choice, item.previewSize);
  const stageWidth = chosenWidth ?? Math.max(COMPACT_STAGE_WIDTH, availableWidth || WIDE_STAGE_WIDTH);
  const scale = availableWidth > 0 && stageWidth > availableWidth ? availableWidth / stageWidth : 1;
  const scaledWidth = Math.round(stageWidth * scale);
  const scaledHeight = scale < 1 && stageHeight > 0 ? `${Math.ceil(stageHeight * scale)}px` : undefined;
  const scalePct = Math.round(scale * 100);
  const minHeight = item.previewSize.height ? `${Math.round(item.previewSize.height * scale)}px` : undefined;

  return createPortal(
    <div className={tileScopeClass(self)}
         data-theme={theme}
         style={{ display: 'contents' }}>
      <div className="preview-zoom__overlay"
           data-test-id="specimen-zoom-overlay"
           data-theme={theme}
           onClick={(e) => {
             if (e.target === e.currentTarget) onClose();
           }}>
        <div className="preview-zoom__dialog"
             role="dialog"
             aria-modal="true"
             aria-label={`${item.component.reference.name} full-width preview`}
             data-test-id="specimen-zoom-modal"
             data-component={item.component.id}
             data-theme={theme}>
          <header className="preview-zoom__head">
            <div className="preview-zoom__title-group">
              {item.component.iconUrl ? (
                <img className="distributions__block-icon"
                     src={item.component.iconUrl}
                     alt=""
                     draggable={false} />
              ) : null}
              <h2 className="preview-zoom__title">{item.component.reference.name}</h2>
              <span className="preview-zoom__badge"
                    data-test-id="specimen-zoom-size">
                {scale < 1 ? `${stageWidth}px · ${scalePct}%` : `${stageWidth}px`}
              </span>
            </div>
            <div className="preview-zoom__controls">
              <div className="preview-zoom__widths"
                   role="group"
                   aria-label="Preview stage width">
                {item.previewSize.preset === 'custom' ? (
                  <button type="button"
                          className={`preview-zoom__width-btn${choice === 'declared' ? ' preview-zoom__width-btn--active' : ''}`}
                          aria-pressed={choice === 'declared'}
                          data-test-id="specimen-zoom-width"
                          data-width="declared"
                          onClick={() => setChoice('declared')}>
                    {item.previewSize.label}
                  </button>
                ) : null}
                {WIDTH_CHOICES.map((opt) => (
                  <button key={opt.id}
                          type="button"
                          className={`preview-zoom__width-btn${choice === opt.id ? ' preview-zoom__width-btn--active' : ''}`}
                          aria-pressed={choice === opt.id}
                          data-test-id="specimen-zoom-width"
                          data-width={opt.id}
                          onClick={() => setChoice(opt.id)}>
                    {opt.label}
                  </button>
                ))}
              </div>
              <button type="button"
                      className="preview-zoom__open-btn"
                      data-test-id="specimen-zoom-open-block"
                      onClick={onOpenBlock}>
                Open block ›
              </button>
              <button ref={closeRef}
                      type="button"
                      className="preview-zoom__close-btn"
                      aria-label="Close preview"
                      data-test-id="specimen-zoom-close"
                      onClick={onClose}>
                ✕
              </button>
            </div>
          </header>
          <div ref={canvasRef}
               className="preview-zoom__body">
            {failed ? (
              <div className="preview-zoom__failed"
                   data-test-id="specimen-zoom-failed">
                Could not render this preview
              </div>
            ) : (
              <div className="preview-zoom__frame"
                   style={{ width: `${scaledWidth}px`, height: scaledHeight, minHeight }}>
                <div ref={stageRef}
                     className={`preview-zoom__stage${ready ? ' preview-zoom__stage--ready' : ''}`}
                     data-test-id="specimen-zoom-stage"
                     style={{
                       width: `${stageWidth}px`,
                       transform: scale < 1 ? `scale(${scale})` : undefined,
                     }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
