// Controller hooks computing Canvas overlay boxes, ghosts, settings placement, and tool selection.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useDi, useDiOptional } from '@mosetta/react';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { PageTreeOps } from '@mosetta/content';
import type { EditingSession, IBlueprintNodeDoc, IEditingState, IInsertionPoint } from '@mosetta/content';
import type { IPrefabTree } from '../content/contentCommon';
import { ensureSettingsPanels } from '../content/nodeSettings';
import { isPartId, prefabPartOf } from '../content/prefabParts';
import { WORKSPACE_TOKEN } from '../workbench/workspace';
import { LANDING_NODE_ID } from '../previewBridge/previewBridgeCommon';
import type { INodeBox, IPreviewViewport, ISlotBox } from '../previewBridge/previewBridgeCommon';
import { EDITOR_TOOLS_TOKEN } from './canvasTools';
import type { IToolNode } from './canvasTools';
import type { IPopoverContent } from './settingsPopover';
import { PopoverPlacer } from './popoverPlacement';
import type { IPopoverPlacement, IRect, ISeam } from './popoverPlacement';
import { ScrollWatch } from './scrollWatch';
import { PopoverSizeStore } from './popoverSize';
import type { IPopoverSize } from './popoverSize';
import { CanvasOverlayModel, CONTROL_HEIGHT } from './canvasOverlayModel';
import type { IAddPoint, IGhost } from './canvasOverlayModel';
import type { IPreviewLink } from './canvasPreviewLink';

export interface ICanvasToolSelection {
  readonly tools: readonly IToolNode[];
  readonly openToolNode: IToolNode | null;
  readonly toggleTool: (id: string) => void;
  readonly closeTool: () => void;
  readonly toolStateAccess: { read(): string | null; write(next: string | null): void };
}

export function useCanvasToolSelection(preview: boolean, dockTabId: string | null): ICanvasToolSelection {
  const editorTools = useDiOptional(EDITOR_TOOLS_TOKEN);
  const toolDesk = useDiOptional(WORKSPACE_TOKEN);
  const tools = preview ? [] : editorTools?.list() ?? [];
  const remembered = toolDesk && dockTabId ? toolDesk.toolOf(dockTabId) : null;
  const [openTool, setOpenTool] = useState<string | null>(() => (preview ? null : remembered?.tool ?? null));
  const toolState = useRef<string | null>(remembered?.state ?? null);
  useEffect(() => {
    if (toolDesk && dockTabId) toolDesk.setTool(dockTabId, openTool ? { tool: openTool, state: toolState.current } : null);
  }, [toolDesk, dockTabId, openTool]);
  const openToolNode = tools.find((node) => node.id === openTool) ?? null;
  return {
    tools,
    openToolNode,
    toggleTool: (id: string) => {
      toolState.current = null;
      setOpenTool((open) => (open === id ? null : id));
    },
    closeTool: () => {
      toolState.current = null;
      setOpenTool(null);
    },
    toolStateAccess: {
      read: () => toolState.current,
      write: (next: string | null) => {
        toolState.current = next;
        if (toolDesk && dockTabId && openToolNode) toolDesk.setTool(dockTabId, { tool: openToolNode.id, state: next });
      },
    },
  };
}

export interface ICanvasSettingsPopoverControls {
  readonly popoverSize: IPopoverSize;
  readonly resizePopover: (size: IPopoverSize) => void;
  readonly popoverContent: IPopoverContent;
  readonly tellPopoverContent: (content: IPopoverContent) => void;
  readonly settingsLoading: boolean;
  readonly tellSettingsLoading: (loading: boolean) => void;
  readonly pageSettingsOpen: boolean;
  readonly setPageSettingsFor: (key: string | null) => void;
  readonly settingsShown: boolean;
  readonly setSettingsShown: (next: boolean | ((prev: boolean) => boolean)) => void;
}

