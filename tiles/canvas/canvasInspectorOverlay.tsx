// Inspector overlay layer drawn over the Canvas preview iframe.
import type { ReactElement, RefObject } from 'react';
import type { EditingSession, IBlueprintNodeDoc, IEditingState, IInsertionPoint, IPageDoc } from '@mosetta/content';
import { isPartId } from '../content/prefabParts';
import type { INodeBox, IPreviewViewport, ISlotBox } from '../previewBridge/previewBridgeCommon';
import type { IRect } from './popoverPlacement';
import { CanvasOverlayModel } from './canvasOverlayModel';
import type { IAddPoint, IGhost } from './canvasOverlayModel';
import { GhostTab, LandingFrame, Outline, SlotArea, TargetFrame } from './canvasInspectorBox';
import { RevealPing } from './revealPing';
import { EntityBadge } from '../workbench/entityBadge';
import type { ICanvasAbControls } from './useCanvasAbTesting';

export interface ICanvasInspectorOverlayProps {
  readonly doc: IPageDoc;
  readonly state: IEditingState;
  readonly session: EditingSession;
  readonly connected: boolean;
  /** the boxes were measured for another viewport preset: nothing is drawn until they are this frame's */
  readonly stale: boolean;
  readonly inspecting: boolean;
  readonly boxes: readonly INodeBox[];
  readonly slots: readonly ISlotBox[];
  readonly byId: ReadonlyMap<string, INodeBox>;
  readonly overlayRef: RefObject<HTMLDivElement | null>;
  readonly stageSize: IPreviewViewport;
  readonly marked: IAddPoint | null;
  readonly markedRect: IRect | null;
  readonly landingBox: INodeBox | undefined;
  readonly restingSlots: readonly { readonly slot: ISlotBox; readonly area: NonNullable<ISlotBox['area']> }[];
  readonly hoveredBox: INodeBox | undefined;
  readonly hoverCtrl: boolean;
  readonly pickedBoxes: readonly INodeBox[];
  readonly selectedBox: INodeBox | undefined;
  readonly selectedNode: IBlueprintNodeDoc | null;
  readonly settingsShown: boolean;
  readonly showSettings: boolean;
  readonly settingsLoading: boolean;
  readonly gluedGhosts: readonly IGhost[];
  readonly ghostOnSeam: IGhost | undefined;
  readonly freeGhosts: readonly IGhost[];
  readonly ab?: ICanvasAbControls;
  readonly onToggleSettings: () => void;
  readonly onPickPlace: (at: IInsertionPoint) => void;
  readonly onHoverAdd: (point: IAddPoint | null) => void;
}

function SelectedSlotFrame({ state, slots, byId, stageSize }: {
  readonly state: IEditingState;
  readonly stageSize: IPreviewViewport;
  readonly slots: readonly ISlotBox[];
  readonly byId: ReadonlyMap<string, INodeBox>;
}): ReactElement | null {
  const sel = state.selectedSlot;
  const declared = sel ? slots.find((s) => s.ownerId === sel.parentId && s.slot === sel.slot) : undefined;
  if (!sel || !declared) return null;
  return (
    <TargetFrame rect={CanvasOverlayModel.drawableArea(declared)}
                 view={stageSize}
                 area={`${sel.parentId}:${sel.slot}`}
                 label={CanvasOverlayModel.slotLabel(CanvasOverlayModel.nameOf(sel.parentId, byId), sel.slot)} />
  );
}

function SelectedBoxOutline({ props }: { readonly props: ICanvasInspectorOverlayProps }): ReactElement | null {
  const { doc, state, session, stageSize, pickedBoxes, selectedBox, selectedNode, settingsShown, showSettings, settingsLoading, gluedGhosts, ghostOnSeam, ab, onToggleSettings, onPickPlace, onHoverAdd } = props;
  if (!selectedBox) return null;
  const canOpenSettings = selectedBox.id !== doc.id && selectedNode !== null;
  const canRemove = selectedBox.id !== doc.id && state.revision == null && !isPartId(selectedBox.id);
  const canWrapSelected = Boolean(ab?.canCreateAb && ab.wrapTarget?.kind === 'node' && ab.wrapTarget.nodeId === selectedBox.id);
  const variantBadge = ab?.enclosingBranch ? { branch: ab.enclosingBranch.branch, label: ab.enclosingBranch.label } : undefined;
  return (
    <Outline box={selectedBox}
             kind="select"
             within={stageSize}
             label={CanvasOverlayModel.tileLabel(selectedNode?.reference ?? selectedBox.reference)}
             variantBadge={variantBadge}
             accessory={state.kind === 'pages' ? (
               <EntityBadge target={{ kind: 'block', id: selectedBox.id, page: state.pageName, pattern: doc.pattern }}
                            testId="inspector-entity-badge" />
             ) : undefined}
             onSettings={canOpenSettings ? onToggleSettings : undefined}
             settingsOpen={settingsShown}
             settingsLoading={showSettings && settingsLoading}
             onCreateAb={canWrapSelected ? () => ab?.createAbTest(selectedBox.id) : undefined}
             ghosts={pickedBoxes.length === 0 && gluedGhosts.filter((ghost) => ghost !== ghostOnSeam).map((ghost) => (
               <GhostTab key={ghost.place}
                         ghost={ghost}
                         onPick={onPickPlace}
                         onHover={onHoverAdd} />
             ))}
             onRemove={canRemove ? () => session.removeNode(selectedBox.id) : undefined} />
  );
}

