// Inspector overlay primitives: selection/pick/hover outlines, slot frames, ghosts, and landing box.
import { useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { IInsertionPoint } from '@mosetta/content';
import type { IScreenViewport } from './canvasFrameWatch';
import type { INodeBox, ISlotBox } from '../previewBridge/previewBridgeCommon';
import type { IRect } from './popoverPlacement';
import type { IAddPoint, IGhost } from './canvasOverlayModel';
import { CanvasOverlayModel } from './canvasOverlayModel';
import { CanvasSelectionLayout } from './canvasSelectionLayout';
import { AB_SPLIT_ICON } from './canvasAbControls';

const SETTINGS_ICON = (
  <svg viewBox="0 0 24 24"
       fill="none"
       stroke="currentColor"
       strokeWidth="1.8"
       strokeLinejoin="round"
       aria-hidden="true">
    <path d="M10 2h4l.6 2.7 2.4 1.4 2.6-.8 2 3.4-2 2v2.6l2 2-2 3.4-2.6-.8-2.4 1.4L14 22h-4l-.6-2.7L7 17.9l-2.6.8-2-3.4 2-2v-2.6l-2-2 2-3.4 2.6.8 2.4-1.4Z" />
    <circle cx="12"
            cy="12"
            r="3.3" />
  </svg>
);

const REMOVE_ICON = (
  <svg viewBox="0 0 16 16"
       aria-hidden="true">
    <path d="M3.4 4.6h9.2M6.4 4.6V3.2h3.2v1.4M4.9 4.6l.6 8.2h5l.6-8.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4" />
  </svg>
);

export interface IOutlineProps {
  readonly accessory?: ReactNode;
  readonly variantBadge?: { readonly branch: string; readonly label: string };
  readonly box: INodeBox;
  readonly kind: 'hover' | 'select' | 'hover-pick' | 'pick' | 'pick-covered';
  readonly label?: ReturnType<typeof CanvasOverlayModel.tileLabel>;
  readonly within?: IScreenViewport;
  readonly ghosts?: ReactNode;
  readonly onSettings?: () => void;
  readonly settingsOpen?: boolean;
  readonly settingsLoading?: boolean;
  readonly onCreateAb?: () => void;
  readonly onRemove?: () => void;
}

function OutlineCornerChip({ box, label, accessory, variantBadge, within }: IOutlineProps): ReactElement {
  const scale = within?.scale ?? 1;
  return (
    <div className="canvas-view__corner"
         data-outline-corner={box.id}>
      <span className="canvas-view__tag canvas-view__tag--name"
            title={label?.full}
            data-test-id="inspector-name-tip">
        <span>{label?.name}</span>
        {label?.version && <span>{` · ${label.version}`}</span>}
      </span>
      {variantBadge ? (
        <span className="canvas-view__variant-badge"
              data-test-id="inspector-variant-badge"
              data-variant-branch={variantBadge.branch}
              data-tooltip={`Inside A/B test (${variantBadge.label}) — active branch ${variantBadge.branch}`}>
          {`Variant ${variantBadge.branch}`}
        </span>
      ) : null}
      {accessory}
      <span className="canvas-view__tag canvas-view__tag--size"
            data-test-id="inspector-size-tip"
            data-outline-size>{Math.round(box.width / scale)}×{Math.round(box.height / scale)}</span>
    </div>
  );
}

function OutlineActions({ onSettings, settingsOpen, settingsLoading, onCreateAb, onRemove }: IOutlineProps): ReactElement {
  const settingsTooltip = settingsLoading
    ? 'Loading the block’s settings…'
    : settingsOpen ? 'Hide the block’s settings' : 'The block’s settings';
  return (
    <div className="canvas-view__actions">
      {onSettings ? (
        <button type="button"
                className={`canvas-view__tag-action canvas-view__tag-action--settings${settingsOpen ? ' canvas-view__tag-action--on' : ''}`}
                data-test-id="inspector-settings-button"
                data-action="node-settings"
                data-loading={settingsLoading || undefined}
                data-tooltip={settingsTooltip}
                aria-label={settingsOpen ? 'Hide the block’s settings' : 'The block’s settings'}
                aria-pressed={settingsOpen ?? false}
                onClick={onSettings}>
          {settingsLoading ? <span className="canvas-view__settings-spinner" aria-hidden="true" /> : SETTINGS_ICON}
        </button>
      ) : null}
      {onCreateAb ? (
        <button type="button"
                className="canvas-view__tag-action canvas-view__tag-action--ab"
                data-test-id="inspector-ab-create-button"
                data-action="create-ab"
                data-tooltip="Create A/B test — wrap this block in VariantSwitch with branches A and B"
                aria-label="Create A/B test"
                onClick={onCreateAb}>
          {AB_SPLIT_ICON}
        </button>
      ) : null}
      {onRemove ? (
        <button type="button"
                className="canvas-view__tag-action"
                data-test-id="inspector-remove-button"
                data-action="remove-node"
                data-tooltip="Delete this block"
                aria-label="Delete this block"
                onClick={onRemove}>
          {REMOVE_ICON}
        </button>
      ) : null}
    </div>
  );
}

/** The layer slides between measurements. Follow it without re-rendering the tree on each scroll. */
function positionSelection(node: HTMLElement, box: INodeBox, within: IScreenViewport, actions: number, labelWidth: number): void {
  const layer = node.parentElement?.style;
  const dx = Number.parseFloat(layer?.getPropertyValue('--canvas-scroll-dx') ?? '') || 0;
  const dy = Number.parseFloat(layer?.getPropertyValue('--canvas-scroll-dy') ?? '') || 0;
  const layout = CanvasOverlayModel.selectionLayout({ ...box, x: box.x + dx, y: box.y + dy }, within, actions, labelWidth);
  node.hidden = !layout;
  if (!layout) return;
  const { x, y, width, height, inside, ...offsets } = layout;
  node.dataset.inside = String(inside);
  // Lay out the outline at the same precision as the iframe. A projected CSS width
  // would be truncated to a layout unit before painting the right and bottom edges.
  const scale = within.scale ?? 1;
  const move = `translate(${x - dx}px, ${y - dy}px)`;
  node.style.transform = scale === 1 ? move : `${move} scale(${scale})`;
  node.style.width = `${width / scale}px`;
  node.style.height = `${height / scale}px`;
  node.style.setProperty('--canvas-scale', String(scale));
  for (const [key, value] of Object.entries(offsets)) {
    if (typeof value === 'boolean') node.dataset[key] = String(value);
    else node.style.setProperty(`--canvas-${key}`, `${value}px`);
  }
  node.style.setProperty('--canvas-left-space', `${x}px`);
  node.style.setProperty('--canvas-right-space', `${within.width - x}px`);
}

export function Outline(props: IOutlineProps): ReactElement {
  const { box, kind, within, ghosts } = props;
  const actions = Number(Boolean(props.onSettings)) + Number(Boolean(props.onCreateAb)) + Number(Boolean(props.onRemove));
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node?.parentElement || !within) return;
    const label = node.querySelector<HTMLElement>('.canvas-view__corner');
    let labelWidth = label?.offsetWidth ?? 0;
    const sync = (): void => positionSelection(node, box, within, actions, labelWidth);
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(node.parentElement, { attributeFilter: ['style'] });
    // Font loading, a changed version or a late badge can widen the label without
    // changing the selected element. Do not read layout on every scroll tick.
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => {
      labelWidth = entry.borderBoxSize[0].inlineSize;
      sync();
    });
    if (label) resize?.observe(label);
    return () => {
      observer.disconnect();
      resize?.disconnect();
    };
  }, [box, within, actions]);
  return (
    <div ref={ref}
         className={`canvas-view__outline canvas-view__outline--${kind}`}
         data-test-id={`inspector-${kind === 'pick-covered' ? 'pick' : kind}-box`}
         data-outline={kind}
         data-outline-node={box.id}
         style={within ? undefined : { transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height }}>
      {within && (
        <div className="canvas-view__selection-tools">
          <OutlineCornerChip {...props} />
          {actions > 0 && <OutlineActions {...props} />}
          {ghosts}
        </div>
      )}
    </div>
  );
}

