// One live specimen card in the Distributions grid wall: fixed preview height (0 CLS),
// manifest-driven `previewSize`, bounded viewport-first mount queue, smooth fade-in, soft bottom
// gradient for tall blocks, per-card error recovery, and quick full-width zoom modal trigger.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactElement, ReactNode } from 'react';
import type { ICatalogEntry } from '@mosetta/content';
import { useComponent } from '@mosetta/react';
import type { TLatestOf } from './blockVariants';
import type { IPreviewTarget } from './componentPreview';
import { usePreviewPlan } from './componentPreview';
import type { IMountSpec } from './mountedTree';
import { PreviewMountQueue } from './previewMountQueue';
import { PreviewSize, SPECIMEN_VIEWPORT_HEIGHT } from './previewSize';
import type { IResolvedPreviewSize } from './previewSize';
import { useScaledStage, useViewportVisibility } from './scaledStage';
import { SkylinePacker } from './skylinePacker';
import type { ISkylineItem, ISkylineLayout, ISkylinePlacement } from './skylinePacker';

/** Exact chrome height of a specimen card frame (42px header + 2px top/bottom borders). */
export const SPECIMEN_CHROME_HEIGHT = 44;

export function specimenPlacementStyle(placement: ISkylinePlacement | undefined): CSSProperties | undefined {
  if (!placement) return undefined;
  return {
    gridColumn: `${placement.col + 1} / span ${placement.span}`,
    gridRow: `${placement.rowStart} / span ${placement.rowSpan}`,
  };
}

export function specimenSkylineItem(component: ICatalogEntry): ISkylineItem {
  const { wide, viewportHeight } = PreviewSize.grid(PreviewSize.resolve(component.previewSize));
  return {
    id: component.id,
    span: wide ? 2 : 1,
    height: viewportHeight + SPECIMEN_CHROME_HEIGHT,
  };
}

interface IGridProps {
  readonly order: number;
  readonly queue: PreviewMountQueue;
  readonly libraryRoot: string | undefined;
  readonly latest: TLatestOf;
  readonly placement?: ISkylinePlacement;
  readonly onOpen: () => void;
}

export interface ISpecimenCardProps extends IGridProps {
  readonly component: ICatalogEntry;
  readonly onZoom: (payload: {
    readonly component: ICatalogEntry;
    readonly spec: IMountSpec;
    readonly previewSize: IResolvedPreviewSize;
    readonly trigger: HTMLElement | null;
  }) => void;
}

