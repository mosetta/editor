// @vitest-environment jsdom
// The "?" help point of the Workbench in a real DOM: how it opens and closes, what it wears, and
// what it says. The popover itself is @mosetta/ui's; here it is read through the Workbench's point.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { HELP_TOPICS } from '../tiles/content/helpManifest';
import type { THelpTopicId } from '../tiles/content/helpManifest';
import { HelpPoint } from '../tiles/content/helpPoint';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface IMounted {
  readonly host: HTMLDivElement;
  readonly root: Root;
}

let mounted: IMounted | undefined;

/** the point as a section renders it: inside a themed surface, beside a heading, before the next control */
function mountPoint(topic: THelpTopicId, theme = 'dark'): HTMLButtonElement {
  const host = document.createElement('section');
  host.setAttribute('data-theme', theme);
  document.body.appendChild(host);
  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  nodeStatesOf(di).set('secrets', {
    node: { id: 'secrets', reference: '@mosetta/editor@0.0.0/secretsView', settings: {}, children: [] },
    ssrRendered: false,
    children: [],
  });
  const row = createElement('div', { className: 'wb-heading-row' },
    createElement('h1', null, 'Secrets'),
    createElement(HelpPoint, { topic }),
    createElement('button', { type: 'button', 'data-test-id': 'next-control' }, 'Next control'));
  const node = createElement(ProvideNode, { value: { id: 'secrets' } }, row);
  const scope = createElement(ProvideDiScope, { scope: GlobalScope.singleton() }, node);
  const root = createRoot(host);
  act(() => root.render(createElement(ProvideDi, { di }, scope)));
  mounted = { host, root };
  const point = host.querySelector<HTMLButtonElement>('[data-test-id="help-point"]');
  expect(point).not.toBeNull();
  return point!;
}

const panel = () => document.querySelector<HTMLElement>('[data-test-id="help-point-popover"]');
const link = () => document.querySelector<HTMLAnchorElement>('[data-test-id="help-point-link"]');

function fire(target: EventTarget, event: Event): void {
  act(() => {
    target.dispatchEvent(event);
  });
}

const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) => fire(target, new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const pointerDown = (target: EventTarget) => fire(target, new Event('pointerdown', { bubbles: true, cancelable: true }));
const click = (target: EventTarget) => act(() => (target as HTMLElement).click());

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount());
    mounted.host.remove();
    mounted = undefined;
  }
  vi.restoreAllMocks();
});

