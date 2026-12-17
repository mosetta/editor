// @vitest-environment jsdom
// PM-0029: Visual A/B testing UI in @mosetta/editor (1-click Create A/B, live branch switch without iframe reload,
// experiment linking/creation, TreeView & Canvas badges, safe winner rollout with permission/conflict checks,
// 0 native <select>, 0 raw colors).
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditingSession, PageTreeOps } from '@mosetta/content';
import type { ICatalogEntry, IPageDoc } from '@mosetta/content';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { SERVER_DATA_MANAGER } from '@mosetta/server-action/client';
import { AB_VIEW_KEY, AbTestingModel } from '../tiles/canvas/abTestingModel';
import { AbTestingOps } from '../tiles/canvas/abTestingOps';
import { CanvasAbControls } from '../tiles/canvas/canvasAbControls';
import { AbExperimentLinkModal } from '../tiles/canvas/canvasAbLinkModal';
import { AbRolloutWinnerModal } from '../tiles/canvas/canvasAbRolloutModal';
import { useCanvasAbTesting } from '../tiles/canvas/useCanvasAbTesting';
import type { ICanvasAbControls } from '../tiles/canvas/useCanvasAbTesting';
import type { ICanvasPublishControls } from '../tiles/canvas/canvasSessionActions';
import { Outline } from '../tiles/canvas/canvasInspectorBox';
import { NodeRow } from '../tiles/treeView/treeViewNodeRow';
import { TreeIconResolver } from '../tiles/treeView/treeViewIcons';
import { catalogVersions } from '../tiles/content/catalogVersions';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const SWITCH_ENTRY: ICatalogEntry = {
  id: '@mosetta/experiments@0.0.2/VariantSwitch/component',
  reference: { namespace: '@mosetta/experiments', name: 'VariantSwitch', type: 'component', version: '0.0.2' },
  variantSlotSwitch: { settingKey: 'experiment', defaultBranchKey: 'defaultBranch' },
  hasEditor: true,
};

const CUSTOM_SWITCH_ENTRY: ICatalogEntry = {
  id: '@acme/geo-kit@1.0.0/GeoSwitch/component',
  reference: { namespace: '@acme/geo-kit', name: 'GeoSwitch', type: 'component', version: '1.0.0' },
  variantSlotSwitch: { settingKey: 'segment', defaultBranchKey: 'fallback' },
  hasEditor: true,
};

const HEADING_ENTRY: ICatalogEntry = {
  id: '@mosetta/ui-kit-react@0.0.15/heading/component',
  reference: { namespace: '@mosetta/ui-kit-react', name: 'heading', type: 'component', version: '0.0.15' },
  hasEditor: true,
};

const BASE_DOC: IPageDoc = {
  id: 'root',
  reference: '@mosetta/editor@0.0.161/page',
  pattern: '/',
  settings: {},
  children: [
    {
      id: 'node-1',
      reference: '@mosetta/ui-kit-react@0.0.15/section',
      settings: { style: { gap: 16 } },
      children: [
        {
          id: 'node-2',
          reference: '@mosetta/ui-kit-react@0.0.15/heading',
          settings: { text: 'Original Headline' },
          children: [],
        },
      ],
    },
    {
      id: 'node-3',
      reference: '@mosetta/ui-kit-react@0.0.15/text',
      settings: { text: 'Footer copy' },
      children: [],
    },
  ],
};

const mounted: Array<{ host: HTMLElement; root: Root }> = [];

function mountEl(el: ReactElement): { host: HTMLElement; rerender: (next: ReactElement) => void } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => root.render(el));
  return { host, rerender: (next) => act(() => root.render(next)) };
}

function createEditorDi(actionHandler?: (actionName: string, input: unknown, fullId: string) => { ok: true; data: unknown } | { ok: false; code: string; message?: string }) {
  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  nodeStatesOf(di).set('canvas-node', {
    node: { id: 'canvas-node', reference: '@mosetta/editor@0.0.161/canvas', settings: {}, children: [] },
    ssrRendered: false,
    children: [],
  });
  const calls: Array<{ fullId: string; actionName: string; input: unknown }> = [];
  di.registerValueOfToken(SERVER_DATA_MANAGER, {
    createManual: ({ fullId, actionName }: { fullId: string; actionName: string }) => {
      const listeners = new Set<() => void>();
      let state: Record<string, unknown> = {
        isLoading: () => false,
        isSuccess: () => false,
        isError: () => false,
        start: (input: unknown) => {
          calls.push({ fullId, actionName, input });
          state = { isLoading: () => true, isSuccess: () => false, isError: () => false };
          queueMicrotask(() => {
            const res = actionHandler ? actionHandler(actionName, input, fullId) : { ok: true as const, data: { ok: true } };
            if (res.ok) {
              state = { isLoading: () => false, isSuccess: () => true, isError: () => false, serverData: res.data };
            } else {
              state = {
                isLoading: () => false,
                isSuccess: () => false,
                isError: () => true,
                serverError: { code: res.code, message: res.message ?? res.code },
              };
            }
            for (const listener of listeners) listener();
          });
        },
      };
      return {
        snapshot: () => state,
        subscribe: (fn: () => void) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      };
    },
    invalidate: vi.fn(),
  } as never);
  return { di, calls };
}