export function useCanvasSettingsPopoverState(
  selectedId: string | null,
  docId: string | undefined,
  docKey: string,
): ICanvasSettingsPopoverControls {
  const [popoverSize, setPopoverSize] = useState<IPopoverSize>(() => PopoverSizeStore.read(PopoverSizeStore.localStorageOrNull()));
  const resizePopover = useCallback((size: IPopoverSize) => {
    setPopoverSize(size);
    PopoverSizeStore.write(PopoverSizeStore.localStorageOrNull(), size);
  }, []);
  const [popoverContent, setPopoverContent] = useState<IPopoverContent>({ height: 0, wide: false });
  const tellPopoverContent = useCallback((content: IPopoverContent) => setPopoverContent(content), []);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const tellSettingsLoading = useCallback((loading: boolean) => setSettingsLoading(loading), []);
  const [pageSettingsFor, setPageSettingsFor] = useState<string | null>(null);
  const pageSettingsOpen = pageSettingsFor === docKey && selectedId === docId;
  const [settingsShown, setSettingsShown] = useState(false);
  const [settingsSelection, setSettingsSelection] = useState(selectedId);
  if (settingsSelection !== selectedId) {
    setSettingsSelection(selectedId);
    setSettingsShown(false);
  }
  useEffect(() => {
    if (selectedId !== docId) setPageSettingsFor(null);
  }, [selectedId, docId]);
  return {
    popoverSize, resizePopover, popoverContent, tellPopoverContent,
    settingsLoading, tellSettingsLoading, pageSettingsOpen, setPageSettingsFor,
    settingsShown, setSettingsShown,
  };
}

export interface ICanvasOverlayState {
  readonly byId: ReadonlyMap<string, INodeBox>;
  readonly selectedBox: INodeBox | undefined;
  readonly hoveredBox: INodeBox | undefined;
  readonly pickedBoxes: readonly INodeBox[];
  readonly selectedNode: IBlueprintNodeDoc | null;
  readonly isRootSelected: boolean;
  readonly showSettings: boolean;
  readonly stageSize: IPreviewViewport;
  readonly settingsPlacement: IPopoverPlacement;
  readonly settingsSeam: ISeam | null;
  readonly settingsAway: boolean;
  readonly landingBox: INodeBox | undefined;
  readonly gluedGhosts: readonly IGhost[];
  readonly ghostOnSeam: IGhost | undefined;
  readonly freeGhosts: readonly IGhost[];
  readonly marked: IAddPoint | null;
  readonly markedRect: IRect | null;
  readonly insertPlacement: IPopoverPlacement | null;
  readonly restingSlots: readonly { readonly slot: ISlotBox; readonly area: NonNullable<ISlotBox['area']> }[];
  readonly pickPlace: (at: IInsertionPoint) => void;
  readonly setHoveredAdd: (point: IAddPoint | null) => void;
}

function resolveSelectedNode(
  doc: IEditingState['doc'],
  selectedId: string | null,
  treeOf: (reference: string) => IPrefabTree | null,
): IBlueprintNodeDoc | null {
  if (!doc || !selectedId) return null;
  const direct = PageTreeOps.findNode(doc, selectedId);
  if (direct) return direct;
  const part = isPartId(selectedId) ? prefabPartOf(doc, selectedId, treeOf) : null;
  return part ? { ...part.node, id: selectedId } : null;
}

function computeSettingsPlacement(options: {
  readonly link: IPreviewLink;
  readonly selectedBox: INodeBox | undefined;
  readonly stageSize: IPreviewViewport;
  readonly pop: ICanvasSettingsPopoverControls;
}): IPopoverPlacement {
  const { link, selectedBox, stageSize, pop } = options;
  if (pop.pageSettingsOpen) return CanvasOverlayModel.pageSettingsPlacement(pop.popoverSize.width, stageSize);
  const width = pop.popoverContent.wide
    ? Math.max(pop.popoverSize.width, CanvasOverlayModel.wideFieldWidth(link.sheetRef.current?.closest('.canvas-view__stage') ?? null, stageSize.width))
    : pop.popoverSize.width;
  return PopoverPlacer.place(selectedBox ?? null, stageSize, {
    top: 8, width, contentHeight: pop.popoverContent.height, gap: -2, gapAbove: CONTROL_HEIGHT,
  });
}

