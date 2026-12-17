// Canvas viewport shell: the action bar over the stage that holds the preview, the overlay, the popovers.
import type { ReactElement } from 'react';
import type { EditingSession, IEditingState, IPageDoc } from '@mosetta/content';
import type { IPaletteDrafts } from '../content/contentCommon';
import type { EditingNotices } from '../content/editingNotices';
import { findCatalogEntry } from '../content/formRoot';
import { TooltipHost } from '../content/tooltips';
import type { IChromeNode } from './chromeNodes';
import { CanvasTools } from './canvasTools';
import type { IPreviewFrameHost } from './previewFrameHost';
import type { TVersionBadge } from './canvasOverlayModel';
import { CanvasClipboardController } from './canvasClipboard';
import type { IPreviewLink } from './canvasPreviewLink';
import { ActionBar } from './canvasToolbar';
import type { ICanvasPublishControls, ICanvasUpgradesControls } from './canvasSessionActions';
import type { ICanvasAbControls } from './useCanvasAbTesting';
import type { ICanvasOverlayState, ICanvasSettingsPopoverControls, ICanvasToolSelection } from './canvasOverlayController';
import { CanvasStageBody } from './canvasStage';
import type { TCanvasViewport } from './useCanvasViewportPreset';

export interface ICanvasViewportProps {
  readonly doc: IPageDoc;
  readonly state: IEditingState;
  readonly session: EditingSession;
  readonly notices: EditingNotices | null;
  readonly preview: boolean;
  readonly fullscreen: boolean;
  readonly inspecting: boolean;
  readonly ctrlHeld: boolean;
  readonly pattern: string;
  readonly tokenEntity: string;
  readonly previewToken: string;
  readonly bridgeId: string;
  readonly src: string;
  readonly frameKey: string;
  readonly rebuilds: number;
  readonly previewHref: string;
  readonly previewHost: IPreviewFrameHost | null;
  readonly docKey: string;
  readonly viewport: TCanvasViewport;
  readonly link: IPreviewLink;
  readonly chromes: readonly IChromeNode[];
  readonly openChrome: string | null;
  readonly openChromeNode: IChromeNode | null;
  readonly chromeRootOf: (node: IChromeNode) => string;
  readonly toolCtrl: ICanvasToolSelection;
  readonly pop: ICanvasSettingsPopoverControls;
  readonly up: ICanvasUpgradesControls;
  readonly pub: ICanvasPublishControls;
  readonly ab: ICanvasAbControls;
  readonly overlay: ICanvasOverlayState;
  readonly takesDrafts: boolean;
  readonly paletteDrafts: readonly IPaletteDrafts[];
  readonly pageOverrides: string | undefined;
  readonly markInteractive: () => void;
  readonly markHovered: () => void;
  readonly markLeft: () => void;
  readonly onToggleChrome: (id: string) => void;
  readonly onRestart: () => void;
  readonly onFullscreen: (on: boolean) => void;
}

function versionBadgeOf(state: IEditingState, status: ICanvasPublishControls['revisionStatus']): TVersionBadge | null {
  if (state.revision != null) return { kind: 'revision', rev: state.revision, status };
  if (state.draftId !== null) {
    const name = state.doc?.title ?? state.draftId.slice(0, 8);
    return { kind: 'draft', name, saving: state.dirty };
  }
  return null;
}

function buildPublishAndDraftControls(props: ICanvasViewportProps, editable: boolean) {
  const { state, up, pub } = props;
  const updates = editable && up.upgrades.outdated.length
    ? { count: up.upgrades.outdated.length, onOpen: () => up.setOpen(true) }
    : null;
  const newDraft = !editable && state.pageName !== null && state.target !== null && !pub.pageLocked
    ? { busy: pub.creatingDraftBusy, onNewDraft: pub.startNewDraft }
    : null;
  const publish = state.draftId !== null && state.pageName !== null
    ? {
      busy: pub.publishingBusy,
      dirty: state.dirty,
      onPublish: () => {
        pub.setPublishError(null);
        pub.setPublishAsk(true);
      },
    }
    : null;
  return { updates, newDraft, publish };
}

