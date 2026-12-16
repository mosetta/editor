// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { WorkspaceStorage } from '../tiles/workbench/workspaceStorage';
import { TreePanel } from '../tiles/content/treePanel';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function mountPanel() {
  const desk = document.createElement('div');
  const root = createRoot(desk);
  const committed = vi.fn();
  function Editor() {
    const [width, setWidth] = useState(280);
    return createElement(TreePanel, {
      width, defaultWidth: 280, children: 'Tree',
      onCommit(next) {
        committed(next);
        setWidth(next);
      },
    });
  }
  act(() => root.render(createElement(Editor)));
  const handle = desk.querySelector<HTMLElement>('[role="separator"]')!;
  handle.setPointerCapture = vi.fn();
  function pointer(type: string, clientX: number, pointerId = 1): void {
    const event = new MouseEvent(type, { bubbles: true, clientX });
    Object.defineProperty(event, 'pointerId', { value: pointerId });
    act(() => { handle.dispatchEvent(event); });
  }
  function key(key: string): void {
    act(() => { handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key })); });
  }
  onTestFinished(() => { act(() => root.unmount()); });
  return { handle, panel: desk.querySelector('aside')!, pointer, key, committed };
}

describe('Editor tree splitter', () => {
  it('persists embedded widths independently and falls back when the host blocks storage', () => {
    const storage = new WorkspaceStorage(window);
    storage.writeEmbeddedWidth(336);
    expect(new WorkspaceStorage(window).readEmbeddedWidth()).toBe(336);
    expect(storage.readWidths().size).toBe(0);
    const blocked = new WorkspaceStorage({
      get localStorage(): Storage { throw new DOMException('Denied', 'SecurityError'); },
      sessionStorage: window.sessionStorage,
    });
    blocked.writeEmbeddedWidth(336);
    expect(blocked.readEmbeddedWidth()).toBe(248);
  });

  it('supports keyboard limits, visible width and double-click reset', () => {
    const { handle, panel, key } = mountPanel();
    expect(handle.tabIndex).toBe(0);
    expect(handle.getAttribute('aria-controls')).toBe(panel.id);
    key('ArrowRight');
    expect(panel.style.width).toBe('290px');
    key('Home');
    key('ArrowLeft');
    expect(handle.getAttribute('aria-valuenow')).toBe('180');
    key('End');
    key('ArrowRight');
    expect(handle.getAttribute('aria-valuenow')).toBe('520');
    act(() => { handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(panel.style.width).toBe('280px');
  });

  it('previews only the captured pointer, cancels cleanly and commits once on release', () => {
    const { handle, panel, pointer, committed } = mountPanel();
    pointer('pointerdown', 280);
    pointer('pointermove', 360);
    pointer('pointerup', 440, 2);
    expect(panel.style.width).toBe('360px');
    expect(handle.hasAttribute('data-tree-resizing')).toBe(true);
    pointer('lostpointercapture', 360);
    expect(panel.style.width).toBe('280px');
    expect(handle.hasAttribute('data-tree-resizing')).toBe(false);
    expect(committed).not.toHaveBeenCalled();
    pointer('pointerdown', 280);
    pointer('pointerup', 800);
    pointer('lostpointercapture', 800);
    expect(committed).toHaveBeenCalledTimes(1);
    expect(committed).toHaveBeenCalledWith(520);
  });
});