function RestingOverlayLayer({ props }: { readonly props: ICanvasInspectorOverlayProps }): ReactElement {
  const { doc, state, slots, byId, restingSlots, hoveredBox, hoverCtrl, pickedBoxes } = props;
  const startsRegion = (id: string): boolean => {
    const parent = CanvasOverlayModel.parentOfNode(doc, id);
    return !parent || !state.multiSelectedIds.includes(parent.id);
  };
  return (
    <>
      {restingSlots.map(({ slot, area }) => (
        <SlotArea key={`area:${slot.ownerId}:${slot.slot}`}
                  slot={slot}
                  area={area} />
      ))}
      <SelectedSlotFrame state={state}
                         stageSize={props.stageSize}
                         slots={slots}
                         byId={byId} />
      {hoveredBox && (
        <Outline box={hoveredBox}
                 kind={hoverCtrl ? 'hover-pick' : 'hover'} />
      )}
      {pickedBoxes.map((box) => (
        <Outline key={`pick:${box.id}`}
                 box={box}
                 kind={startsRegion(box.id) ? 'pick' : 'pick-covered'} />
      ))}
    </>
  );
}

export function CanvasInspectorOverlay(props: ICanvasInspectorOverlayProps): ReactElement {
  const { state, connected, stale, inspecting, boxes, slots, byId, overlayRef, marked, markedRect, landingBox } = props;
  const point = state.insertionPoint;
  const resting = inspecting && !point;
  const free = resting && props.pickedBoxes.length === 0 ? props.freeGhosts : [];
  const showContainerTarget = inspecting && marked && marked.target.of === 'container';

  return (
    <div className="canvas-view__overlay"
         data-test-id="inspector"
         data-overlay-connected={connected || undefined}
         data-overlay-stale={stale || undefined}
         data-overlay-boxes={boxes.length}
         data-overlay-slots={slots.length}>
      <div className="canvas-view__layer"
           ref={overlayRef}>
        <div className="canvas-view__page-geometry">
          {!inspecting && <RevealPing stamp={state.selectionStamp} box={props.selectedBox} />}
          {inspecting && point && landingBox ? <LandingFrame box={landingBox} /> : null}
          {resting && <RestingOverlayLayer props={props} />}
          {showContainerTarget ? (
            <TargetFrame rect={markedRect}
                         view={props.stageSize}
                         area={`${marked.at.parentId}:${marked.at.slot}`}
                         label={CanvasOverlayModel.slotLabel(CanvasOverlayModel.nameOf(marked.at.parentId, byId), marked.at.slot)} />
          ) : null}
        </div>
        {resting && <SelectedBoxOutline props={props} />}
        <div className="canvas-view__page-geometry canvas-view__page-geometry--targets">
          {free.filter(({ point }) => point.target.of === 'container').map((ghost) => (
            <GhostTab key={ghost.point.key}
                      ghost={ghost}
                      onPick={props.onPickPlace}
                      onHover={props.onHoverAdd} />
          ))}
        </div>
      </div>
      {free.filter(({ point }) => point.target.of === 'page').map(({ point, side, words }) => (
        <button key={point.key}
                type="button"
                className="canvas-view__page-add"
                data-test-id={point.testId}
                data-add-point={point.key}
                data-add-side={side}
                data-add-place="free"
                data-tooltip={words}
                aria-label={words}
                onClick={() => props.onPickPlace(point.at)}>
          <span aria-hidden="true">+</span>
          {side === 'inside' && words}
        </button>
      ))}
    </div>
  );
}