function wrapProviders(di: DiContainer, child: ReactElement): ReactElement {
  return createElement(
    ProvideDi,
    { di },
    createElement(
      ProvideDiScope,
      { scope: GlobalScope.singleton() },
      createElement(ProvideNode, { value: { id: 'canvas-node' } }, child),
    ),
  );
}

afterEach(() => {
  for (const { host, root } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
  vi.restoreAllMocks();
});

describe('AbTestingModel and AbTestingOps', () => {
  it('discovers VariantSwitch from @mosetta/experiments and any third-party variantSlotSwitch palette', () => {
    expect(AbTestingModel.findSwitchEntry([HEADING_ENTRY])).toBeNull();
    expect(AbTestingModel.findSwitchEntry([HEADING_ENTRY, CUSTOM_SWITCH_ENTRY])?.id).toBe(CUSTOM_SWITCH_ENTRY.id);
    expect(AbTestingModel.findSwitchEntry([CUSTOM_SWITCH_ENTRY, SWITCH_ENTRY])?.id).toBe(SWITCH_ENTRY.id);
    expect(AbTestingModel.descriptorOf('@acme/geo-kit@1.0.0/GeoSwitch', [CUSTOM_SWITCH_ENTRY])).toEqual({
      settingKey: 'segment',
      defaultBranchKey: 'fallback',
    });
  });

  it('wraps a selected block in 1 click keeping original IDs in A and fresh deep-copied IDs in B', () => {
    const session = new EditingSession();
    session.openPage('home', 'draft-1', structuredClone(BASE_DOC), 'pages', null);
    session.selectNode('node-1');
    const target = AbTestingModel.canWrapTarget(session.snapshot().doc, 'node-1', [SWITCH_ENTRY, HEADING_ENTRY]);
    expect(target).toEqual({ kind: 'node', nodeId: 'node-1', label: 'section' });

    const switchId = AbTestingOps.wrapInSession(session, SWITCH_ENTRY, target!);
    expect(switchId).not.toBeNull();
    const doc = session.snapshot().doc!;
    const sw = PageTreeOps.findNode(doc, switchId!)!;
    expect(sw.reference).toBe('@mosetta/experiments@0.0.2/VariantSwitch');
    expect(sw.settings).toEqual({ experiment: '', defaultBranch: 'A' });

    const branchA = (sw.children ?? []).filter((c) => c.slot === 'A');
    const branchB = (sw.children ?? []).filter((c) => c.slot === 'B');
    expect(branchA).toHaveLength(1);
    expect(branchB).toHaveLength(1);
    expect(branchA[0].id).toBe('node-1');
    expect(branchA[0].children?.[0].id).toBe('node-2');
    expect(branchB[0].id).not.toBe('node-1');
    expect(branchB[0].children?.[0].id).not.toBe('node-2');
    expect(branchB[0].settings).not.toBe(branchA[0].settings);

    // Switches active preview branch to B immediately so author can edit variant B right away.
    const switches = AbTestingModel.collectSwitches(doc, [SWITCH_ENTRY]);
    expect(switches).toHaveLength(1);
    expect(AbTestingModel.activeBranchOf(switches[0], session.snapshot().views)).toBe('B');

    // Preview pruning keeps only the active branch without mutating the document.
    const prunedB = AbTestingModel.pruneDocumentForPreview(doc, [SWITCH_ENTRY], session.snapshot().views);
    expect(PageTreeOps.findNode(prunedB, switchId!)?.children?.map((c) => c.slot)).toEqual(['B']);
    AbTestingModel.setActiveBranch(session, switches[0], 'A');
    const prunedA = AbTestingModel.pruneDocumentForPreview(doc, [SWITCH_ENTRY], session.snapshot().views);
    expect(PageTreeOps.findNode(prunedA, switchId!)?.children?.map((c) => c.slot)).toEqual(['A']);
    expect(PageTreeOps.findNode(doc, switchId!)?.children).toHaveLength(2);
  });

  it('wraps content root children in 1 click and unwraps winner cleanly with zero dead branches', () => {
    const session = new EditingSession();
    session.openPage('home', 'draft-1', structuredClone(BASE_DOC), 'pages', null);
    const rootTarget = AbTestingModel.canWrapTarget(session.snapshot().doc, 'root', [SWITCH_ENTRY]);
    expect(rootTarget).toEqual({ kind: 'root', label: 'page content' });

    const switchId = AbTestingOps.wrapInSession(session, SWITCH_ENTRY, rootTarget!);
    expect(switchId).not.toBeNull();
    const wrappedDoc = session.snapshot().doc!;
    expect(wrappedDoc.children).toHaveLength(1);
    expect(wrappedDoc.children?.[0].id).toBe(switchId);

    const unwrapped = AbTestingOps.unwrapSwitch(wrappedDoc, switchId!, 'B', [SWITCH_ENTRY]);
    expect(unwrapped.ok).toBe(true);
    if (!unwrapped.ok) return;
    expect(unwrapped.winnerCount).toBe(2);
    expect(unwrapped.removedBranches).toEqual(['A']);
    expect(PageTreeOps.findNode(unwrapped.nextDoc, switchId!)).toBeNull();
    expect(PageTreeOps.findNode(unwrapped.nextDoc, 'node-1')).toBeNull();
    expect(unwrapped.nextDoc.children).toHaveLength(2);
    expect(unwrapped.nextDoc.children?.every((child) => child.slot === undefined)).toBe(true);
  });
});

describe('Canvas and TreeView A/B UI surfaces', () => {
  it('@ui:workbench.canvas.ab-testing wraps, links/creates experiment, switches A/B with @mosetta/ui Select (0 native <select>), and safely rolls out winner with conflict/permission checks', async () => {
    let saveMode: 'ok' | 'conflict' | 'forbidden' = 'ok';
    const { di, calls } = createEditorDi((actionName, input) => {
      if (actionName === 'experimentKeys') return { ok: true, data: ['@mosetta/experiments:existing_split'] };
      if (actionName === 'saveExperiment') return { ok: true, data: { key: (input as { key: string }).key } };
      if (actionName === 'savePageDraft') {
        if (saveMode === 'conflict') return { ok: true, data: { ok: false, code: 'CONFLICT', message: 'Stale draft seq' } };
        if (saveMode === 'forbidden') return { ok: true, data: { ok: false, code: 'FORBIDDEN', message: 'Denied' } };
        return { ok: true, data: { ok: true, warnings: [] } };
      }
      if (actionName === 'createPageDraft') return { ok: true, data: { ok: true, draftId: 'draft-from-rev', target: { storeId: 's1', scopeId: 'common' } } };
      if (actionName === 'loadPageDraft') {
        const doc = session.snapshot().doc!;
        return { ok: true, data: { ok: true, draft: { name: 'home', id: 'draft-from-rev', doc: { ...doc, seq: 1 } }, target: { storeId: 's1', scopeId: 'common' } } };
      }
      return { ok: true, data: { ok: true } };
    });

    const session = new EditingSession();
    session.openPage('home', 'draft-1', structuredClone(BASE_DOC), 'pages', { storeId: 's1', scopeId: 'common' });
    session.selectNode('node-2');

    const publishAsk = vi.fn();
    const pub: ICanvasPublishControls = {
      liveOfPage: 1,
      revisionStatus: null,
      pageLocked: false,
      publishAsk: false,
      setPublishAsk: publishAsk,
      publishError: null,
      setPublishError: vi.fn(),
      publishingBusy: false,
      creatingDraftBusy: false,
      startNewDraft: vi.fn(),
      confirmPublish: vi.fn(),
    };

    let latestAb!: ICanvasAbControls;
    function Harness(): ReactElement {
      const state = session.snapshot();
      const ab = useCanvasAbTesting({
        session,
        state,
        components: [SWITCH_ENTRY, HEADING_ENTRY],
        pub,
        onOpenSettingsForNode: vi.fn(),
      });
      latestAb = ab;
      return createElement(
        'div',
        null,
        createElement(CanvasAbControls, { ab }),
        createElement(Outline, {
          box: { id: 'node-2', reference: HEADING_ENTRY.id, depth: 2, x: 10, y: 10, width: 200, height: 40 },
          kind: 'select',
          within: { width: 800, height: 600 },
          label: { name: 'heading', version: '0.0.15', full: '@mosetta/ui-kit-react/heading@0.0.15' },
          variantBadge: ab.enclosingBranch ? { branch: ab.enclosingBranch.branch, label: ab.enclosingBranch.label } : undefined,
          onCreateAb: ab.canCreateAb ? () => ab.createAbTest('node-2') : undefined,
        }),
        ab.linkSwitch
          ? createElement(AbExperimentLinkModal, {
            host: document,
            pageName: state.pageName,
            sw: ab.linkSwitch,
            experimentsVersion: ab.experimentsVersion,
            onLink: (id) => ab.applyExperimentId(ab.linkSwitch!, id),
            onOpenSettings: () => ab.openSwitchSettings(ab.linkSwitch!),
            onClose: ab.closeLink,
          })
          : null,
        ab.rolloutSwitch
          ? createElement(AbRolloutWinnerModal, {
            host: document,
            sw: ab.rolloutSwitch,
            initialBranch: ab.activeBranch ?? 'A',
            fromRevision: state.revision,
            hasConflict: state.saveFailure === 'CONFLICT',
            busy: ab.rolloutBusy,
            error: ab.rolloutError,
            canPublishAfter: true,
            onCancel: ab.closeRollout,
            onConfirm: (winner, openPublish) => void ab.confirmRollout(winner, openPublish),
          })
          : null,
      );
    }

    const { host, rerender } = mountEl(wrapProviders(di, createElement(Harness)));
    const refresh = () => rerender(wrapProviders(di, createElement(Harness)));
    session.subscribe(refresh);

    // 1. 1-click Create A/B from inspector/toolbar button.
    expect(host.querySelector('[data-test-id="canvas-ab-create-button"]')).not.toBeNull();
    expect(host.querySelector('[data-test-id="inspector-ab-create-button"]')).not.toBeNull();
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="canvas-ab-create-button"]')?.click();
    });
    expect(latestAb.switches).toHaveLength(1);
    expect(latestAb.activeBranch).toBe('B');
    expect(host.querySelector('[data-test-id="inspector-variant-badge"]')?.textContent).toBe('Variant B');
    expect(document.querySelectorAll('select')).toHaveLength(0);

    // 2. Link / create experiment via modal (0 native <select>).
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="canvas-ab-link-button"]')?.click();
    });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector('[data-test-id="ab-link-modal"]')).not.toBeNull();
    expect(document.querySelectorAll('select')).toHaveLength(0);
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-test-id="ab-link-create-button"]')?.click();
    });
    await act(async () => { await Promise.resolve(); });
    expect(calls.some((call) => call.actionName === 'saveExperiment')).toBe(true);
    expect(latestAb.activeSwitch?.experimentId).toMatch(/^@mosetta\/experiments:/);

    // 3. Switch active branch A <-> B via unified @mosetta/ui Select without changing document.
    const docBeforeSwitch = session.snapshot().doc;
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="canvas-ab-branch-select"]')?.click();
    });
    const optionA = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((opt) => opt.textContent?.includes('Variant A'));
    expect(optionA).toBeDefined();
    act(() => { optionA?.click(); });
    expect(latestAb.activeBranch).toBe('A');
    expect(session.snapshot().doc).toBe(docBeforeSwitch);
    expect(host.querySelector('[data-test-id="inspector-variant-badge"]')?.textContent).toBe('Variant A');

    // 4. Roll out winner: refusal on FORBIDDEN keeps doc untouched.
    saveMode = 'forbidden';
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="canvas-ab-rollout-button"]')?.click();
    });
    expect(document.querySelector('[data-test-id="ab-rollout-modal"]')).not.toBeNull();
    expect(document.querySelectorAll('select')).toHaveLength(0);
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-test-id="ab-rollout-confirm"]')?.click();
      await Promise.resolve();
    });
    expect(document.querySelector('[data-test-id="ab-rollout-error"]')?.textContent).toContain('permission');
    expect(AbTestingModel.collectSwitches(session.snapshot().doc, [SWITCH_ENTRY])).toHaveLength(1);

    // 5. Roll out winner: refusal on CONFLICT marks saveFailure and keeps doc untouched.
    saveMode = 'conflict';
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-test-id="ab-rollout-confirm"]')?.click();
      await Promise.resolve();
    });
    expect(session.snapshot().saveFailure).toBe('CONFLICT');
    expect(document.querySelector('[data-test-id="ab-rollout-conflict"]')).not.toBeNull();

    // 6. Roll out winner from published revision: creates draft, unwraps cleanly, saves, and opens Publish modal.
    saveMode = 'ok';
    const publishedDoc = session.snapshot().doc!;
    act(() => {
      session.openRevision('home', 2, publishedDoc, 'pages', { storeId: 's1', scopeId: 'common' });
    });
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="canvas-ab-rollout-button"]')?.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-test-id="ab-rollout-publish"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(calls.some((call) => call.actionName === 'createPageDraft')).toBe(true);
    expect(calls.some((call) => call.actionName === 'savePageDraft')).toBe(true);
    expect(AbTestingModel.collectSwitches(session.snapshot().doc, [SWITCH_ENTRY])).toHaveLength(0);
    expect(publishAsk).toHaveBeenCalledWith(true);
  });

  it('@ui:workbench.tree.ab-badges shows VariantSwitch and branch badges in TreeView, switches branch, and wraps in 1 click', () => {
    const session = new EditingSession();
    session.openPage('home', 'draft-1', structuredClone(BASE_DOC), 'pages', null);
    const components = [SWITCH_ENTRY, HEADING_ENTRY];
    const icons = new TreeIconResolver(components, catalogVersions(components, []));
    const { di } = createEditorDi();

    function TreeHarness(): ReactElement {
      const state = session.snapshot();
      const doc = state.doc!;
      const switchesById = new Map(AbTestingModel.collectSwitches(doc, components).map((sw) => [sw.nodeId, sw]));
      return createElement(NodeRow, {
        node: doc,
        depth: 0,
        doc,
        icons,
        dragId: null,
        state,
        session,
        notices: null,
        movingFamily: new Set(),
        readOnly: false,
        prefabTreeOf: () => null,
        folded: new Set(),
        onFold: () => undefined,
        off: [],
        upgrades: new Map(),
        components,
        switchesById,
        switchEntry: SWITCH_ENTRY,
      });
    }

    const { host, rerender } = mountEl(wrapProviders(di, createElement(TreeHarness)));
    session.subscribe(() => rerender(wrapProviders(di, createElement(TreeHarness))));

    // Click 1-click Create A/B on node-2 row in TreeView.
    const node2Row = host.querySelector<HTMLElement>('[data-node-id="node-2"]');
    const createBtn = node2Row?.querySelector<HTMLButtonElement>('[data-test-id="tree-ab-create-button"]');
    expect(createBtn).not.toBeNull();
    act(() => { createBtn?.click(); });

    const switchBadge = host.querySelector<HTMLElement>('[data-test-id="tree-variant-switch-badge"]');
    expect(switchBadge?.textContent).toBe('A/B · B');

    const branchBadges = [...host.querySelectorAll<HTMLButtonElement>('[data-test-id="tree-variant-branch-badge"]')];
    expect(branchBadges.map((b) => [b.dataset.variantBranch, b.dataset.variantActive])).toEqual([
      ['A', undefined],
      ['B', 'true'],
    ]);

    // Click Variant A badge in TreeView to switch preview branch to A.
    act(() => { branchBadges[0].click(); });
    expect(host.querySelector('[data-test-id="tree-variant-switch-badge"]')?.textContent).toBe('A/B · A');
    expect((session.snapshot().views[AB_VIEW_KEY] as Record<string, string>)[Object.keys(session.snapshot().views[AB_VIEW_KEY] as Record<string, string>)[0]]).toBe('A');
  });

  it('keeps 0 raw colors in A/B CSS (strictly NovaContour --nc-* tokens) and keeps modal z-index below Select menu', () => {
    const abCss = readFileSync(resolve(process.cwd(), 'tiles/canvas/canvasAb.css'), 'utf8');
    const treeCss = readFileSync(resolve(process.cwd(), 'tiles/treeView/treeView.css'), 'utf8');
    const abTreeSection = treeCss.slice(treeCss.indexOf('/* A/B VariantSwitch badges'));
    const rawColorRe = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;
    expect(abCss).not.toMatch(rawColorRe);
    expect(abTreeSection).not.toMatch(rawColorRe);
    const zMatch = /\.canvas-ab-modal__overlay\s*\{[^}]*z-index:\s*(\d+)/.exec(abCss);
    expect(zMatch).not.toBeNull();
    expect(Number(zMatch?.[1])).toBeLessThan(10050);
  });
});
