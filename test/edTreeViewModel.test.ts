import { describe, expect, it } from 'vitest';
import { DEFAULT_SLOT } from '@mosetta/react/internal';
import type { IBlueprintNodeDoc, IEditingState } from '@mosetta/content';
import { EditingSession, IDLE_EDITING_STATE } from '@mosetta/content';
import { TreeFoldModel } from '../tiles/treeView/treeFoldModel';
import { TreeViewModel } from '../tiles/treeView/treeViewModel';

const REF_ROOT = 'kit@0.0.1/page';
const REF_BOX = 'kit@0.0.1/box';
const REF_TEXT = 'kit@0.0.1/text';
const REF_PREFAB = 'site@live/header/prefab';
const REF_OUTLET = '@mosetta/core@0.0.1/outlet';

function makeTree(): IBlueprintNodeDoc {
  return {
    id: 'root',
    reference: REF_ROOT,
    children: [
      {
        id: 'sec',
        reference: REF_BOX,
        children: [
          { id: 't1', reference: REF_TEXT, children: [] },
          { id: 't2', reference: REF_TEXT, slot: 'aside', children: [] },
        ],
      },
      { id: 'hdr', reference: REF_PREFAB, children: [] },
    ],
  };
}

describe('TreeViewModel', () => {
  it('formats short names for regular blocks and prefabs', () => {
    expect(TreeViewModel.shortName(REF_TEXT)).toBe('text');
    expect(TreeViewModel.shortName(REF_PREFAB)).toBe('prefab · header');
  });

  it('computes ancestors, prefab unfold targets, outlet detection, and moving family subtrees', () => {
    const doc = makeTree();
    expect(TreeViewModel.ancestorsOf(doc, 't1')).toEqual(['root', 'sec']);
    expect(TreeViewModel.ancestorsOf(doc, 'root')).toEqual([]);
    expect(TreeViewModel.unfoldTargetsOf(doc, 'hdr/logo')).toEqual(['root', 'hdr']);
    expect(TreeViewModel.hasOutlet([{ id: 'o', reference: REF_OUTLET, children: [] }])).toBe(true);
    expect(TreeViewModel.hasOutlet([{ id: 't', reference: REF_TEXT, children: [] }])).toBe(false);
    expect([...TreeViewModel.movingFamilyOf(doc, 'sec')]).toEqual(['sec', 't1', 't2']);
  });

  it('builds slot sections including declared empty slots and selected slots, and detects no-op move positions', () => {
    const doc = makeTree();
    const sec = doc.children[0];
    const state = {
      declaredSlots: [{ parentId: 'sec', slot: 'footer' }],
      selectedSlot: { parentId: 'sec', slot: 'header' },
    } as unknown as IEditingState;
    const sections = TreeViewModel.slotSectionsOf(sec, state);
    expect([...sections.keys()]).toEqual([DEFAULT_SLOT, 'aside', 'footer', 'header']);
    expect(sections.get(DEFAULT_SLOT)?.map((c) => c.id)).toEqual(['t1']);
    expect(sections.get('footer')).toEqual([]);

    const kids = [{ id: 'a', reference: REF_TEXT, children: [] }, { id: 'b', reference: REF_TEXT, children: [] }];
    expect(TreeViewModel.isNoOpMovePosition(kids, 'a', 0)).toBe(true);
    expect(TreeViewModel.isNoOpMovePosition(kids, 'a', 1)).toBe(true);
    expect(TreeViewModel.isNoOpMovePosition(kids, 'a', 2)).toBe(false);
  });

  it('scopes fold keys per document kind and page name', () => {
    const folded = new Set([
      TreeViewModel.foldKeyOf('pages', 'home', 'sec'),
      TreeViewModel.foldKeyOf('prefabs', 'home', 'other'),
    ]);
    expect([...TreeViewModel.foldedIdsForDocument(folded, 'pages', 'home')]).toEqual(['sec']);
  });
});

