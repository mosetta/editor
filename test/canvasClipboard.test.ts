// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { EditingSession } from '@mosetta/content';
import type { IBlueprintNodeDoc, ICatalogEntry } from '@mosetta/content';
import { ProvideDi } from '@mosetta/react/internal';
import { EDITING_CLIPBOARD_TOKEN, ensureEditingClipboard, serializeBlocks } from '../tiles/content/editingClipboard';
import { CanvasClipboardController } from '../tiles/canvas/canvasClipboard';
import { CanvasClipboardIndicator, useCanvasClipboard } from '../tiles/canvas/canvasClipboardIndicator';
import { clipboardPreview } from '../tiles/canvas/canvasClipboardPreview';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const node = (id: string, extra: Partial<IBlueprintNodeDoc> = {}): IBlueprintNodeDoc => ({
  id, reference: 'kit@1.2.3/card', children: [], ...extra,
});
const branch = node('a', { children: [node('b'), node('c', { slot: 'aside', children: [node('d')] })] });

it('counts whole forests and limits the visible rows while preserving order, depth and slots', () => {
  const preview = clipboardPreview([branch, ...Array.from({ length: 100 }, (_, index) => node(String(index)))]);
  expect(preview.rows).toHaveLength(14);
  expect(preview.count).toBe(104);
  expect(preview.more).toBe(90);
  expect(preview.rows.slice(0, 5).map((row) => [row.id, row.depth, row.slot])).toEqual([
    ['a', 0, null], ['b', 1, 'default'], ['c', 1, 'aside'], ['d', 2, 'default'], ['0', 0, null],
  ]);
});

describe('editor clipboard', () => {
  let di: DiContainer;
  let session: EditingSession;
  let text: string;
  const store = () => di.getByToken(EDITING_CLIPBOARD_TOKEN);
  const writeText = vi.fn(async (value: string) => { text = value; });
  const readText = vi.fn(async () => text);

  beforeEach(() => {
    text = '';
    di = new DiContainer();
    session = new EditingSession();
    session.openPage('home', 'draft', node('page', { children: [branch, node('e')] }));
    session.selectNode('a');
    vi.stubGlobal('navigator', { clipboard: { readText, writeText } });
    ensureEditingClipboard(di, session);
  });

  afterEach(() => {
    di.dispose();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('updates a mounted indicator from toolbar and keyboard, opens on focus and hover, clears and resets', async () => {
    const host = document.createElement('div');
    host.className = 'canvas-view';
    document.body.append(host);
    const root = createRoot(host);
    const catalog = [{ id: branch.reference, iconUrl: '/card.svg' }] as ICatalogEntry[];
    function Probe() {
      useCanvasClipboard(session, catalog);
      return createElement(CanvasClipboardIndicator);
    }
    const indicator = () => host.querySelector<HTMLButtonElement>('[data-test-id="canvas-clipboard-indicator"]');
    const popover = () => host.querySelector('[data-test-id="canvas-clipboard-popover"]');
    try {
      act(() => root.render(createElement(ProvideDi, { di }, createElement(Probe))));
      expect(indicator()).toBeNull();
      await act(async () => CanvasClipboardController.copySelection(session, null));
      expect(text).toBe(serializeBlocks([branch]));
      expect(popover()).toBeNull();
      act(() => indicator()?.focus());
      expect(popover()?.textContent).toContain('Copied · 4 blocks');
      expect(popover()?.textContent).toContain('#asidecard#c');
      expect(popover()?.querySelector('img')?.getAttribute('src')).toBe('/card.svg');
      expect(readText).not.toHaveBeenCalled();
      act(() => indicator()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      expect(popover()).toBeNull();
      act(() => indicator()?.dispatchEvent(new Event('pointerover', { bubbles: true })));
      expect(popover()).not.toBeNull();
      session.selectNode('e');
      await act(async () => CanvasClipboardController.cutSelection(session, null));
      expect(popover()?.textContent).toContain('Cut · 1 block');
      expect(session.snapshot().doc?.children).toEqual([branch]);
      await act(async () => host.querySelector<HTMLButtonElement>('[data-test-id="canvas-clipboard-clear"]')?.click());
      expect(indicator()).toBeNull();
      expect(text).toBe('');
      session.selectNode('a');
      const copy = new Event('copy', { cancelable: true });
      Object.defineProperty(copy, 'clipboardData', { value: { setData: vi.fn() } });
      act(() => window.dispatchEvent(copy));
      expect(copy.defaultPrevented).toBe(true);
      expect(indicator()?.getAttribute('aria-label')).toContain('Copied · 4 blocks');
      act(() => store().reset());
      expect(indicator()).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it('leaves unrelated system clipboard text intact when clearing the editor', async () => {
    store().record('Copied', [branch]);
    text = 'copied in another application';
    await store().clear();
    expect(store().snapshot()).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('ignores a pending write after reset and does not erase a newer copy during a slow clear', async () => {
    const pending = store().pendingWrite();
    store().reset();
    expect(pending('Cut', [branch])).toBe(false);
    expect(store().snapshot()).toBeNull();
    text = serializeBlocks([branch]);
    store().record('Copied', [branch]);
    const clearing = store().clear();
    store().record('Cut', [branch]);
    await clearing;
    expect(store().snapshot()?.mode).toBe('Cut');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('keeps the selection if the browser rejects a cut or the user moves before the write completes', async () => {
    writeText.mockRejectedValueOnce(new Error('permission denied'));
    CanvasClipboardController.cutSelection(session, null);
    await Promise.resolve();
    expect(session.snapshot().doc?.children).toHaveLength(2);
    CanvasClipboardController.cutSelection(session, null);
    session.selectNode('e');
    await Promise.resolve();
    expect(session.snapshot().doc?.children).toHaveLength(2);
  });
});
