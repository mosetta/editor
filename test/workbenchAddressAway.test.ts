// The address of the editor tabs away from the editor: an open or an activation takes the user
// into it, a tab that closed in the background is only remembered. That record arrives when the
// server answers; followed, it would override the section the user opened in the meantime.
import { describe, expect, it } from 'vitest';
import { TABS_MEMORY_KEY, WorkbenchAddress } from '../tiles/workbench/workbenchAddress';
import type { IAddressRecordSnapshot } from '../tiles/workbench/workspaceAddressSync';
import { WorkspaceAddressSync } from '../tiles/workbench/workspaceAddressSync';
import { WorkspaceStorage } from '../tiles/workbench/workspaceStorage';

const base = '/workbench';
const kit = { kind: 'pages' as const, page: 'kit', revision: 2 };
const card = { kind: 'prefabs' as const, page: 'card', draftId: 'd1' };

/** The relative address of a document in the editor, as the workbench moves to it. */
const editorPath = (doc: typeof kit): string => {
  const { pathname, version } = WorkbenchAddress.pathOfView(base, { view: 'editor', ...doc });
  const query = new URLSearchParams(version).toString();
  return query ? `${pathname}?${query}` : pathname;
};

/** A browser on `path` whose storage, address changes and history entries stay open to inspection. */
function browserOn(path: string): { sync: WorkspaceAddressSync; assigned: string[]; pushed: string[]; remembered: () => string | null } {
  const store = new Map<string, string>();
  const memory = {
    getItem: (key: string): string | null => store.get(key) ?? null,
    setItem: (key: string, value: string): void => void store.set(key, value),
    removeItem: (key: string): void => void store.delete(key),
  };
  const assigned: string[] = [];
  const pushed: string[] = [];
  const host = {
    URL,
    URLSearchParams,
    location: {
      href: `https://platform.test${path}`,
      pathname: path.split('?')[0],
      search: path.includes('?') ? path.slice(path.indexOf('?')) : '',
      assign: (href: string): void => void assigned.push(href),
    },
    history: {
      state: null,
      pushState: (_state: unknown, _title: string, href: string): void => void pushed.push(href),
      replaceState: (): void => undefined,
    },
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
    localStorage: memory,
    sessionStorage: memory,
  };
  const sync = new WorkspaceAddressSync({
    host: host as unknown as Window & typeof globalThis,
    base,
    router: null,
    storage: new WorkspaceStorage(host as unknown as Pick<Window, 'localStorage' | 'sessionStorage'>),
  });
  return { sync, assigned, pushed, remembered: () => memory.getItem(TABS_MEMORY_KEY) };
}

const record = (changes: Partial<IAddressRecordSnapshot> = {}): IAddressRecordSnapshot => ({
  push: true,
  follow: true,
  frontDoc: kit,
  openDocs: [kit],
  treeWidth: undefined,
  tool: undefined,
  ...changes,
});

describe('workbench address away from the editor', () => {
  it('an open or an activation takes the user from a list into the editor and remembers the tabs', () => {
    const { sync, assigned, remembered } = browserOn('/workbench/pages');
    sync.record(record());
    expect(assigned).toEqual([editorPath(kit)]);
    expect(remembered()).toBe(WorkbenchAddress.serializeOpenDocs([kit]));
  });

  it('a tab that closed in the background is remembered and leaves the user on the list', () => {
    const { sync, assigned, pushed, remembered } = browserOn('/workbench/prefabs');
    sync.record(record({ follow: false, frontDoc: card, openDocs: [card] }));
    expect(assigned).toEqual([]);
    expect(pushed).toEqual([]);
    expect(remembered()).toBe(WorkbenchAddress.serializeOpenDocs([card]));
  });

  it('a record that does not push changes nothing away from the editor', () => {
    const { sync, assigned, pushed, remembered } = browserOn('/workbench/palettes');
    sync.record(record({ push: false, openDocs: [kit, card] }));
    expect(assigned).toEqual([]);
    expect(pushed).toEqual([]);
    expect(remembered()).toBeNull();
  });

  it('on the editor the address follows the front tab whatever the record would do elsewhere', () => {
    const { sync, assigned, pushed } = browserOn('/workbench/pages/kit?rev=2');
    sync.record(record({ follow: false, frontDoc: card, openDocs: [card] }));
    expect(assigned).toEqual([]);
    const open = WorkbenchAddress.serializeOpenDocs([card]);
    expect(pushed).toEqual([`https://platform.test${editorPath(card)}&open=${open}`]);
  });
});
