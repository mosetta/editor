// @vitest-environment jsdom
import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditingSession } from '@mosetta/content';
import { GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { EmbeddedEditorRuntime } from '../src/embedded/embeddedRuntime';
import { LocalTilesHolder } from '../src/embedded/localTilesHolder';
import { RecentTiles } from '../tiles/canvas/recentTiles';
import { TileInsertModal } from '../tiles/canvas/tileInsertModal';
import { RECENT_BLOCKS_KEY } from '../tiles/content/blockPickerModel';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const point = { parentId: 'home', slot: 'body', index: 0, label: 'Add before heading' };
const heading = 'demo@1.0.0/heading';
const initialDoc = {
  id: 'home', reference: 'demo@1.0.0/page', pattern: '/',
  children: [{ id: 'original', reference: heading, slot: 'body', children: [] }],
};
const editorRefs = EmbeddedEditorRuntime.editorRefsFor('1.0.0');
const previewPage = {
  mount(element: HTMLElement) {
    element.textContent = 'Mounted preview';
    return { render() {}, unmount() { element.replaceChildren(); } };
  },
};
const component = { Component: () => null, defaultSettings: () => ({ text: 'Default' }) };
let mounted: { runtime: EmbeddedEditorRuntime; host: HTMLElement; root: Root } | undefined;

afterEach(() => {
  if (mounted) {
    act(() => mounted!.root.unmount());
    mounted.host.remove();
    mounted.runtime.dispose();
    mounted = undefined;
  }
  window.localStorage.removeItem(RECENT_BLOCKS_KEY);
  vi.restoreAllMocks();
});

function Picker({ session }: { session: EditingSession }) {
  const { insertionPoint } = useSyncExternalStore(session.subscribe, session.snapshot);
  return insertionPoint ? <TileInsertModal session={session} point={insertionPoint} /> : null;
}

// A workbench can have a second palette and published project prefabs alongside the embedded kit.
function addProjectCatalog(runtime: EmbeddedEditorRuntime): void {
  const second = EmbeddedEditorRuntime.buildCatalog({
    editorRefs,
    palette: { brand: 'blog', version: '2.0.0', title: 'Blog' },
    tiles: [{ name: 'postHeading', component }],
  });
  const execute = runtime.backend.executeServerAction;
  vi.spyOn(runtime.backend, 'executeServerAction').mockImplementation(async (options) => {
    const result = await execute(options);
    const prefab = { name: 'siteHeader', rev: 1, doc: initialDoc };
    switch (options.request.actionName) {
      case 'publishedPrefabs': return { ...result, output: { ok: true, namespace: 'site', prefabs: [prefab] } };
      case 'prefabTrees': return { ...result, output: { ok: true, prefabs: [prefab] } };
      case 'listComponents': {
        const data = result.output as { components: unknown[]; distributions: unknown[] };
        return { ...result, output: {
          ...data, components: [...data.components, ...second.catalog],
          distributions: [...data.distributions, ...second.distributions],
        } };
      }
      default: return result;
    }
  });
}

async function mount(withProject = false): Promise<EmbeddedEditorRuntime> {
  const runtime = new EmbeddedEditorRuntime({
    editorRefs, initialDoc,
    palette: { brand: 'demo', version: '1.0.0', title: 'Demo Kit', description: 'Layout and text' },
    tiles: ['heading', 'headingLarge', 'button'].map((name) => ({ name, component })),
    outerHolder: new LocalTilesHolder({
      'blog@2.0.0/postHeading': component,
      'demo@1.0.0/page': previewPage,
      '@mosetta/editor@1.0.0/page': previewPage,
    }),
  });
  if (withProject) addProjectCatalog(runtime);
  runtime.session.setInsertionPoint(point);
  const { di } = runtime;
  nodeStatesOf(di).set('canvas', {
    node: { id: 'canvas', reference: editorRefs.canvas, children: [] }, children: [], ssrRendered: false,
  });
  const host = document.createElement('div');
  host.dataset.theme = 'light';
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted = { runtime, host, root };
  await act(async () => {
    root.render(
      <ProvideDi di={di}>
        <ProvideDiScope scope={GlobalScope.singleton()}>
          <ProvideNode value={{ id: 'canvas' }}><Picker session={runtime.session} /></ProvideNode>
        </ProvideDiScope>
      </ProvideDi>,
    );
  });
  return runtime;
}

function find(id: string): HTMLElement | null {
  return document.querySelector(`[data-test-id="${id}"]`);
}

function search(): HTMLInputElement {
  return find('block-picker-search') as HTMLInputElement;
}

async function type(value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search(), value);
    search().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(key: string): Promise<void> {
  await act(async () => {
    search().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

function tiles(): string[] {
  return [...document.querySelectorAll<HTMLElement>('li[data-test-id="palette-item-row"][data-component]')]
    .map((row) => row.dataset.component!);
}

describe('Canvas tile insertion', () => {
  it('keeps the same focused search field across palette navigation and replaces all navigation while searching', async () => {
    RecentTiles.note(window, heading);
    await mount(true);
    const field = search();
    expect(document.activeElement).toBe(field);
    expect(find('canvas-insert-popover')?.textContent).toContain(point.label);
    expect(find('tile-insert-recent')?.textContent).toContain('heading');
    expect(find('tile-insert-recent')?.querySelector('[data-specimen="ready"]')).toBeTruthy();
    const catalog = find('tile-insert-palettes')!;
    expect(catalog.textContent).toContain('Demo Kit');
    expect(catalog.textContent).toContain('demo@1.0.0');
    expect(catalog.textContent).toContain('Layout and text');
    expect(catalog.textContent).toMatch(/3\s+tiles/);
    expect(catalog.textContent).toContain('Blog');
    expect(catalog.textContent).toContain('Prefabs');
    const demo = '[data-test-id="tile-insert-palette"][data-distribution="demo"]';
    await act(async () => catalog.querySelector<HTMLElement>(demo)!.click());
    expect(search()).toBe(field);
    expect(find('tile-insert-grid')).toBeTruthy();
    expect(tiles()).toHaveLength(3);
    expect(tiles().every((key) => key.startsWith('demo@'))).toBe(true);
    await act(async () => find('tile-insert-back')!.click());
    expect(find('tile-insert-palettes')).toBeTruthy();
    await act(async () => document.querySelector<HTMLElement>(demo)!.click());
    await type('руфвштп');
    const blog = 'blog@2.0.0/postHeading';
    expect(tiles()).toContain(blog);
    expect(document.querySelector(`li[data-component="${blog}"]`)?.textContent).toContain('blog');
    expect(tiles()).toContain(heading);
    expect(find('tile-insert-back')).toBeNull();
    expect(find('tile-insert-recent')).toBeNull();
    expect(find('tile-insert-palettes')).toBeNull();
    await act(async () => find('tile-insert-clear')!.click());
    expect(field.value).toBe('');
    expect(find('tile-insert-recent')).toBeTruthy();
    expect(find('tile-insert-palettes')).toBeTruthy();
    await type('haeding');
    expect(tiles()).toContain(heading);
    await type('');
    expect(find('tile-insert-palettes')).toBeTruthy();
    expect(find('tile-insert-recent')).toBeTruthy();
  });

  it('inserts the keyboard selection at the exact position and offers it again on reopening', async () => {
    const { session } = await mount();
    expect(find('tile-insert-recent')).toBeNull();
    await type('heading');
    expect(tiles()).toEqual([heading, 'demo@1.0.0/headingLarge']);
    const selected = 'demo@1.0.0/headingLarge';
    const active = 'li[data-active][data-component]';
    expect(document.querySelector(active)?.getAttribute('data-component')).toBe(heading);
    await press('ArrowDown');
    expect(document.querySelector(active)?.getAttribute('data-component')).toBe(selected);
    await press('ArrowUp');
    expect(document.querySelector(active)?.getAttribute('data-component')).toBe(heading);
    await press('ArrowDown');
    await press('Enter');
    expect(session.snapshot().doc?.children).toMatchObject([
      { reference: selected, slot: 'body', settings: { text: 'Default' } }, { id: 'original' },
    ]);
    expect(session.snapshot().insertionPoint).toBeNull();
    expect(find('canvas-insert-popover')).toBeNull();
    expect(RecentTiles.read(window)).toEqual([selected]);
    await act(async () => session.setInsertionPoint(point));
    await act(async () => find('tile-insert-recent')!.querySelector<HTMLElement>('[role="button"]')!.click());
    expect(session.snapshot().doc?.children.map((node) => node.reference)).toEqual([selected, selected, heading]);
    expect(RecentTiles.read(window)).toEqual([selected]);
  });

  it('searches project prefabs together with palette tiles and inserts the live reference', async () => {
    const { session } = await mount(true);
    await type('head');
    expect(tiles()).toContain(heading);
    const row = document.querySelector<HTMLElement>('li[data-test-id="palette-prefab-row"][data-prefab="siteHeader"]');
    expect(row).toBeTruthy();
    await act(async () => row!.querySelector<HTMLElement>('[role="button"]')!.click());
    expect(session.snapshot().doc?.children[0].reference).toBe('site@live/siteHeader/prefab');
  });

  it('follows the local theme through the portal and dismisses by backdrop or close button', async () => {
    const { session } = await mount();
    const backdrop = find('canvas-insert-popover-backdrop')!;
    expect(backdrop.dataset.theme).toBe('light');
    await act(async () => { mounted!.host.dataset.theme = 'dark'; });
    expect(backdrop.dataset.theme).toBe('dark');
    await act(async () => {
      backdrop.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      backdrop.click();
    });
    expect(session.snapshot().insertionPoint).toBeNull();
    await act(async () => session.setInsertionPoint(point));
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')!.click());
    expect(session.snapshot().insertionPoint).toBeNull();
    expect(session.snapshot().doc).toEqual(initialDoc);
    expect(RecentTiles.read(window)).toEqual([]);
  });

  it('keeps the picker open on load failure and only remembers a successful retry', async () => {
    const { session, holder } = await mount();
    await type('button');
    vi.spyOn(holder, 'loadModule').mockResolvedValueOnce(holder.getModule('demo@1.0.0/missing'));
    await press('Enter');
    expect(session.snapshot().doc).toEqual(initialDoc);
    expect(find('canvas-insert-popover')?.querySelector('[role="alert"]')).toBeTruthy();
    expect(RecentTiles.read(window)).toEqual([]);
    await press('Enter');
    expect(session.snapshot().doc?.children[0].reference).toBe('demo@1.0.0/button');
    expect(RecentTiles.read(window)).toEqual(['demo@1.0.0/button']);
  });

  it('discards a late module when the original insertion point has been cancelled', async () => {
    const { session, holder } = await mount();
    await type('button');
    const pending = Promise.withResolvers<ReturnType<typeof holder.getModule>>();
    const loading = vi.spyOn(holder, 'loadModule').mockReturnValueOnce(pending.promise);
    await press('Enter');
    expect(loading.mock.calls[0][0]).toBe('demo@1.0.0/button');
    await press('Escape');
    await act(async () => session.setInsertionPoint({ ...point, index: 1 }));
    await act(async () => pending.resolve(holder.getModule('demo@1.0.0/button')));
    expect(session.snapshot().doc).toEqual(initialDoc);
    expect(session.snapshot().insertionPoint?.index).toBe(1);
    expect(RecentTiles.read(window)).toEqual([]);
  });

  it('ignores Enter with no match and closes on Escape without recording a pick', async () => {
    const { session } = await mount();
    await type('missingTileName');
    await press('Enter');
    expect(session.snapshot().insertionPoint).toEqual(point);
    await press('Escape');
    expect(find('canvas-insert-popover')).toBeNull();
    expect(session.snapshot().doc).toEqual(initialDoc);
    expect(RecentTiles.read(window)).toEqual([]);
  });
});