interface IInsertCardProps extends IGridProps {
  readonly insert: {
    readonly id: string;
    readonly label: string;
    readonly badge: string;
    readonly tree?: IPreviewTarget['tree'];
    readonly compact: boolean;
  };
  readonly component?: ICatalogEntry;
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function useWallColumns(wallRef: { current: HTMLElement | null }, picker: boolean): number {
  const minTrack = picker ? 240 : 264;
  const maxCols = picker ? 3 : 4;
  const [columns, setColumns] = useState<number>(() => {
    if (typeof window === 'undefined') return maxCols;
    const estimate = picker ? Math.min(window.innerWidth - 120, 880) : Math.max(320, window.innerWidth - 308);
    return SkylinePacker.columnsForWidth(estimate, minTrack, 16, maxCols);
  });

  useIsomorphicLayoutEffect(() => {
    const el = wallRef.current;
    if (!el) return undefined;
    const measure = (): void => {
      const width = el.clientWidth;
      if (width > 0) {
        const next = SkylinePacker.columnsForWidth(width, minTrack, 16, maxCols);
        setColumns((prev) => (prev === next ? prev : next));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [wallRef, minTrack, maxCols]);

  return columns;
}

export function SpecimenGrid({ children, hidden, picker, items }: {
  readonly children: (queue: PreviewMountQueue, layout: ISkylineLayout | null) => ReactNode;
  readonly hidden?: boolean;
  readonly picker?: boolean;
  readonly items?: readonly ISkylineItem[];
}): ReactElement {
  const [queue] = useState(() => new PreviewMountQueue());
  const wallRef = useRef<HTMLDivElement & HTMLUListElement>(null);
  useEffect(() => () => queue.clear(), [queue]);
  const columns = useWallColumns(wallRef, Boolean(picker));
  const layout = useMemo(
    () => (items && items.length > 0 ? SkylinePacker.pack(items, { columns, gap: 16, rowUnit: 4 }) : null),
    [items, columns],
  );
  const wallStyle: CSSProperties | undefined = layout
    ? ({
      '--skyline-cols': String(layout.columns),
      '--skyline-row': `${layout.rowUnit}px`,
    } as CSSProperties)
    : undefined;
  const wallClass = layout ? 'distributions__wall distributions__wall--skyline' : 'distributions__wall';
  const Wall = picker ? 'ul' : 'div';
  return (
    <Wall ref={wallRef}
          className={wallClass}
          style={wallStyle}
          data-test-id={picker ? 'tile-insert-grid' : 'distributions-wall'}
          data-skyline-cols={layout ? String(layout.columns) : undefined}
          hidden={hidden}>
      {children(queue, layout)}
    </Wall>
  );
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

type TCardProps = ISpecimenCardProps | IInsertCardProps;

function useSpecimen(props: TCardProps) {
  const { component, order, queue, libraryRoot, latest } = props;
  const insert = 'insert' in props ? props.insert : undefined;
  const id = 'insert' in props ? props.insert.id : props.component.id;
  const self = useComponent().reference;
  const cardRef = useRef<HTMLDivElement>(null);
  const { seen, visible } = useViewportVisibility(cardRef);
  const [granted, setGranted] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const hint = component?.previewSize ?? (insert?.compact ? 'compact' : undefined);
  const previewSize = useMemo(() => PreviewSize.resolve(hint), [hint]);

  const { wide, viewportHeight } = insert
    ? (insert.compact
      ? { wide: false, viewportHeight: 112 }
      : component?.previewSize
        ? PreviewSize.grid(previewSize)
        : { wide: false, viewportHeight: SPECIMEN_VIEWPORT_HEIGHT })
    : PreviewSize.grid(previewSize);

  // Request a bounded mount slot once the card enters the near-viewport margin.
  useEffect(() => {
    if (!seen) return undefined;
    return queue.enqueue(id, {
      order,
      visible,
      onGrant: () => setGranted(true),
    });
  }, [seen, queue, id, attempt]);

  useEffect(() => {
    if (seen && !granted) queue.updateVisibility(id, visible);
  }, [seen, granted, queue, id, visible]);

  const previewSelf = Boolean(insert && component);
  const target = useMemo(() => ({
    reference: id,
    hasEditor: component?.hasEditor ?? false,
    base: component?.base,
    tree: insert?.tree,
    previewSelf,
    libraryRoot,
    latest,
    anchor: { top: 0, left: 0, right: 0 },
  }), [id, component?.hasEditor, component?.base, insert?.tree, previewSelf, libraryRoot, latest, attempt]);

  const plan = usePreviewPlan(granted ? target : null, self);
  const activeSpec = plan.status === 'ready' ? plan.spec : null;
  const { stage, failed, ready, scale, overflows } = useScaledStage(cardRef, activeSpec, {
    stageWidth: previewSize.width,
    viewportHeight,
  });

  const isFailed = plan.status === 'failed' || (plan.status === 'ready' && failed);
  const isNone = plan.status === 'none';
  const isReady = plan.status === 'ready' && ready && !failed;
  const settled = isReady || isNone || isFailed;
  const specimenState = isFailed ? 'failed' : isNone ? 'none' : isReady ? 'ready' : 'looking';

  // Release our bounded mount slot as soon as this card finishes mounting or settles on none/failed.
  useEffect(() => {
    if (granted && settled) queue.release(id);
  }, [granted, settled, queue, id]);

  function handleRetry(event: MouseEvent<HTMLButtonElement>): void {
    event.stopPropagation();
    queue.release(id);
    setGranted(false);
    setAttempt((n) => n + 1);
  }

  return { cardRef, id, previewSize, activeSpec, isReady, isNone, isFailed, settled, specimenState,
    stage, scale, overflows, viewportHeight, wide, handleRetry };
}

export function SpecimenCard(props: TCardProps): ReactElement {
  const { component, onOpen } = props;
  const insert = 'insert' in props ? props.insert : undefined;
  const name = 'insert' in props ? props.insert.label : props.component.reference.name;
  const { cardRef, id, previewSize, activeSpec, isReady, isNone, isFailed, settled, specimenState,
    stage, scale, overflows, viewportHeight, wide, handleRetry } = useSpecimen(props);
  const handleZoom = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    if (!activeSpec || !('onZoom' in props)) return;
    props.onZoom({ component: props.component, spec: activeSpec, previewSize, trigger: event.currentTarget });
  };

  const placement = props.placement;

  return (
    <div ref={cardRef}
         className="distributions__specimen"
         style={specimenPlacementStyle(placement)}
         role={insert ? 'button' : 'link'}
         aria-label={insert ? `Insert ${name} · ${insert.badge}` : undefined}
         tabIndex={0}
         data-test-id="distribution-block"
         data-component={id}
         data-specimen={specimenState}
         data-wide={wide || undefined}
         data-skyline-col={placement ? String(placement.col) : undefined}
         data-skyline-row={placement ? String(placement.rowStart) : undefined}
         data-preview-size={previewSize.preset}
         data-stage-width={previewSize.width}
         data-overflow={overflows ? 'true' : undefined}
         onClick={onOpen}
         onKeyDown={(e) => {
           if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
             e.preventDefault();
             onOpen();
           }
         }}>
      <div className="distributions__specimen-head">
        {component?.iconUrl ? (
          <img className="distributions__block-icon"
               src={component.iconUrl}
               alt=""
               draggable={false} />
        ) : null}
        <span className="distributions__block-name" title={name}>{name}</span>
        {insert ? <span className="tile-insert__badge" title={insert.badge}>{insert.badge}</span>
          : <span className="distributions__specimen-open" aria-hidden="true">Open ›</span>}
        {!insert ? (
          <button type="button"
                  className="distributions__specimen-zoom"
                  aria-label={`Inspect ${name} full-width preview`}
                  data-tooltip="Inspect full-width preview"
                  data-test-id="specimen-zoom-button"
                  disabled={!isReady || !activeSpec}
                  onClick={handleZoom}>
            <ZoomIcon />
          </button>
        ) : null}
      </div>
      <div className="distributions__specimen-view" style={{ height: viewportHeight }}>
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
        <div ref={stage} inert
             className={`distributions__stage${isReady ? ' distributions__stage--ready' : ''}`}
             style={{ width: `${previewSize.width}px`, transform: `scale(${scale})` }} />
        {overflows ? <div className="distributions__specimen-fade"
                          aria-hidden="true"
                          data-test-id="specimen-overflow-fade" /> : null}
      </div>
    </div>
  );
}
