import { describe, expect, it, vi } from 'vitest';
import type { IPageDoc } from '@mosetta/content';
import { EditorRequestError } from '../src/errors';
import { CanvasOverlayModel } from '../tiles/canvas/canvasOverlayModel';
import { CanvasSelectionLayout } from '../tiles/canvas/canvasSelectionLayout';
import { projectRect, projectViewport } from '../tiles/canvas/canvasFrameWatch';
import { CanvasClipboardController } from '../tiles/canvas/canvasClipboard';
import type { INodeBox, ISlotBox } from '../tiles/previewBridge/previewBridgeCommon';

const REF_ROOT = 'kit@0.0.1/page';
const REF_HEAD = 'kit@0.0.1/heading';
const REF_CARD = 'kit@0.0.1/card';
const REF_PREFAB = 'site@live/hero/prefab';

const box = (id: string, reference: string, x: number, y: number, width = 200, height = 50): INodeBox => ({
  id, reference, depth: 1, x, y, width, height,
});

type TSelection = NonNullable<ReturnType<typeof CanvasOverlayModel.selectionLayout>>;
interface IControlBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** What the stylesheet draws for a selection layout, in canvas pixels: the four insertion tabs and the two buttons. */
function controlBoxes(layout: TSelection): Record<'top' | 'bottom' | 'left' | 'right' | 'settings' | 'remove', IControlBox> {
  const pair = layout.actionsBelow
    ? { settings: { x: layout.actionX, y: layout.actionY - 1, w: layout.actionLength, h: layout.actionDepth },
      remove: { x: layout.actionX + layout.actionLength - 1, y: layout.actionY - 1, w: layout.actionLength + 1, h: layout.actionDepth } }
    : { settings: { x: layout.actionsInside ? layout.actionX : layout.actionX - 1, y: layout.actionY, w: layout.actionDepth, h: layout.actionLength },
      remove: { x: layout.actionsInside ? layout.actionX : layout.actionX - 1, y: layout.actionY + layout.actionLength - 1, w: layout.actionDepth, h: layout.actionLength + 1 } };
  return {
    top: { x: layout.aboveX, y: layout.aboveInside ? layout.above : layout.above + 1, w: layout.tabLength, h: layout.tabDepth },
    bottom: { x: layout.belowX, y: layout.belowInside ? layout.below : layout.below - 1, w: layout.tabLength, h: layout.tabDepth },
    left: { x: layout.leftX, y: layout.leftY, w: layout.tabDepth, h: layout.tabLength },
    right: { x: layout.rightX, y: layout.rightY, w: layout.tabDepth, h: layout.tabLength },
    ...pair,
  };
}

const sharedArea = (a: IControlBox, b: IControlBox): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const TABS = ['top', 'bottom', 'left', 'right'] as const;
const BUTTONS = ['settings', 'remove'] as const;