export function SlotArea({ slot, area }: { readonly slot: ISlotBox; readonly area: NonNullable<ISlotBox['area']> }): ReactElement {
  return (
    <div className="canvas-view__slot-area canvas-view__slot-area--resting"
         data-slot-area={`${slot.ownerId}:${slot.slot}`}
         style={{
           transform: `translate(${area.x}px, ${area.y}px)`,
           width: `${area.width}px`,
           height: `${area.height}px`,
         }} />
  );
}

function useSlotCaption(view: IScreenViewport) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const caption = ref.current;
    const area = caption?.parentElement;
    const layer = area?.closest('.canvas-view__layer');
    const screen = layer?.closest('.canvas-view__screen');
    if (!caption || !area || !layer || !screen) return;
    const controls = layer.querySelectorAll('.canvas-view__corner, .canvas-view__actions, .canvas-view__ghost');
    const place = (): void => {
      const bounds = screen.getBoundingClientRect();
      const inset = view.stickyTopInset ?? 0;
      const visible = { x: bounds.x, y: bounds.y + inset, width: bounds.width, height: bounds.height - inset };
      const box = area.getBoundingClientRect();
      const obstacles = Array.from(controls, (control) => control.getBoundingClientRect()).filter((r) => r.height);
      const y = CanvasSelectionLayout.captionTop(box, visible, caption.offsetHeight, obstacles);
      caption.style.visibility = y === null ? 'hidden' : '';
      if (y !== null) caption.style.top = `${y - box.y}px`;
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(layer, { attributeFilter: ['style'] });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    for (const control of controls) resize?.observe(control);
    return () => {
      observer.disconnect();
      resize?.disconnect();
    };
  });
  return ref;
}