function buildBarControls(props: ICanvasViewportProps) {
  const { doc, state, session, pop, docKey } = props;
  const openPageSettings = state.kind !== 'prefabs'
    ? () => {
      if (pop.pageSettingsOpen) return pop.setPageSettingsFor(null);
      session.selectNode(doc.id);
      pop.setPageSettingsFor(docKey);
    }
    : null;
  const editable = state.revision == null;
  const canCopy = session.copySelection().length > 0;
  return {
    openPageSettings,
    ...buildPublishAndDraftControls(props, editable),
    canCut: editable && canCopy,
    canCopy,
    canPaste: editable && typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText),
    canUndo: editable && (doc.history?.length ?? 0) > 0,
    canRedo: editable && (doc.redo?.length ?? 0) > 0,
  };
}

function CanvasActionBar({ props }: { readonly props: ICanvasViewportProps }): ReactElement {
  const { state, session, notices, chromes, openChrome, toolCtrl, pop, up, previewToken, pattern, previewHref, onToggleChrome, onRestart, onFullscreen } = props;
  const ctrl = buildBarControls(props);

  return (
    <ActionBar inspecting={state.inspecting}
               chromes={chromes}
               openChrome={openChrome}
               onChrome={onToggleChrome}
               tools={toolCtrl.tools.map((node) => ({
                 id: node.id,
                 label: CanvasTools.labelOf(node),
                 iconUrl: findCatalogEntry(up.upgrades.components, node.reference)?.iconUrl,
               }))}
               openTool={toolCtrl.openToolNode?.id ?? null}
               onTool={toolCtrl.toggleTool}
               pageSettingsOpen={pop.pageSettingsOpen}
               onPageSettings={ctrl.openPageSettings}
               version={versionBadgeOf(state, props.pub.revisionStatus)}
               updates={ctrl.updates}
               newDraft={ctrl.newDraft}
               canCut={ctrl.canCut}
               canCopy={ctrl.canCopy}
               canPaste={ctrl.canPaste}
               canUndo={ctrl.canUndo}
               canRedo={ctrl.canRedo}
               previewHref={previewHref}
               publish={ctrl.publish}
               onShare={() => CanvasClipboardController.sharePreview({ previewToken, pattern, previewHref, notices })}
               onRestart={onRestart}
               onFullscreen={() => onFullscreen(true)}
               viewport={props.viewport}
               ab={props.ab}
               onInspecting={(on) => session.setInspecting(on)}
               onCut={() => CanvasClipboardController.cutSelection(session, notices)}
               onCopy={() => CanvasClipboardController.copySelection(session, notices)}
               onPaste={() => CanvasClipboardController.pasteSelection(session, notices)}
               onUndo={() => {
                 session.undo();
                 notices?.show('undo', 'Undone');
               }}
               onRedo={() => {
                 session.redo();
                 notices?.show('redo', 'Redone');
               }} />
  );
}

export function CanvasViewport(props: ICanvasViewportProps): ReactElement {
  const { state, session, fullscreen, viewport, markInteractive, markHovered, markLeft } = props;
  const { preset, layout: { framed: device } } = viewport;
  return (
    <TooltipHost>
      <div className={`canvas-view dock-panel-flush${fullscreen ? ' canvas-view--fullscreen' : ''}${device ? ' canvas-view--device' : ''}`}
           data-canvas={state.pageName ?? undefined}
           data-fullscreen={fullscreen || undefined}
           data-viewport={preset}
           onPointerDownCapture={markInteractive}
           onPointerEnter={markHovered}
           onPointerLeave={() => {
             session.hoverNode(null);
             markLeft();
           }}>
        <CanvasActionBar props={props} />
        <CanvasStageBody props={props} />
      </div>
    </TooltipHost>
  );
}