function isSettingsEligible(options: {
  readonly state: IEditingState;
  readonly preview: boolean;
  readonly inspecting: boolean;
  readonly panelCount: number;
  readonly selectedNode: IBlueprintNodeDoc | null;
}): boolean {
  const { state, preview, inspecting, panelCount, selectedNode } = options;
  return !preview && selectedNode !== null && (selectedNode.id === state.doc?.id || (inspecting && panelCount === 0))
    && !state.insertionPoint && state.multiSelectedIds.length === 0 && !state.movingNodeId;
}

function resolveSettingsLayout(options: {
  readonly state: IEditingState;
  readonly link: IPreviewLink;
  readonly preview: boolean;
  readonly inspecting: boolean;
  readonly panelCount: number;
  readonly selectedNode: IBlueprintNodeDoc | null;
  readonly selectedBox: INodeBox | undefined;
  readonly pop: ICanvasSettingsPopoverControls;
}) {
  const { state, link, preview, inspecting, panelCount, selectedNode, selectedBox, pop } = options;
  const isRootSelected = selectedNode !== null && selectedNode.id === state.doc?.id;
  const settingsAsked = isRootSelected ? pop.pageSettingsOpen : pop.settingsShown || selectedBox === undefined;
  const showSettings = settingsAsked && isSettingsEligible({ state, preview, inspecting, panelCount, selectedNode });
  // Keep the inspector relative to the screen. Popovers can use the entire canvas.
  const stageSize = link.viewport ?? link.frameSize ?? { width: 800, height: 600 };
  const anchor = selectedBox && CanvasOverlayModel.stagePoint(selectedBox, link.layout);
  const settingsPlacement = computeSettingsPlacement({ link, selectedBox: anchor, stageSize: link.layout?.stage ?? stageSize, pop });
  const settingsSeam = !pop.pageSettingsOpen && anchor ? PopoverPlacer.seamOf(settingsPlacement, anchor) : null;
  // hidden too while the boxes describe another viewport preset: the place they name is not there
  const settingsAway = !pop.pageSettingsOpen && (link.stale || link.scrolling
    || (selectedBox !== undefined && ScrollWatch.outOfSight(selectedBox, stageSize)));
  return { isRootSelected, showSettings, stageSize, settingsPlacement, settingsSeam, settingsAway };
}

function resolveGhostPresentation(options: {
  readonly ghosts: readonly IGhost[];
  readonly point: IInsertionPoint | null;
  readonly hoveredAdd: IAddPoint | null;
  readonly showSettings: boolean;
  readonly settingsLoading: boolean;
  readonly settingsSeam: ISeam | null;
  readonly pickedCount: number;
  readonly liveSlots: readonly ISlotBox[];
  readonly selectedId: string | null;
  readonly landingBox: INodeBox | undefined;
  readonly selectedBox: INodeBox | undefined;
  readonly stageSize: IPreviewViewport;
}) {
  const { ghosts, point, hoveredAdd, showSettings, settingsLoading, settingsSeam, pickedCount, liveSlots, selectedId, landingBox, selectedBox, stageSize } = options;
  const gluedGhosts = ghosts.filter((ghost) => ghost.place !== 'free');
  const seamReady = showSettings && !settingsLoading && settingsSeam?.edge === 'top' && pickedCount === 0;
  const ghostOnSeam = seamReady ? gluedGhosts.find((ghost) => ghost.place === 'bottom') : undefined;
  const freeGhosts = ghosts.filter((ghost) => ghost.place === 'free');
  const pickedGhost = point
    ? ghosts.find((g) => g.point.at.parentId === point.parentId && g.point.at.slot === point.slot && g.point.at.index === point.index)
    : undefined;
  const hovered = hoveredAdd && ghosts.some((g) => g.point.key === hoveredAdd.key) ? hoveredAdd : null;
  const marked = pickedGhost?.point ?? (point ? null : hovered);
  const markedRect = CanvasOverlayModel.markedAreaOf(marked, liveSlots);
  const insertPlacement = CanvasOverlayModel.computeInsertPlacement({ point, landingBox, pickedGhost, selectedBox, stageSize });
  const restingSlots = marked ? [] : liveSlots
    .filter((slot) => slot.ownerId === selectedId)
    .map((slot) => ({ slot, area: CanvasOverlayModel.drawableArea(slot) }))
    .filter((entry): entry is { slot: ISlotBox; area: NonNullable<ISlotBox['area']> } => entry.area !== null);
  return { gluedGhosts, ghostOnSeam, freeGhosts, marked, markedRect, insertPlacement, restingSlots };
}

