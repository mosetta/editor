// Pure geometry, tree-inspection, and ghost-placement logic for Canvas.
import { DEFAULT_SLOT, PageTreeOps, unitOf } from '@mosetta/content';
import type { IBlueprintNodeDoc, IInsertionPoint, IPageDoc } from '@mosetta/content';
import { parseBlueprintRef } from '@mosetta/runtime/naming';
import type { INodeBox, ISlotBox } from '../previewBridge/previewBridgeCommon';
import type { IScreenViewport } from './canvasFrameWatch';
import { GhostGeometry, TAG_HEIGHT } from './ghosts';
import { PopoverPlacer } from './popoverPlacement';
import type { IPopoverPlacement, IRect } from './popoverPlacement';

export const CONTROL_HEIGHT = 20;
const ACTION_SIZE = 34;
const TAB_SIZE = 26;
const STRIP_MIN_WIDTH = 176;
export const INSERT_POPOVER_WIDTH = 320;
export const RESIZE_MEASURE_MS = 120;
export const SCROLL_LULL_MS = 600;
/** how far a reported viewport may sit from the frame's own box and still be the same frame */
export const VIEWPORT_MATCH_PX = 1;
/** the longest the overlay waits for a measurement of the frame it draws on before showing what it has */
export const STALE_GEOMETRY_MS = 2000;

export interface ICanvasSettings {
  readonly paletteSlot?: string;
}

export type TAddTarget = { readonly of: 'container' } | { readonly of: 'page' };

export interface IAddPoint {
  readonly key: string;
  readonly title: string;
  readonly testId:
    | 'inspector-add-child-before-button'
    | 'inspector-add-child-after-button'
    | 'inspector-add-before-button'
    | 'inspector-add-after-button';
  readonly at: IInsertionPoint;
  readonly target: TAddTarget;
}

export type TGhostPlace = 'top' | 'bottom' | 'left' | 'right' | 'free';

export interface IGhost {
  readonly point: IAddPoint;
  readonly place: TGhostPlace;
  readonly at: { readonly x: number; readonly y: number } | null;
  readonly words: string;
  readonly side: 'start' | 'end' | 'inside';
}

export type TVersionBadge
  = | { readonly kind: 'draft'; readonly name: string; readonly saving: boolean }
    | { readonly kind: 'revision'; readonly rev: number; readonly status: 'published' | 'archived' | null };

export interface INewDraftControl {
  readonly busy: boolean;
  readonly onNewDraft: () => void;
}

export interface IUpdatesControl {
  readonly count: number;
  readonly onOpen: () => void;
}

export interface IPublishControl {
  readonly busy: boolean;
  readonly dirty: boolean;
  readonly onPublish: () => void;
}

export interface IToolFace {
  readonly id: string;
  readonly label: string;
  readonly iconUrl?: string;
}

export interface ISelectionLayout extends IRect {
  readonly inside: boolean;
  readonly actionX: number;
  readonly actionY: number;
  readonly stripRight: number;
  readonly stripLift: number;
  readonly stripWidth: number;
  readonly above: number;
  readonly below: number;
  readonly left: number;
  readonly right: number;
  readonly middle: number;
  readonly center: number;
}

/** Pure domain model for Canvas overlay geometry, ghost placement, and tree lookups. */
export class CanvasOverlayModel {
  static shortName(reference: string): string {
    return parseBlueprintRef(reference)?.tile ?? reference;
  }

  static tileLabel(reference: string): { name: string; version: string; full: string } {
    const parsed = parseBlueprintRef(reference);
    if (!parsed) return { name: reference, version: '', full: reference };
    const version = parsed.version.replaceAll('_', '.');
    return { name: parsed.tile, version, full: `${parsed.pkg}/${parsed.tile}@${version}` };
  }

