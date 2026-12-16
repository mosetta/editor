// @vitest-environment jsdom
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { EditingSession } from '@mosetta/content';
import { ProvideDi } from '@mosetta/react/internal';
import { CanvasInspectorOverlay } from '../tiles/canvas/canvasInspectorOverlay';
import { CanvasOverlayModel } from '../tiles/canvas/canvasOverlayModel';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

it('offers both insertion points immediately and tracks the visible selection between frame measurements', async () => {
  const di = new DiContainer();
  const host = document.createElement('div');
  const root = createRoot(host);
  const session = new EditingSession();
  const selectedNode = { id: 'hero', reference: 'kit@1.2.3/heading', children: [] };
  const doc = { id: 'page', reference: 'kit@1.2.3/page', children: [selectedNode] };
  session.openPage('home', 'draft', doc);
  session.selectNode(selectedNode.id);
  const box = { ...selectedNode, x: 0, y: 120, width: 900, height: 900, depth: 1 };
  const byId = new Map([[box.id, box]]);
  const gluedGhosts = CanvasOverlayModel.computeGhosts({ doc, selectedId: box.id, revision: null, byId, liveSlots: [] });
  const overlayRef = createRef<HTMLDivElement>();
  const onPickPlace = vi.fn();
  const view = createElement(CanvasInspectorOverlay, {
    doc, state: session.snapshot(), session, connected: true, stale: false, inspecting: true, boxes: [box],
    slots: [], byId, overlayRef, stageSize: { width: 800, height: 600, stickyTopInset: 60 },
    marked: null, markedRect: null, landingBox: undefined, restingSlots: [], hoveredBox: undefined,
    hoverCtrl: false, pickedBoxes: [], selectedBox: box, selectedNode, settingsShown: false, showSettings: false,
    settingsLoading: false, gluedGhosts, ghostOnSeam: undefined, freeGhosts: [],
    onToggleSettings: vi.fn(), onPickPlace, onHoverAdd: vi.fn(),
  });
  try {
    act(() => root.render(createElement(ProvideDi, { di }, view)));
    const outline = host.querySelector<HTMLElement>('[data-outline="select"]')!;
    expect(outline.dataset.inside).toBe('false');
    expect(outline.querySelector('[data-outline-size]')?.textContent).toBe('900×900');
    expect(outline.querySelector('[data-test-id="inspector-name-tip"]')?.textContent).toBe('heading · 1.2.3');
    const tabs = Array.from(outline.querySelectorAll<HTMLButtonElement>('[data-add-place]'));
    expect(tabs.map((tab) => tab.getAttribute('aria-label'))).toEqual(['Add above', 'Add below']);
    for (const tab of tabs) tab.click();
    expect(onPickPlace.mock.calls.map(([at]) => at.index)).toEqual([0, 1]);

    overlayRef.current!.style.setProperty('--canvas-scroll-dy', '-200px');
    await Promise.resolve();
    expect(outline.dataset.inside).toBe('true');
    expect(outline.style.transform).toBe('translate(0px, 260px)');
    expect(outline.style.height).toBe('540px');
    expect(outline.style.width).toBe('800px');
  } finally {
    act(() => root.unmount());
    di.dispose();
  }
});