export function useCanvasOverlayState(options: {
  readonly session: EditingSession;
  readonly state: IEditingState;
  readonly link: IPreviewLink;
  readonly preview: boolean;
  readonly inspecting: boolean;
  readonly ctrlHeld: boolean;
  readonly pop: ICanvasSettingsPopoverControls;
  readonly prefabTreeOf: (reference: string) => IPrefabTree | null;
}): ICanvasOverlayState {
  const { session, state, link, preview, inspecting, ctrlHeld, pop, prefabTreeOf } = options;
  const workbenchDi = useDi(DI_CONTAINER_TOKEN);
  const settingsPanels = ensureSettingsPanels(workbenchDi);
  const panelCount = useSyncExternalStore(settingsPanels.subscribe, settingsPanels.snapshot, settingsPanels.snapshot);
  const [hoveredAdd, setHoveredAdd] = useState<IAddPoint | null>(null);

  const selectedId = state.selectedNodeId;
  const byId = useMemo(() => new Map(link.boxes.map((box) => [box.id, box])), [link.boxes]);
  const partById = useMemo(() => new Map(link.parts.map((box) => [box.id, box])), [link.parts]);
  const boxOf = (id: string): INodeBox | undefined => byId.get(id) ?? partById.get(id);
  const selectedBox = selectedId ? boxOf(selectedId) : undefined;
  const hoveredShownId = link.hoveredCtrl || ctrlHeld ? link.hoveredId : link.hoveredPart ?? link.hoveredId;
  const hoveredBox = hoveredShownId && hoveredShownId !== selectedId ? boxOf(hoveredShownId) : undefined;
  const pickedBoxes = state.multiSelectedIds.map((id) => byId.get(id)).filter((box) => box !== undefined);
  const selectedNode = resolveSelectedNode(state.doc, selectedId, prefabTreeOf);
  const layout = resolveSettingsLayout({ state, link, preview, inspecting, panelCount, selectedNode, selectedBox, pop });

  const point = state.insertionPoint;
  useEffect(() => setHoveredAdd(null), [point]);
  const pickPlace = (at: IInsertionPoint): void => {
    const chosen = point?.parentId === at.parentId && point.slot === at.slot && point.index === at.index;
    session.setInsertionPoint(chosen ? null : at);
  };
  const landingBox = point ? byId.get(LANDING_NODE_ID) : undefined;
  const liveSlots = useMemo(() => (point && landingBox
    ? link.slots.map((slot) => (slot.ownerId === point.parentId && slot.slot === point.slot ? { ...slot, filled: Math.max(0, slot.filled - 1) } : slot))
    : link.slots), [link.slots, point, landingBox]);
  const ghosts = useMemo(
    () => CanvasOverlayModel.computeGhosts({ doc: state.doc, revision: state.revision, selectedId, liveSlots, byId }),
    [state.doc, state.revision, selectedId, liveSlots, byId],
  );

  // while the boxes describe another viewport preset no place is offered: the insert popover waits
  const presentation = resolveGhostPresentation({
    ghosts, point: link.stale ? null : point, hoveredAdd, showSettings: layout.showSettings,
    settingsLoading: pop.settingsLoading, settingsSeam: layout.settingsSeam,
    pickedCount: pickedBoxes.length, liveSlots, selectedId, landingBox, selectedBox, stageSize: layout.stageSize,
  });

  return {
    byId, selectedBox, hoveredBox, pickedBoxes, selectedNode, landingBox, pickPlace, setHoveredAdd,
    ...layout,
    ...presentation,
  };
}