describe('CanvasOverlayModel', () => {
  it('collects references, prefab node ids, and parent links across a blueprint tree', () => {
    const doc: IPageDoc = {
      id: 'root',
      reference: REF_ROOT,
      children: [
        { id: 'n1', reference: REF_HEAD, children: [] },
        { id: 'p1', reference: REF_PREFAB, children: [{ id: 'n2', reference: REF_CARD, children: [] }] },
      ],
    };
    expect(CanvasOverlayModel.shortName(REF_HEAD)).toBe('heading');
    expect(CanvasOverlayModel.referencesOf(doc)).toEqual([REF_ROOT, REF_HEAD, REF_PREFAB, REF_CARD]);
    expect(CanvasOverlayModel.unitNodeIds(doc)).toEqual(['p1']);
    expect(CanvasOverlayModel.parentOfNode(doc, 'n2')?.id).toBe('p1');
    expect(CanvasOverlayModel.parentOfNode(doc, 'root')).toBeNull();
  });

  it('computes root ghosts for empty and populated pages and suppresses ghosts on read-only revisions', () => {
    const emptyDoc: IPageDoc = { id: 'root', reference: REF_ROOT, children: [] };
    const emptyGhosts = CanvasOverlayModel.computeGhosts({
      doc: emptyDoc, revision: null, selectedId: null, liveSlots: [], byId: new Map(),
    });
    expect(emptyGhosts).toHaveLength(1);
    expect(emptyGhosts[0].point.testId).toBe('inspector-add-child-after-button');

    expect(CanvasOverlayModel.computeGhosts({
      doc: emptyDoc, revision: 3, selectedId: null, liveSlots: [], byId: new Map(),
    })).toEqual([]);

    const doc: IPageDoc = {
      id: 'root',
      reference: REF_ROOT,
      children: [
        { id: 'a', reference: REF_HEAD, children: [] },
        { id: 'b', reference: REF_CARD, children: [] },
      ],
    };
    const byId = new Map<string, INodeBox>([
      ['a', box('a', REF_HEAD, 10, 40, 300, 50)],
      ['b', box('b', REF_CARD, 10, 110, 300, 80)],
    ]);
    const ghosts = CanvasOverlayModel.computeGhosts({ doc, revision: null, selectedId: 'root', liveSlots: [], byId });
    expect(ghosts.map((g) => g.side)).toEqual(['start', 'end']);
    expect(ghosts.map((g) => [g.at, g.point.at.index])).toEqual([[null, 0], [null, 2]]);
    expect(ghosts.map((g) => g.words)).toEqual(['Add at the beginning', 'Add at the end']);
    expect(CanvasOverlayModel.computeGhosts({
      doc, revision: null, selectedId: null, liveSlots: [], byId: new Map(),
    })).toEqual(ghosts);
  });

  it('offers glued sibling ghosts along sibling axis plus free ghosts for empty declared slots', () => {
    const doc: IPageDoc = {
      id: 'root',
      reference: REF_ROOT,
      children: [
        { id: 'a', reference: REF_CARD, children: [] },
        { id: 'b', reference: REF_CARD, children: [] },
      ],
    };
    const byId = new Map<string, INodeBox>([
      ['a', box('a', REF_CARD, 0, 20, 100, 40)],
      ['b', box('b', REF_CARD, 120, 20, 100, 40)],
    ]);
    const liveSlots: ISlotBox[] = [{
      ownerId: 'a', slot: 'body', max: 'many', min: 0, filled: 0, x: 12, y: 28, area: { x: 10, y: 25, width: 80, height: 30 },
    }];
    const ghosts = CanvasOverlayModel.computeGhosts({ doc, revision: null, selectedId: 'a', liveSlots, byId });
    expect(ghosts.map((g) => g.place)).toEqual(['free', 'left', 'right']);
    expect(ghosts[0].point.title).toBe('add into card#body');
  });

  it('formats the palette, tile and version without losing scope or a nested name', () => {
    expect(CanvasOverlayModel.tileLabel('@mosetta/landing@0.0.52/editorialHeading')).toEqual({
      name: 'editorialHeading', version: '0.0.52', full: '@mosetta/landing/editorialHeading@0.0.52',
    });
    expect(CanvasOverlayModel.tileLabel('kit@1.2.3/card/title').full).toBe('kit/card/title@1.2.3');
    expect(CanvasOverlayModel.tileLabel('stand-in').full).toBe('stand-in');
  });

  it('clips all edges below the sticky header and keeps both insertion tabs and the strip inside', () => {
    const view = { width: 900, height: 500, stickyTopInset: 62 };
    const layout = CanvasOverlayModel.selectionLayout(box('a', REF_HEAD, -70, -120, 1100, 900), view);
    expect(layout).toMatchObject({
      x: 0, y: 62, width: 900, height: 438, inside: true, actionX: 866, actionY: 20, stripRight: 0, above: 0, below: 412, leftInside: true, right: 874, aboveX: 430, belowX: 430,
    });
    expect(CanvasOverlayModel.selectionLayout(box('a', REF_HEAD, 0, -200), view)).toBeNull();
    expect(CanvasOverlayModel.selectionLayout(box('a', REF_HEAD, 0, 0, 900, 62), view)?.y).toBe(0);
  });

  it('moves the strip inside only when there is too little space above and shifts it away from the right edge', () => {
    const view = { width: 800, height: 600, stickyTopInset: 50 };
    const layoutAt = (y: number) => CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 710, y, 120, 120), view);
    expect(layoutAt(70)).toMatchObject({ inside: false, stripWidth: 800, stripRight: 0, width: 90 });
    expect(layoutAt(69)).toMatchObject({ inside: true, above: 20 });
  });

  it('keeps both hit targets separate on a narrow selection clipped at the bottom', () => {
    const view = { width: 800, height: 600 };
    const layout = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 710, 595, 120, 120), view);
    expect(layout).toMatchObject({ height: 5, above: -47, below: -21, aboveInside: false });
  });

  it('projects scroll and sticky geometry once, then offsets popover anchors into the canvas', () => {
    const view = projectViewport({ width: 1920, height: 1080, stickyTopInset: 74 }, 0.375, 120);
    const selected = projectRect(box('a', REF_CARD, 16, -400, 1800, 3600), 0.375);
    const visible = CanvasOverlayModel.selectionLayout(selected, view)!;
    expect(visible).toMatchObject({ x: 6, y: 27.75, width: 675, height: 377.25, actionX: 675, actionY: 54, inside: true });
    expect(CanvasOverlayModel.stagePoint(selected, { x: 120, y: 90 })).toMatchObject({ x: 126, y: -60 });
  });

  it('uses the top gutter for the label and insertion tab without moving the clipped outline', () => {
    const screen = projectViewport({ width: 412, height: 915 }, 0.75, 120, 26);
    const opening = box('a', REF_HEAD, 0, -40, 309, 640);
    const layout = CanvasOverlayModel.selectionLayout(opening, screen)!;
    expect(layout).toMatchObject({ y: 0, height: 600, inside: false, above: -26, actionY: 34 });
    expect(layout.actionY - layout.actionTail).toBe(24);
    for (const topRoom of [0, 19, 20, 25, 26]) {
      const shown = CanvasOverlayModel.selectionLayout(opening, { ...screen, topRoom })!;
      expect(shown.inside).toBe(topRoom < 20);
      expect(shown.aboveInside).toBe(topRoom < 26);
    }
    const pinned = CanvasOverlayModel.selectionLayout(opening, { ...screen, stickyTopInset: 52 })!;
    expect(pinned).toMatchObject({ y: 52, inside: true, above: 0, actionY: 54 });
    expect(pinned.actionY - pinned.actionTail - 20).toBe(24);
  });

  it('reduces the straight run on short edges before clamping the pair', () => {
    const layout = CanvasOverlayModel.selectionLayout(box('a', REF_HEAD, 0, 90, 300, 112), { width: 600, height: 500 })!;
    expect(layout.actionY).toBe(22);
    expect(layout.actionY + 2 * layout.actionLength + layout.actionTail).toBe(layout.height);
  });

  it('moves the slot caption to an unobstructed edge and keeps it visible while scrolling', () => {
    const area = { x: 24, y: 50, width: 263, height: 365 };
    const screen = { x: 0, y: 0, width: 320, height: 640 };
    const tab = { x: 94, y: 30, width: 22, height: 20 };
    expect(CanvasSelectionLayout.captionTop(area, screen, 18, [])).toBe(32);
    expect(CanvasSelectionLayout.captionTop(area, screen, 18, [tab])).toBe(415);
    expect(CanvasSelectionLayout.captionTop(area, { ...screen, height: 310 }, 18, [tab])).toBe(288);
    expect(CanvasSelectionLayout.captionTop({ ...area, y: -400 }, screen, 18, [])).toBeNull();
    expect(CanvasSelectionLayout.captionTop(area, screen, 18, [screen])).toBeNull();
  });

  it('uses the canvas edge for actions and clamps the pair at the visible bottom', () => {
    const selected = box('a', REF_CARD, 0, -270, 350, 1200);
    const view = { width: 350, height: 500, stickyTopInset: 33 };
    expect(CanvasOverlayModel.selectionLayout(selected, { ...view, rightRoom: 34 }))
      .toMatchObject({ x: 0, y: 33, height: 467, actionX: 350, actionY: 54, inside: true });
    expect(CanvasOverlayModel.selectionLayout(selected, { ...view, rightRoom: 33 })?.actionX).toBe(316);
    expect(CanvasOverlayModel.selectionLayout({ ...selected, y: 490 }, view)?.actionY).toBe(-70);
  });

  it('places compact actions under short buttons and beside tall, narrow nodes', () => {
    const view = { width: 500, height: 600 };
    const short = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 100, 100, 192, 29), view)!;
    expect(short).toMatchObject({ small: true, actionsBelow: true, actionY: 29, right: 192, leftInside: false });
    expect(short.middle + short.tabLength).toBeLessThanOrEqual(short.actionY);
    const tall = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 100, 100, 30, 190), view)!;
    expect(tall).toMatchObject({ small: true, actionsBelow: false, actionX: 30, actionY: 30 });
    expect(tall.aboveX).toBeGreaterThanOrEqual(0);
  });

  it('keeps the lower tab adjacent to the pair even on a thumbnail', () => {
    const tiny = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 135, 80, 46, 26), { width: 500, height: 600 })!;
    expect(tiny.actionsBelow).toBe(true);
    expect(tiny.belowX + tiny.tabLength + tiny.tabTail).toBeLessThanOrEqual(tiny.actionX - tiny.actionTail);
    expect(tiny.belowX + tiny.tabLength).toBeGreaterThan(0);
  });

  it('slides only the upper tab to clear the actual label and both wings', () => {
    const view = { width: 820, height: 620 };
    const selected = box('a', REF_HEAD, 50, 70, 446, 480);
    const regular = CanvasOverlayModel.selectionLayout(selected, view, 2, 140)!;
    const wide = CanvasOverlayModel.selectionLayout(selected, view, 2, 218)!;
    expect(regular.aboveX).toEqual(regular.belowX);
    expect(wide.aboveX).toBeLessThan(regular.aboveX);
    expect(wide.aboveX + wide.tabLength + wide.tabTail + 8).toBeLessThan(446 - 218);
    expect(wide.belowX).toBe(regular.belowX);
    expect(CanvasOverlayModel.selectionLayout(selected, view, 2, 430)?.aboveInside).toBe(true);
  });

  it('turns the pair inward under the label at the canvas edge', () => {
    const view = { width: 600, height: 500 };
    for (const y of [55, -68]) {
      const layout = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 0, y, 600, 800), view)!;
      expect(layout).toMatchObject({ actionsInside: true, actionX: 566, actionY: y < 0 ? 20 : 0 });
    }
  });

  it('keeps the right insertion button clear of vertical actions on short rows', () => {
    for (const width of [150, 500]) {
      const layout = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 0, 100, 150, 106), { width, height: 600 })!;
      expect(layout.right + layout.tabDepth).toBeLessThanOrEqual(layout.actionX);
    }
  });

  it('keeps the insertion tabs off the action buttons of a block collapsed to a point', () => {
    // A 1×1 picture in a desktop preview shown at half scale: the block a media upload leaves on the page.
    const collapsed = CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 0, 176, 0.5, 0.5), { width: 718, height: 449 }, 2, 117)!;
    expect(collapsed).toMatchObject({ small: true, actionsBelow: true, aboveInside: true, belowInside: true });
    const drawn = controlBoxes(collapsed);
    // `Math.max` leaves a negative zero at the canvas edge; the stylesheet draws it as zero
    const drawnAtZero = Object.fromEntries(Object.entries(drawn).map(([name, rect]) => [name, { ...rect, x: rect.x || 0, y: rect.y || 0 }]));
    expect(drawnAtZero.settings).toEqual({ x: 0, y: -0.5, w: 26, h: 22 });
    expect(drawnAtZero.remove).toEqual({ x: 25, y: -0.5, w: 27, h: 22 });
    // Nothing fits to the left of the canvas edge, so both tabs take the place after the buttons.
    expect(drawnAtZero.top).toEqual({ x: 56, y: 0, w: 22, h: 20 });
    expect(drawn.bottom.x).toBe(56);
    for (const tab of TABS) for (const button of BUTTONS) expect(sharedArea(drawn[tab], drawn[button]), `${tab} over ${button}`).toBe(0);
    // The same block away from the canvas edge: the buttons centre under it and the upper tab fits before them.
    const indented = controlBoxes(CanvasOverlayModel.selectionLayout(box('a', REF_CARD, 300, 176, 0.5, 0.5), { width: 718, height: 449 }, 2, 117)!);
    expect(indented.settings.x).toBe(-9.75);
    expect(indented.top.x).toBe(indented.settings.x - collapsed.tabTail - collapsed.tabLength);
    for (const tab of TABS) for (const button of BUTTONS) expect(sharedArea(indented[tab], indented[button]), `${tab} over ${button}`).toBe(0);
  });

  it('lays no insertion tab over an action button anywhere on the screen', () => {
    const widths = [0.5, 1, 8, 20, 24, 40, 60, 90, 119, 120, 150, 200, 400];
    const heights = [0.5, 1, 8, 20, 30, 60, 99, 100, 150, 300];
    let checked = 0;
    const covered: string[] = [];
    for (const [screenWidth, screenHeight] of [[390, 400], [827, 600]] as const) {
      for (const width of widths) for (const height of heights) for (const x of [0, 100]) {
        // every edge of the block against every edge of the screen
        const rows = [-height - 40, -20, -1, 0, 10, 19, 20, 25, 26, 50, 100, screenHeight - height - 30, screenHeight - height - 22,
          screenHeight - height - 21, screenHeight - height - 1, screenHeight - 30, screenHeight - 5, screenHeight + 10];
        for (const y of rows) for (const stickyTopInset of [0, 74]) for (const rightRoom of [0, 200]) for (const labelWidth of [60, 176]) {
          const layout = CanvasOverlayModel.selectionLayout(
            box('a', REF_CARD, x, y, width, height), { width: screenWidth, height: screenHeight, stickyTopInset, rightRoom }, 2, labelWidth);
          if (!layout) continue;
          checked += 1;
          const drawn = controlBoxes(layout);
          for (const tab of TABS) for (const button of BUTTONS) {
            if (sharedArea(drawn[tab], drawn[button]) > 0) covered.push(`${width}×${height} at ${x},${y} in ${screenWidth}×${screenHeight}: ${tab} over ${button}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(50_000);
    expect(covered).toEqual([]);
  });

  it('offers both sibling directions for a lone child according to the containing slot', () => {
    const doc: IPageDoc = { id: 'root', reference: REF_ROOT, children: [{ id: 'a', reference: REF_CARD, children: [] }] };
    const byId = new Map([['a', box('a', REF_CARD, 0, 0)]]);
    const ghosts = (axis: 'row' | 'column') => CanvasOverlayModel.computeGhosts({
      doc, selectedId: 'a', revision: null, byId,
      liveSlots: [{ ownerId: doc.id, slot: 'default', max: 'many', min: 0, filled: 1, x: 0, y: 0, area: null, axis }],
    }).map(({ words, point }) => [words, point.at.index]);
    expect(ghosts('row')).toEqual([['Add left', 0], ['Add right', 1]]);
    expect(ghosts('column')).toEqual([['Add above', 0], ['Add below', 1]]);
  });

  it('computes page settings placement inside stage bounds', () => {
    const placement = CanvasOverlayModel.pageSettingsPlacement(340, { width: 500, height: 400 });
    expect(placement).toEqual({ x: 152, y: 8, width: 340, maxHeight: 384, fromBottom: false, side: 'below' });
  });
});

describe('CanvasClipboardController', () => {
  it('throws EditorRequestError when share endpoint fails or omits url', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response('fail', { status: 503 })) as typeof fetch;
    try {
      await expect(CanvasClipboardController.sharedPreviewLink('tok', '/')).rejects.toBeInstanceOf(EditorRequestError);
      globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;
      await expect(CanvasClipboardController.sharedPreviewLink('tok', '/')).rejects.toBeInstanceOf(EditorRequestError);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