  /** Only the visible intersection is outlined. Size and popover placement still use the real box. */
  static selectionLayout(box: IRect, view: IScreenViewport, actions = 2): ISelectionLayout | null {
    const inset = view.stickyTopInset ?? 0;
    // The header itself (and its children) can be selected.
    const top = box.y >= 0 && box.y + box.height <= inset ? 0 : inset;
    const x = Math.max(0, box.x);
    const y = Math.max(top, box.y);
    const width = Math.min(view.width, box.x + box.width) - x;
    const height = Math.min(view.height, box.y + box.height) - y;
    if (width <= 0 || height <= 0) return null;

    // Reserve the middle of the edge for the tab. On narrow blocks give it a separate row.
    const inside = y - top < CONTROL_HEIGHT;
    const outside = view.width + (view.rightRoom ?? 0) - x - width >= ACTION_SIZE;
    const actionX = outside ? width : Math.max(-x, width - ACTION_SIZE);
    const actionY = Math.max(top - y, Math.min(0, view.height - y - actions * ACTION_SIZE));
    const reserve = actions && !outside && (inside || actionY < 0) ? ACTION_SIZE : 0;
    const room = (width - TAB_SIZE) / 2 - reserve;
    const narrow = room < STRIP_MIN_WIDTH;
    const stripWidth = Math.min(view.width - reserve, narrow ? Math.max(width - reserve, STRIP_MIN_WIDTH) : room);
    const stripRight = Math.min(reserve, x + width - stripWidth);
    const row = inside ? CONTROL_HEIGHT : 0;
    // When just a sliver is visible at the bottom, keep two distinct hit targets.
    // On a narrow block the strip occupies the same column, so lift it with the tabs.
    const last = view.height - y - TAB_SIZE;
    const above = Math.min(last - TAB_SIZE, narrow ? row : inside || y - top < TAB_SIZE ? 0 : -TAB_SIZE);
    const below = Math.min(last, Math.max(height, above + TAB_SIZE));
    const stripLift = narrow && !inside ? Math.max(0, -above) : 0;
    const middle = Math.min(last, Math.max(row, (height - TAB_SIZE) / 2));
    const left = Math.max(0, x - TAB_SIZE) - x;
    const edge = Math.min(view.width - x - TAB_SIZE, Math.max(width, left + TAB_SIZE));
    const overlaps = actions > 0 && middle < actionY + actions * ACTION_SIZE
      && edge < actionX + ACTION_SIZE && edge + TAB_SIZE > actionX;
    const right = overlaps ? Math.max(-x, actionX - TAB_SIZE) : edge;
    const tabLimit = actions && !outside ? actionX : view.width - x;
    const center = Math.max(-x, Math.min(tabLimit - TAB_SIZE, (width - TAB_SIZE) / 2));
    return { x, y, width, height, inside, actionX, actionY, stripRight, stripLift, stripWidth, above, below, left, right, center, middle };
  }

  static slotLabel(owner: string, slot: string): string {
    return `${owner}#${slot}`;
  }

  static hasRoom(slot: ISlotBox): boolean {
    return slot.max === 'many' || slot.filled < slot.max;
  }

  static drawableArea(slot: ISlotBox): NonNullable<ISlotBox['area']> | null {
    return slot.area && slot.area.width > 0 && slot.area.height > 0 ? slot.area : null;
  }

  static referencesOf(node: IBlueprintNodeDoc | IPageDoc | null): string[] {
    if (!node) return [];
    return (node.children ?? []).reduce<string[]>(
      (all, child) => [...all, ...CanvasOverlayModel.referencesOf(child)],
      [node.reference],
    );
  }

  static unitNodeIds(node: IBlueprintNodeDoc | IPageDoc): string[] {
    return (node.children ?? []).reduce<string[]>(
      (all, child) => [...all, ...(unitOf(child.reference) ? [child.id] : []), ...CanvasOverlayModel.unitNodeIds(child)],
      [],
    );
  }

  static parentOfNode(root: IPageDoc | IBlueprintNodeDoc, id: string): IBlueprintNodeDoc | null {
    for (const child of root.children ?? []) {
      if (child.id === id) return root;
      const deeper = CanvasOverlayModel.parentOfNode(child, id);
      if (deeper) return deeper;
    }
    return null;
  }

