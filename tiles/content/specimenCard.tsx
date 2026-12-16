// One live specimen card in the Distributions grid wall: fixed preview height (0 CLS),
// manifest-driven `previewSize`, bounded viewport-first mount queue, smooth fade-in, soft bottom
// gradient for tall blocks, per-card error recovery, and quick full-width zoom modal trigger.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import type { ICatalogEntry } from '@mosetta/content';
import { useComponent } from '@mosetta/react';
import type { TLatestOf } from './blockVariants';
import { usePreviewPlan } from './componentPreview';
import type { IMountSpec } from './mountedTree';
import type { PreviewMountQueue } from './previewMountQueue';
import { PreviewSize, SPECIMEN_VIEWPORT_HEIGHT } from './previewSize';
import type { IResolvedPreviewSize } from './previewSize';
import { useScaledStage, useViewportVisibility } from './scaledStage';

export interface ISpecimenCardProps {
  readonly component: ICatalogEntry;
  readonly order: number;
  readonly queue: PreviewMountQueue;
  readonly libraryRoot: string | undefined;
  readonly latest: TLatestOf;
  readonly onOpen: () => void;
  readonly onZoom: (payload: {
    readonly component: ICatalogEntry;
    readonly spec: IMountSpec;
    readonly previewSize: IResolvedPreviewSize;
    readonly trigger: HTMLElement | null;
  }) => void;
}

function ZoomIcon(): ReactElement {
  return (
    <svg width="14"
         height="14"
         viewBox="0 0 16 16"
         fill="none"
         aria-hidden="true">
      <path d="M9.5 2.5H13.5V6.5M6.5 13.5H2.5V9.5M13.5 2.5L9 7M2.5 13.5L7 9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

function SpecimenSkeleton(): ReactElement {
  return (
    <div className="distributions__skeleton"
         aria-hidden="true"
         data-test-id="specimen-skeleton">
      <span className="distributions__skeleton-bar distributions__skeleton-bar--wide" />
      <span className="distributions__skeleton-bar distributions__skeleton-bar--mid" />
      <span className="distributions__skeleton-box" />
    </div>
  );
}

export function SpecimenCard(props: ISpecimenCardProps): ReactElement {
  const { component, order, queue, libraryRoot, latest, onOpen, onZoom } = props;
  const self = useComponent().reference;
  const cardRef = useRef<HTMLDivElement>(null);
  const { seen, visible } = useViewportVisibility(cardRef);
  const [granted, setGranted] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const previewSize = useMemo(
    () => PreviewSize.resolve(component.previewSize),
    [component.previewSize],
  );

  // Request a bounded mount slot once the card enters the near-viewport margin.
  useEffect(() => {
    if (!seen || granted) return undefined;
    return queue.enqueue(component.id, {
      order,
      visible,
      onGrant: () => setGranted(true),
    });
  }, [seen, granted, queue, component.id, order]);

  useEffect(() => {
    if (seen && !granted) queue.updateVisibility(component.id, visible);
  }, [seen, granted, queue, component.id, visible]);

  useEffect(() => () => queue.release(component.id), [queue, component.id]);

  const target = useMemo(() => ({
    reference: component.id,
    hasEditor: component.hasEditor,
    base: component.base,
    libraryRoot,
    latest,
    anchor: { top: 0, left: 0, right: 0 },
  }), [component.id, component.hasEditor, component.base, libraryRoot, latest, attempt]);

  const plan = usePreviewPlan(granted ? target : null, self);
  const activeSpec = plan.status === 'ready' ? plan.spec : null;
  const { stage, failed, ready, scale, overflows } = useScaledStage(cardRef, activeSpec, {
    stageWidth: previewSize.width,
    viewportHeight: SPECIMEN_VIEWPORT_HEIGHT,
  });

  const isFailed = plan.status === 'failed' || (plan.status === 'ready' && failed);
  const isNone = plan.status === 'none';
  const isReady = plan.status === 'ready' && ready && !failed;
  const settled = isReady || isNone || isFailed;
  const specimenState = isFailed ? 'failed' : isNone ? 'none' : isReady ? 'ready' : 'looking';

  // Release our bounded mount slot as soon as this card finishes mounting or settles on none/failed.
  useEffect(() => {
    if (granted && settled) queue.release(component.id);
  }, [granted, settled, queue, component.id]);

  const handleRetry = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    queue.release(component.id);
    setGranted(false);
    setAttempt((n) => n + 1);
  };

  const handleZoom = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    if (!activeSpec) return;
    onZoom({ component, spec: activeSpec, previewSize, trigger: event.currentTarget });
  };

  return (
    <div ref={cardRef}
         className="distributions__specimen"
         role="link"
         tabIndex={0}
         data-test-id="distribution-block"
         data-component={component.id}
         data-specimen={specimenState}
         data-preview-size={previewSize.preset}
         data-stage-width={previewSize.width}
         data-overflow={overflows ? 'true' : undefined}
         onClick={onOpen}
         onKeyDown={(e) => {
           if (e.key === 'Enter' || e.key === ' ') {
             e.preventDefault();
             onOpen();
           }
         }}>
      <div className="distributions__specimen-head">
        {component.iconUrl ? (
          <img className="distributions__block-icon"
               src={component.iconUrl}
               alt=""
               draggable={false} />
        ) : null}
        <span className="distributions__block-name">{component.reference.name}</span>
        {isReady && activeSpec ? (
          <button type="button"
                  className="distributions__specimen-zoom"
                  aria-label={`Inspect ${component.reference.name} full-width preview`}
                  data-tooltip="Inspect full-width preview"
                  data-test-id="specimen-zoom-button"
                  onClick={handleZoom}>
            <ZoomIcon />
          </button>
        ) : null}
        <span className="distributions__specimen-open"
              aria-hidden="true">Open ›</span>
      </div>
      <div className="distributions__specimen-view">
        {!settled ? <SpecimenSkeleton /> : null}
        {isNone ? <div className="distributions__no-preview">No preview declared</div> : null}
        {isFailed ? (
          <div className="distributions__specimen-error"
               data-test-id="specimen-error">
            <span>Could not render this preview</span>
            <button type="button"
                    className="distributions__specimen-retry"
                    data-test-id="specimen-retry"
                    onClick={handleRetry}>
              Retry
            </button>
          </div>
        ) : null}
        <div ref={stage}
             className={`distributions__stage${isReady ? ' distributions__stage--ready' : ''}`}
             style={{ width: `${previewSize.width}px`, transform: `scale(${scale})` }} />
        {overflows ? <div className="distributions__specimen-fade"
                          aria-hidden="true"
                          data-test-id="specimen-overflow-fade" /> : null}
      </div>
    </div>
  );
}