describe('TreeFoldModel', () => {
  it('fits complete levels, including empty slots and the read-only rows of a prefab', () => {
    const doc = { ...makeTree(), pattern: '/' };
    const state = { ...IDLE_EDITING_STATE, doc, declaredSlots: [{ parentId: 'sec', slot: 'empty' }] };
    const prefab = { name: 'header', rev: 1, doc: {
      ...doc, children: [{ id: 'logo', reference: REF_TEXT, children: [] }],
    } };
    function fit(available: number): ReadonlySet<string> {
      return TreeFoldModel.initial(state, (ref) => ref === REF_PREFAB ? prefab : null, { available, node: 25, slot: 20 });
    }
    // Six nodes (including logo) and four slots. Do not open just the first sibling.
    expect(fit(230)).toEqual(new Set());
    expect(fit(229)).toEqual(new Set(['sec', 'hdr']));
    expect(fit(0)).toEqual(new Set(['sec', 'hdr']));
  });

  it('folds hidden descendants too and reveals exactly one additional level when it fits', () => {
    const doc = { ...makeTree(), pattern: '/' };
    doc.children[0].children[0].children.push({ id: 'deep', reference: REF_TEXT, children: [] });
    const state = { ...IDLE_EDITING_STATE, doc };
    function fit(available: number): ReadonlySet<string> {
      return TreeFoldModel.initial(state, () => null, { available, node: 25, slot: 20 });
    }
    expect(fit(184)).toEqual(new Set(['sec', 't1']));
    expect(fit(185)).toEqual(new Set(['t1']));
    expect(fit(230)).toEqual(new Set());
  });

  it('replaces temporary paths and keeps a manually opened path reachable across picks', () => {
    const doc = makeTree();
    const initial = new Set(['sec', 't1', 'hdr']);
    const first = new TreeFoldModel().follow(TreeViewModel.unfoldTargetsOf(doc, 't1'));
    const prefabPath = TreeViewModel.unfoldTargetsOf(doc, 'hdr/logo');
    expect(first.folded(initial)).toEqual(new Set(['t1', 'hdr']));
    expect(first.follow(prefabPath).folded(initial)).toEqual(new Set(['sec', 't1']));
    const pinned = first.toggle(doc, 't1', true).follow(prefabPath);
    expect(pinned.folded(initial)).toEqual(new Set());
    expect(pinned.follow([]).folded(initial)).toEqual(new Set(['hdr']));
  });

  it('restores a manual collapse after temporarily revealing its descendant', () => {
    const doc = makeTree();
    const initial = new Set<string>();
    const hidden = new TreeFoldModel().toggle(doc, 'sec', false);
    const revealed = hidden.follow(TreeViewModel.unfoldTargetsOf(doc, 't2'));
    expect(revealed.folded(initial)).toEqual(new Set());
    expect(revealed.follow([]).folded(initial)).toEqual(new Set(['sec']));
    expect(revealed.toggle(doc, 'sec', false).folded(initial)).toEqual(new Set(['sec']));
  });
});

describe('Tree moves', () => {
  it('resolves coincident anchors by depth and keeps the lower edge after the gap opens', () => {
    const outer = { top: 100, bottom: 100, left: 36 };
    const inner = { ...outer, left: 64 };
    expect(TreeViewModel.landingAt([inner, outer], 40, 101)).toBe(outer);
    expect(TreeViewModel.landingAt([inner, outer], 92, 101)).toBe(inner);
    const open = { ...inner, top: 24 };
    expect(TreeViewModel.landingAt([open], 92, 101)).toBe(open);
    expect(TreeViewModel.landingAt([open], 92, 117)).toBeUndefined();
  });

  it('rejects cycles, stale slots, invalid indices, no-ops, roots and read-only documents', () => {
    const session = new EditingSession();
    const doc = { ...makeTree(), pattern: '/' };
    session.openPage('home', 'draft', doc);
    session.selectSlot('sec', 'removed');
    for (const [id, owner, slot, index] of [
      ['sec', 't1', DEFAULT_SLOT, 0], ['sec', 'sec', 'aside', 0], ['root', 'sec', DEFAULT_SLOT, 0],
      ['t1', 'root', DEFAULT_SLOT, -1], ['t1', 'root', DEFAULT_SLOT, 3], ['hdr', 'sec', 'removed', 0],
      ['sec', 'root', DEFAULT_SLOT, 1], ['hdr', 'missing', DEFAULT_SLOT, 0],
    ] as const) {
      expect(TreeViewModel.commitMove(session, id, owner, slot, index)).toBe(false);
    }
    expect(session.snapshot().doc).toBe(doc);
    expect(session.snapshot().movingNodeId).toBeNull();
    session.openRevision('home', 1, doc);
    expect(TreeViewModel.commitMove(session, 'sec', 'root', DEFAULT_SLOT, 2)).toBe(false);
  });

  it('moves an intact subtree in one history step and supports redo', () => {
    const session = new EditingSession();
    session.openPage('home', 'draft', { ...makeTree(), pattern: '/' });
    const children = () => session.snapshot().doc!.children;
    const original = children();
    expect(TreeViewModel.commitMove(session, 'sec', 'root', DEFAULT_SLOT, 2)).toBe(true);
    expect(children()).toEqual([original[1], original[0]]);
    expect(session.snapshot().doc!.history).toHaveLength(1);
    expect(session.snapshot().selectedNodeId).toBe('sec');
    session.undo();
    expect(children()).toEqual(original);
    session.redo();
    expect(children()).toEqual([original[1], original[0]]);
  });

  it('allows keyboard moves into declared empty slots and rejects full and unknown slots', () => {
    const session = new EditingSession();
    session.openPage('home', 'draft', { ...makeTree(), pattern: '/' });
    const slots = ['aside', 'footer'].map((slot) => ({ parentId: 'sec', slot, max: 1 }));
    session.setDeclaredSlots(slots);
    session.startMove('hdr');
    expect(TreeViewModel.commitMove(session, 'hdr', 'sec', 'aside', 1)).toBe(false);
    expect(TreeViewModel.commitMove(session, 'hdr', 'sec', DEFAULT_SLOT, 0)).toBe(false);
    expect(TreeViewModel.commitMove(session, 'hdr', 'sec', 'footer', 0)).toBe(true);
    expect(session.snapshot().doc!.children[0].children.at(-1)).toMatchObject({ id: 'hdr', slot: 'footer' });
  });
});
