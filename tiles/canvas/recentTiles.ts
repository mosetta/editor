import { RECENT_BLOCKS_KEY } from '../content/blockPickerModel';
import type { IPickItem } from '../content/blockPickerModel';

const LIMIT = 5;

interface IRecentTilesHost {
  readonly localStorage: Pick<Storage, 'getItem' | 'setItem'>;
}

function uniqueKeys(values: readonly unknown[]): string[] {
  const keys = new Set<string>();
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) keys.add(value);
    if (keys.size === LIMIT) break;
  }
  return [...keys];
}

/** The picker stores only full references, including the tile version or the prefab namespace. */
export class RecentTiles {
  static read(host: IRecentTilesHost): string[] {
    try {
      const parsed: unknown = JSON.parse(host.localStorage.getItem(RECENT_BLOCKS_KEY) ?? '[]');
      return Array.isArray(parsed) ? uniqueKeys(parsed) : [];
    } catch {
      // fallback: blocked storage or malformed history leaves the catalog usable.
      return [];
    }
  }

  static note(host: IRecentTilesHost, key: string): string[] {
    const next = uniqueKeys([key, ...RecentTiles.read(host)]);
    try {
      host.localStorage.setItem(RECENT_BLOCKS_KEY, JSON.stringify(next));
    } catch {
      // safe: a denied write or a full quota must not undo an insertion.
    }
    return next;
  }

  /** Resolve against this insertion point without forgetting entries available elsewhere. */
  static available(keys: readonly string[], offered: readonly IPickItem[]): IPickItem[] {
    return uniqueKeys(keys)
      .map((key) => offered.find((item) => item.key === key))
      .filter((item): item is IPickItem => item !== undefined);
  }
}