export function TargetFrame({ rect, label, area, view }: {
  readonly rect: IRect | null;
  readonly label: string;
  readonly area: string;
  readonly view: IScreenViewport;
}): ReactElement {
  const caption = useSlotCaption(view);
  const scale = view.scale ?? 1;
  const style = rect
    ? { transform: `translate(${rect.x}px, ${rect.y}px)`, width: `${rect.width}px`, height: `${rect.height}px` }
    : { inset: 0 };
  return (
    <div className="canvas-view__slot-area canvas-view__slot-area--target"
         data-test-id="inspector-child-box"
         data-slot-area={area}
         data-slot-target
         style={style}>
      <span ref={caption} className="canvas-view__slot-caption">
        <span>{label}</span>
        {rect && <span data-slot-size>{Math.round(rect.width / scale)}×{Math.round(rect.height / scale)}</span>}
      </span>
    </div>
  );
}

export function GhostTab({ ghost, onPick, onHover }: {
  readonly ghost: IGhost;
  readonly onPick: (at: IInsertionPoint) => void;
  readonly onHover: (point: IAddPoint | null) => void;
}): ReactElement {
  const { point, place, at, words } = ghost;
  const style = place === 'free' && at
    ? { transform: `translate(${at.x}px, ${at.y}px)` }
    : undefined;
  return (
    <button type="button"
            className={`canvas-view__ghost canvas-view__ghost--${place}`}
            data-test-id={point.testId}
            data-add-point={point.key}
            data-add-side={ghost.side}
            data-add-place={place}
            aria-label={place === 'free' ? point.title : words}
            style={style}
            onPointerEnter={() => onHover(point)}
            onPointerLeave={() => onHover(null)}
            onClick={() => onPick(point.at)}>
      <span className="canvas-view__ghost-plus"
            aria-hidden="true">+</span>
      <span className="canvas-view__ghost-words">{words}</span>
    </button>
  );
}

export function LandingFrame({ box }: { readonly box: INodeBox }): ReactElement {
  return (
    <div className="canvas-view__landing"
         data-test-id="inspector-landing-box"
         style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: `${box.width}px`, height: `${box.height}px` }}>
      <span className="canvas-view__tag canvas-view__tag--landing">the new block lands here</span>
    </div>
  );
}
