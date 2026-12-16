// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { NODE_ID_ATTRIBUTE } from '@mosetta/react/internal';
import { PreviewDomInspector } from '../tiles/previewBridge/previewAgentDom';
import { RevealPing } from '../tiles/canvas/revealPing';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'elementsFromPoint');
  document.body.replaceChildren();
});

function header(position: string, top: number, height: number, width = window.innerWidth): HTMLElement {
  const element = document.createElement('header');
  element.style.position = position;
  document.body.append(element);
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, width, height));
  return element;
}

it('uses the deepest visible sticky or fixed header across the top strip', () => {
  const hidden = header('fixed', 0, 100);
  hidden.style.opacity = '0';
  const hits = [
    header('sticky', -4, 50), header('fixed', 8, 52, window.innerWidth / 2),
    header('fixed', 9, 70), header('sticky', 0, 120, window.innerWidth / 2 - 1),
    header('relative', 0, 240), hidden, header('fixed', 0, window.innerHeight),
  ];
  document.elementsFromPoint = () => hits;
  const inspector = new PreviewDomInspector(window, document);
  expect(inspector.stickyTopInset()).toBe(60);
  hits.splice(1);
  expect(inspector.stickyTopInset()).toBe(46);
  hits.length = 0;
  expect(inspector.stickyTopInset()).toBe(0);
});

it('reveals an expanded prefab below a pinned header', () => {
  const bar = header('fixed', 0, 55);
  document.elementsFromPoint = () => [bar];
  const host = document.createElement('div');
  host.setAttribute(NODE_ID_ATTRIBUTE, 'card/title');
  const target = header('relative', 5, 28);
  target.scrollIntoView = vi.fn();
  host.append(target);
  document.body.append(host);
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  new PreviewDomInspector(window, document).revealNode('card');
  expect(target.scrollIntoView).toHaveBeenCalledOnce();
  expect(scroll).toHaveBeenCalledWith({ top: -50, behavior: 'instant' });
});

it('only flashes on a fresh selection, including a repeated pick of the same block', () => {
  const el = document.createElement('div');
  const root = createRoot(el);
  const box = { id: 'hero', reference: 'kit@1.2.3/hero', x: 1, y: 80, width: 420, height: 48, depth: 1 };
  const show = (stamp: number): void => {
    act(() => root.render(createElement(RevealPing, { stamp, box })));
  };
  show(4);
  expect(el.firstChild).toBeNull();
  show(5);
  expect(el.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  act(() => { el.firstChild?.dispatchEvent(new Event('animationend', { bubbles: true })); });
  expect(el.firstChild).toBeNull();
  show(6);
  expect(el.firstChild).not.toBeNull();
  act(() => root.unmount());
});