  static wideFieldWidth(stage: HTMLElement | null, stageWidth: number): number {
    const view = stage?.ownerDocument.defaultView;
    const shown = stage?.getBoundingClientRect().width ?? 0;
    const scale = shown > 0 && stageWidth > 0 ? shown / stageWidth : 1;
    const half = (view?.innerWidth ?? stageWidth * 2) / 2 / scale;
    return Math.min(stageWidth - 16, Math.round(half + 64));
  }

  static pageSettingsPlacement(popoverWidth: number, stageSize: { width: number; height: number }): IPopoverPlacement {
    const width = Math.min(popoverWidth, stageSize.width - 16);
    const y = 8;
    return {
      x: Math.max(8, stageSize.width - width - 8),
      y,
      width,
      maxHeight: Math.max(160, stageSize.height - y - 8),
      fromBottom: false,
      side: 'below',
    };
  }

  static computeGhosts(options: {
    readonly doc: IPageDoc | null;
    readonly revision: number | null;
    readonly selectedId: string | null;
    readonly liveSlots: readonly ISlotBox[];
    readonly byId: ReadonlyMap<string, INodeBox>;
  }): IGhost[] {
    const { doc, revision, selectedId, liveSlots, byId } = options;
    if (!doc || revision != null) return [];
    if (!selectedId || selectedId === doc.id) {
      return CanvasOverlayModel.rootGhosts(doc, byId);
    }
    const found: IGhost[] = [];
    for (const slot of liveSlots.filter((s) => s.ownerId === selectedId && CanvasOverlayModel.hasRoom(s) && s.filled === 0)) {
      const area = CanvasOverlayModel.drawableArea(slot);
      const inside = CanvasOverlayModel.slotLabel(CanvasOverlayModel.nameOf(slot.ownerId, byId), slot.slot);
      const into = CanvasOverlayModel.pointAt({
        parentId: slot.ownerId, slotName: slot.slot, index: 0, title: `add into ${inside}`, testId: 'inspector-add-child-after-button',
      });
      found.push({
        point: into,
        place: 'free',
        at: area ? { x: area.x, y: area.y } : { x: slot.x, y: slot.y },
        words: CanvasOverlayModel.capitalized(into.title),
        side: 'inside',
      });
    }
    found.push(...CanvasOverlayModel.siblingGhosts({ doc, selectedId, liveSlots, byId }));
    return found;
  }

  static stagePoint<T extends { x: number; y: number }>(point: T, origin?: { x: number; y: number }): T {
    return origin ? { ...point, x: point.x + origin.x, y: point.y + origin.y } : point;
  }

  static computeInsertPlacement(options: {
    readonly point: IInsertionPoint | null;
    readonly landingBox: INodeBox | undefined;
    readonly pickedGhost: IGhost | undefined;
    readonly selectedBox: INodeBox | undefined;
    readonly stageSize: { width: number; height: number };
  }): IPopoverPlacement | null {
    const { point, landingBox, pickedGhost, selectedBox, stageSize } = options;
    if (!point) return null;
    const anchor = landingBox
      ?? (pickedGhost?.place !== 'free' ? selectedBox : undefined)
      ?? (pickedGhost?.at ? { ...pickedGhost.at, width: INSERT_POPOVER_WIDTH / 2, height: TAG_HEIGHT } : null);
    return PopoverPlacer.place(anchor, stageSize, { top: 44, width: INSERT_POPOVER_WIDTH, minHeight: 260 });
  }

  /** the region a container's add point offers, as the preview renders it now */
  static markedAreaOf(marked: IAddPoint | null, liveSlots: readonly ISlotBox[]): IRect | null {
    if (!marked || marked.target.of !== 'container') return null;
    const slot = liveSlots.find((s) => s.ownerId === marked.at.parentId && s.slot === marked.at.slot);
    return slot ? CanvasOverlayModel.drawableArea(slot) : null;
  }

  static nameOf(nodeId: string, byId: ReadonlyMap<string, INodeBox>): string {
    const box = byId.get(nodeId);
    return box ? CanvasOverlayModel.shortName(box.reference) : nodeId;
  }

  private static capitalized(title: string): string {
    return `${title.charAt(0).toUpperCase()}${title.slice(1)}`;
  }

