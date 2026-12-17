// The Canvas stage: the room the preview is laid out in, the frame's sheet under the inspector
// overlay and its popovers, and what covers the stage itself — the full screen's way back, the
// providers' chrome, a tool, the modals.
import type { CSSProperties, ReactElement } from 'react';
import { ScreenControls } from './canvasScreenControls';
import { CanvasInspectorOverlay } from './canvasInspectorOverlay';
import { CanvasSheetPopovers, CanvasStagePanels } from './canvasStagePopovers';
import type { ICanvasStagePopoversProps } from './canvasStagePopovers';
import type { ICanvasViewportProps } from './canvasViewport';

/** what the popovers take, gathered from the canvas's parts */
function popoverPropsOf(props: ICanvasViewportProps): ICanvasStagePopoversProps {
  const { preview, fullscreen, inspecting, session, state, pattern, bridgeId, previewHref, link, openChromeNode, chromeRootOf, toolCtrl, overlay, up, pub, ab, takesDrafts, paletteDrafts, pageOverrides, pop } = props;
  return {
    preview, fullscreen, inspecting, session, state, pattern, bridgeId, previewHref,
    frameRef: link.frameRef, openChromeNode, chromeRootOf,
    openToolNode: toolCtrl.openToolNode, toolStateAccess: toolCtrl.toolStateAccess, onCloseTool: toolCtrl.closeTool,
    insertPlacement: overlay.insertPlacement,
    updatesOpen: up.open, upgradeGroups: up.groups, updating: up.updating,
    onCancelUpdates: () => up.setOpen(false), onConfirmUpdates: (selected) => void up.runUpdates(selected),
    publishAsk: pub.publishAsk, liveOfPage: pub.liveOfPage, publishingBusy: pub.publishingBusy, publishError: pub.publishError,
    onCancelPublish: () => pub.setPublishAsk(false), onConfirmPublish: pub.confirmPublish,
    ab,
    showSettings: overlay.showSettings, selectedNode: overlay.selectedNode, settingsAway: overlay.settingsAway, settingsPlacement: overlay.settingsPlacement,
    popoverSize: pop.popoverSize, onResizePopover: pop.resizePopover, onPopoverContent: pop.tellPopoverContent, onSettingsLoading: pop.tellSettingsLoading,
    onCloseSettings: overlay.isRootSelected ? () => pop.setPageSettingsFor(null) : () => pop.setSettingsShown(false),
    settingsSeam: overlay.settingsSeam, ghostOnSeam: overlay.ghostOnSeam, onPickPlace: overlay.pickPlace, onHoverAdd: overlay.setHoveredAdd,
    stageSize: props.viewport.layout.stage, versions: up.upgrades.versions, takesDrafts, paletteDrafts, pageOverrides,
  };
}

function FullscreenCloseButton({ onExit }: { readonly onExit: () => void }): ReactElement {
  return (
    <button type="button"
            className="canvas-view__close"
            data-test-id="canvas-exit-fullscreen-button"
            data-action="exit-fullscreen"
            data-tooltip="Leave full screen"
            aria-label="Leave full screen"
            onClick={onExit}>
      <svg viewBox="0 0 16 16"
           aria-hidden="true">
        <path d="M4.5 4.5l7 7M11.5 4.5l-7 7"
              stroke="currentColor"
              strokeWidth="1.8" />
      </svg>
    </button>
  );
}

export function CanvasStageBody({ props }: { readonly props: ICanvasViewportProps }): ReactElement {
  const { doc, state, session, fullscreen, inspecting, ctrlHeld, tokenEntity, src, frameKey, rebuilds, previewHost, link, overlay, pop, onFullscreen } = props;
  const popovers = popoverPropsOf(props);
  const { layout, stageRef } = props.viewport;
  const { x, y, width, height, scale, framed } = layout;
  return (
    <div className="canvas-view__stage" ref={stageRef}>
      <div className="canvas-view__scroll">
        {framed && <ScreenControls viewport={props.viewport} />}
        <div className="canvas-view__screen"
             style={{
               left: x, top: y, width: width * scale, height: height * scale,
               '--canvas-room': `${x}px`, '--canvas-top-room': `${layout.topRoom}px`, '--screen-scale': scale,
             } as CSSProperties}>
          <div className="canvas-view__sheet"
               ref={link.sheetRef}
               style={{ width, height, transform: `scale(${scale})` }}>
            <iframe key={frameKey}
                    ref={link.frameRef}
                    className="canvas-view__frame"
                    title={state.revision != null ? `preview: ${tokenEntity} r${state.revision}` : `preview: ${tokenEntity} draft ${state.draftId}`}
                    data-preview-src={src}
                    data-frame-build={rebuilds}
                    src={previewHost ? undefined : src} />
          </div>
          <CanvasInspectorOverlay doc={doc}
                                  state={state}
                                  session={session}
                                  connected={link.connected}
                                  stale={link.stale}
                                  inspecting={inspecting}
                                  boxes={link.boxes}
                                  slots={link.slots}
                                  byId={overlay.byId}
                                  overlayRef={link.overlayRef}
                                  stageSize={overlay.stageSize}
                                  marked={overlay.marked}
                                  markedRect={overlay.markedRect}
                                  landingBox={overlay.landingBox}
                                  restingSlots={overlay.restingSlots}
                                  hoveredBox={overlay.hoveredBox}
                                  hoverCtrl={link.hoveredCtrl || ctrlHeld}
                                  pickedBoxes={overlay.pickedBoxes}
                                  selectedBox={overlay.selectedBox}
                                  selectedNode={overlay.selectedNode}
                                  settingsShown={pop.settingsShown}
                                  showSettings={overlay.showSettings}
                                  settingsLoading={pop.settingsLoading}
                                  gluedGhosts={overlay.gluedGhosts}
                                  ghostOnSeam={overlay.ghostOnSeam}
                                  freeGhosts={overlay.freeGhosts}
                                  ab={props.ab}
                                  onToggleSettings={() => pop.setSettingsShown((shown) => !shown)}
                                  onPickPlace={overlay.pickPlace}
                                  onHoverAdd={overlay.setHoveredAdd} />
        </div>
        <CanvasSheetPopovers {...popovers} />
      </div>
      {fullscreen && <FullscreenCloseButton onExit={() => onFullscreen(false)} />}
      <CanvasStagePanels {...popovers} />
    </div>
  );
}
