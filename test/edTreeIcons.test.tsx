// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditingSession, type ICatalogEntry, type IDistributionEntry } from '@mosetta/content';
import { catalogVersions } from '../tiles/content/catalogVersions';
import { TreeIcon, TreeIconResolver } from '../tiles/treeView/treeViewIcons';
import { NodeRow } from '../tiles/treeView/treeViewNodeRow';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
});

function resolver(tile: string | undefined, palette?: string): TreeIconResolver {
  const components: ICatalogEntry[] = [{
    id: 'kit@1/text/component',
    reference: { namespace: 'kit', version: '1', name: 'text', type: 'component' },
    hasEditor: false,
    iconUrl: tile,
  }];
  const distributions: IDistributionEntry[] = [
    { id: 'kit@2', title: 'Kit', namespace: 'kit', version: '2', iconUrl: '/newer.svg' },
    { id: 'kit@1', title: 'Kit', namespace: 'kit', version: '1', iconUrl: palette },
  ];
  return new TreeIconResolver(components, catalogVersions(components, distributions));
}

describe('Tree icons and guides', () => {
  it('uses the exact tile, then its palette, then a theme-aware glyph on load errors', () => {
    const icons = resolver('https://cdn.test/text.svg', '/kit.svg');
    const icon = () => host.querySelector('[data-test-id="tree-icon"]')!;
    act(() => root.render(<TreeIcon reference="kit@1/text" icons={icons} />));
    expect(icon().getAttribute('src')).toBe('https://cdn.test/text.svg');
    act(() => icon().dispatchEvent(new Event('error')));
    expect(icon().getAttribute('src')).toBe('/kit.svg');
    act(() => icon().dispatchEvent(new Event('error')));
    expect(icon().getAttribute('data-glyph')).toBe('block');
    expect(icon().getAttribute('stroke')).toBe('currentColor');
    act(() => root.render(<TreeIcon reference="kit@1/box" icons={icons} />));
    expect(icon().getAttribute('src')).toBe('/kit.svg');
    act(() => root.render(<TreeIcon reference="site@live/nav/prefab" icons={icons} />));
    expect(icon().getAttribute('data-glyph')).toBe('prefab');
  });

  it('rejects executable URLs and markup from either catalog source', () => {
    for (const unsafe of ['javascript:alert(1)', 'data:image/svg+xml,<svg/>', '<svg onload="alert(1)"/>', '//remote.test/a']) {
      expect(resolver(unsafe, '/kit.svg').urls('kit@1/text')).toEqual(['/kit.svg']);
      expect(resolver(undefined, unsafe).urls('kit@1/text')).toEqual([]);
    }
  });

  it('only paints guides for visible ancestors, including empty slots and folded branches', () => {
    const session = new EditingSession();
    const doc = {
      id: 'page', reference: 'kit@1/page', pattern: '/',
      children: [{
        id: 'box', reference: 'kit@1/box',
        children: [{ id: 'text', reference: 'kit@1/text', children: [] }],
      }],
    };
    session.openPage('home', 'draft1', doc);
    session.setDeclaredSlots([{ parentId: 'page', slot: 'empty' }]);
    session.selectNode('text');
    const props = {
      doc, node: doc, session, state: session.snapshot(), depth: 0, icons: resolver('/a.svg'),
      readOnly: false, notices: null, dragId: null, movingFamily: new Set<string>(),
      prefabTreeOf: () => null, off: [], upgrades: new Map(), onFold: () => {},
    };
    const guides = () => [...host.querySelectorAll<HTMLElement>('[data-test-id="tree-guides"]')];
    act(() => root.render(<NodeRow {...props} folded={new Set()} />));
    expect(guides().map((row) => row.style.width)).toEqual(['14px', '28px', '42px', '56px', '14px']);
    expect(guides().map((row) => row.hasAttribute('data-active'))).toEqual([true, true, true, true, false]);
    expect(host.querySelector('[data-slot="empty"] [data-glyph="slot"]')).toBeTruthy();
    act(() => root.render(<NodeRow {...props} folded={new Set(['box'])} />));
    expect(guides().map((row) => row.style.width)).toEqual(['14px', '28px', '14px']);
  });
});
