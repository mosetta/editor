// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { RecentTiles } from '../tiles/canvas/recentTiles';
import { RECENT_BLOCKS_KEY } from '../tiles/content/blockPickerModel';
import type { IPickItem } from '../tiles/content/blockPickerModel';

afterEach(() => window.localStorage.removeItem(RECENT_BLOCKS_KEY));

describe('recently inserted tiles', () => {
  it('persists five distinct references, moving a repeated insertion to the front', () => {
    expect(RecentTiles.read(window)).toEqual([]);
    for (const key of ['a', 'b', 'c', 'd', 'e', 'b', 'f']) RecentTiles.note(window, key);
    const expected = ['f', 'b', 'e', 'd', 'c'];
    expect(JSON.parse(window.localStorage.getItem(RECENT_BLOCKS_KEY)!)).toEqual(expected);
    expect(RecentTiles.read(window)).toEqual(expected);
  });

  it('preserves MRU order and badges, matching only exact references offered for this project and slot', () => {
    const tile: IPickItem = { key: '@kit/ui@1.2.0/card', kind: 'component', label: 'Card', text: 'card', branch: '@kit/ui' };
    const prefab: IPickItem = { key: 'site@live/card/prefab', kind: 'prefab', label: 'Card', text: 'card', branch: 'Prefabs' };
    const keys = ['other@live/card/prefab', prefab.key, '@kit/ui@1.0.0/card', tile.key, '@kit/blog@1.0.0/card'];
    window.localStorage.setItem(RECENT_BLOCKS_KEY, JSON.stringify(keys));
    const recent = RecentTiles.read(window);
    expect(RecentTiles.available(recent, [])).toEqual([]);
    expect(RecentTiles.available(recent, [tile])).toEqual([tile]);
    expect(RecentTiles.available(recent, [tile, prefab])).toEqual([prefab, tile]);
    expect(RecentTiles.read(window)).toEqual(keys);
  });

  it('recovers from invalid browser data and limits an oversized list after deduplication', () => {
    for (const raw of ['{', 'null', '{}', '"a"']) {
      window.localStorage.setItem(RECENT_BLOCKS_KEY, raw);
      expect(RecentTiles.read(window)).toEqual([]);
    }
    window.localStorage.setItem(RECENT_BLOCKS_KEY, '[null, 3, "", "a", "a", "b", "c", "d", "e", "f"]');
    expect(RecentTiles.read(window)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('does not throw when access is denied or the quota is exhausted', () => {
    const denied = {
      get localStorage(): Storage { throw new DOMException('Denied', 'SecurityError'); },
    };
    expect(RecentTiles.read(denied)).toEqual([]);
    expect(RecentTiles.note(denied, 'a')).toEqual(['a']);
    const full = {
      getItem: () => '["a"]',
      setItem() { throw new DOMException('Full', 'QuotaExceededError'); },
    };
    expect(RecentTiles.note({ localStorage: full }, 'b')).toEqual(['b', 'a']);
  });
});