  private static pointAt(input: {
    readonly parentId: string;
    readonly slotName: string;
    readonly index: number;
    readonly title: string;
    readonly testId: IAddPoint['testId'];
    readonly target?: TAddTarget;
  }): IAddPoint {
    const { parentId, slotName, index, title, testId, target = { of: 'container' } } = input;
    return {
      key: `${parentId}:${slotName}:${index}`,
      title,
      testId,
      at: { parentId, slot: slotName, index, label: title },
      target,
    };
  }

  private static rootGhosts(doc: IPageDoc, byId: ReadonlyMap<string, INodeBox>): IGhost[] {
    const children = doc.children ?? [];
    const drawn = children.map((child) => byId.get(child.id)).filter((box) => box !== undefined);
    if (!drawn.length) {
      const first = CanvasOverlayModel.pointAt({
        parentId: doc.id, slotName: DEFAULT_SLOT, index: 0, title: 'add the first block', testId: 'inspector-add-child-after-button', target: { of: 'page' },
      });
      return [{ point: first, place: 'free', at: { x: 8, y: 8 }, words: CanvasOverlayModel.capitalized(first.title), side: 'inside' }];
    }
    const first = drawn[0];
    const last = drawn[drawn.length - 1];
    const start = CanvasOverlayModel.pointAt({
      parentId: doc.id, slotName: DEFAULT_SLOT, index: 0, title: `add above ${CanvasOverlayModel.nameOf(children[0].id, byId)}`, testId: 'inspector-add-child-before-button', target: { of: 'page' },
    });
    const end = CanvasOverlayModel.pointAt({
      parentId: doc.id, slotName: DEFAULT_SLOT, index: children.length, title: `add below ${CanvasOverlayModel.nameOf(children[children.length - 1].id, byId)}`, testId: 'inspector-add-child-after-button', target: { of: 'page' },
    });
    return [
      { point: start, place: 'free', at: { x: first.x, y: Math.max(0, first.y - TAG_HEIGHT) }, words: CanvasOverlayModel.capitalized(start.title), side: 'start' },
      { point: end, place: 'free', at: { x: last.x, y: last.y + last.height }, words: CanvasOverlayModel.capitalized(end.title), side: 'end' },
    ];
  }

  private static siblingGhosts(options: {
    readonly doc: IPageDoc;
    readonly selectedId: string;
    readonly liveSlots: readonly ISlotBox[];
    readonly byId: ReadonlyMap<string, INodeBox>;
  }): IGhost[] {
    const { doc, selectedId, liveSlots, byId } = options;
    const parent = CanvasOverlayModel.parentOfNode(doc, selectedId);
    const box = byId.get(selectedId);
    if (!parent || !box) return [];
    const slotName = PageTreeOps.findNode(doc, selectedId)?.slot ?? DEFAULT_SLOT;
    const siblings = (parent.children ?? []).filter((child) => (child.slot ?? DEFAULT_SLOT) === slotName);
    const index = siblings.findIndex((child) => child.id === selectedId);
    const declared = liveSlots.find((s) => s.ownerId === parent.id && s.slot === slotName);
    if (index < 0 || (declared && !CanvasOverlayModel.hasRoom(declared))) return [];
    const row = (declared?.axis ?? GhostGeometry.axisAmong(siblings.map((child) => byId.get(child.id)), index)) === 'row';
    const target: TAddTarget = parent.id === doc.id ? { of: 'page' } : { of: 'container' };
    const name = CanvasOverlayModel.nameOf(selectedId, byId);
    const before = CanvasOverlayModel.pointAt({ parentId: parent.id, slotName, index, title: `add before ${name}`, testId: 'inspector-add-before-button', target });
    const after = CanvasOverlayModel.pointAt({ parentId: parent.id, slotName, index: index + 1, title: `add after ${name}`, testId: 'inspector-add-after-button', target });
    return [
      { point: before, place: row ? 'left' : 'top', at: null, words: row ? 'Add left' : 'Add above', side: 'start' },
      { point: after, place: row ? 'right' : 'bottom', at: null, words: row ? 'Add right' : 'Add below', side: 'end' },
    ];
  }
}