describe('HelpPoint', () => {
  it('reads its name, its two lines and its guide from the manifest, and tells the pointer what the click opens', () => {
    const point = mountPoint('secrets');
    const topic = HELP_TOPICS.secrets;
    expect(point.textContent).toBe('?');
    expect(point.getAttribute('aria-label')).toBe(`About ${topic.title}`);
    expect(point.getAttribute('aria-haspopup')).toBe('dialog');
    expect(point.getAttribute('aria-expanded')).toBe('false');
    expect(point.getAttribute('data-help-topic')).toBe('secrets');
    expect(point.getAttribute('data-tooltip')).toBe(`About ${topic.title} — what it is and where to read more`);
    expect(panel()).toBeNull();

    click(point);
    expect(panel()!.getAttribute('role')).toBe('dialog');
    expect(panel()!.getAttribute('aria-label')).toBe(`About ${topic.title}`);
    expect(document.getElementById(panel()!.getAttribute('aria-describedby') ?? '')!.textContent).toBe(topic.summary);
    // The page of the test is served from localhost: its documentation is the mosetta.dev stage.
    expect(link()!.href).toBe(`https://docs.mosetta.dev/${topic.guide.slug}#${topic.guide.anchor}`);
    expect(link()!.target).toBe('_blank');
    expect(link()!.textContent).toContain('Read\u00A0guide\u00A0→');
    // The words live in one place: every topic says something of its own and leads somewhere of its own.
    const targets = Object.values(HELP_TOPICS).map((topic) => `${topic.guide.slug}#${topic.guide.anchor}`);
    expect(new Set(targets).size).toBe(Object.keys(HELP_TOPICS).length);
  });

  it('@ui:workbench.context-help.open-close-and-focus opens with a click, a tap, Enter and Space, and closes on Escape, Tab out, a click elsewhere and the window losing focus', () => {
    const point = mountPoint('pages');
    // click
    click(point);
    expect(panel()).not.toBeNull();
    expect(point.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(panel());
    // the pointer can travel from the point into the panel and rest on the link
    pointerDown(link());
    pointerDown(panel());
    expect(panel()).not.toBeNull();
    // Escape closes and returns focus to the point
    press(document, 'Escape');
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(point);
    // tap: the touch press of the point, then its click
    pointerDown(point);
    click(point);
    expect(panel()).not.toBeNull();
    // Tab out closes and leaves the focus on the point, where the page goes on to its next control
    press(panel()!, 'Tab');
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(point);
    // Enter: one press is one toggle, although a button also turns Enter into a click
    press(point, 'Enter');
    expect(panel()).not.toBeNull();
    press(point, 'Enter');
    expect(panel()).toBeNull();
    // Space
    press(point, ' ');
    expect(panel()).not.toBeNull();
    // a pointer press elsewhere closes without pulling the focus back
    pointerDown(mounted!.host.querySelector('[data-test-id="next-control"]')!);
    expect(panel()).toBeNull();
    expect(document.activeElement).not.toBe(point);
    // the window losing focus, as when the guide opens in its new tab
    click(point);
    expect(panel()).not.toBeNull();
    fire(window, new Event('blur'));
    expect(panel()).toBeNull();
    // a second click on the point closes it and keeps the focus there
    click(point);
    pointerDown(point);
    expect(panel()).not.toBeNull();
    click(point);
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(point);
    // with the panel gone the point tells the pointer again what it opens
    expect(point.getAttribute('data-tooltip')).toContain('About Pages');
  });

  it('@ui:workbench.context-help.theme-and-placement wears the theme around its point and follows it inside the window', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(700);
    const rect = { top: 100, left: 700, width: 24, height: 24, right: 724, bottom: 124, x: 700, y: 100, toJSON: () => ({}) };
    const dark = mountPoint('domains', 'dark');
    vi.spyOn(dark, 'getBoundingClientRect').mockReturnValue(rect);
    click(dark);
    const wrapper = panel()!.parentElement!;
    // dark: the panel carries the theme of the surface its point stands in, and the scope of its module
    expect(wrapper.getAttribute('data-theme')).toBe('dark');
    expect(wrapper.className).toMatch(/^m-[A-Za-z0-9-]+-[0-9a-f]{8}$/);
    Object.defineProperties(panel(), { offsetWidth: { configurable: true, get: () => 300 }, offsetHeight: { configurable: true, get: () => 80 } });
    // measured at its real size on the next scroll or resize: near the right edge the panel is held inside the window
    fire(window, new Event('resize'));
    expect(panel()!.style.left).toBe('692px');
    expect(panel()!.getAttribute('data-placement')).toBe('bottom');
    // the point scrolls down to the bottom edge: the panel goes over it
    rect.top = 660;
    rect.y = 660;
    fire(mounted!.host, new Event('scroll'));
    expect(panel()!.getAttribute('data-placement')).toBe('top');
    expect(panel()!.style.top).toBe(`${660 - 6 - 80}px`);
    // a scroll that changes nothing draws nothing again
    const before = panel();
    fire(mounted!.host, new Event('scroll'));
    expect(panel()).toBe(before);
    // the window grows: the panel comes back under the point
    rect.top = 120;
    rect.y = 120;
    fire(window, new Event('resize'));
    expect(panel()!.getAttribute('data-placement')).toBe('bottom');
    act(() => mounted!.root.unmount());
    mounted!.host.remove();
    mounted = undefined;
    document.body.replaceChildren();

    // light: read again when the point is opened
    const light = mountPoint('domains', 'light');
    click(light);
    expect(panel()!.parentElement!.getAttribute('data-theme')).toBe('light');
  });
});
