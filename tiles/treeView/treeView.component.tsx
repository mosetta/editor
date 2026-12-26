/**
 * @ui-surface workbench.tree — Page tree with slots, icons, guides and canvas selection
 * @ui-case workbench.tree.slots-and-reorder — Fit levels to the panel, follow canvas selection, pin branches, drag a block or subtree into a valid slot, cancel with Escape, reorder by keyboard and undo
 * @ui-case workbench.tree.ab-badges — Show VariantSwitch and A/B branch badges in the tree, switch active branch, and create A/B tests from tree rows
 */
import { defineComponentSide, useDi, useDiOptional, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '@mosetta/ui/platform-theme.css';
import '../content/workbenchScale.css';
import './treeView.css';
import { ReactElement, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { DOCK_TAB_TOKEN } from '@mosetta/ui';
import { useEditingSession } from '../content/useEditingSession';
import { TooltipHost } from '../content/tooltips';
import { useCtrlHeld } from '../content/useCtrlHeld';
import { noticesOf } from '../content/editingNotices';
import { useProjectPrefabs } from '../content/projectPrefabs';
import { useDisabledDistributions } from '../content/disconnected';
import { useUpgrades } from '../content/blockUpgrades';
import { TreeViewModel } from './treeViewModel';
import { NodeRow } from './treeViewNodeRow';
import { useTreeFoldAndFollow } from './useTreeFoldAndFollow';
import { TreeIconResolver, TreeIcon, TreeGuides } from './treeViewIcons';
import { TreeDragPreview, useTreeMove } from './treeViewMove';
import { AbTestingModel } from '../canvas/abTestingModel';

const PREVIEW_TREE_ROWS = [
  { id: 'root', label: 'page', depth: 0, selected: false },
  { id: 'hero', label: 'section\u00A0· Hero', depth: 1, selected: true },
  { id: 'heading', label: 'heading', depth: 2, selected: false },
  { id: 'text', label: 'text', depth: 2, selected: false },
] as const;

function TreeViewPreview(): ReactElement {
  return (
    <div className="tree-view"
         data-test-id="tree"
         data-tree-preview>
      <div className="tree-view__header">
        <span>home&nbsp;· r3</span>
      </div>
      {PREVIEW_TREE_ROWS.map((row) => (
        <div key={row.id}
             className={`tree-view__node${row.selected ? ' tree-view__node--selected' : ''}`}
             style={{ paddingLeft: `${8 + row.depth * 14}px` }}>
          <TreeGuides depth={row.depth} active={row.selected} />
          <TreeIcon />
          <span className="tree-view__label">{row.label}</span>
        </div>
      ))}
    </div>
  );
}

function TreeViewLive(): ReactElement {
  const { session, state } = useEditingSession();
  const notices = noticesOf(useDi(DI_CONTAINER_TOKEN));
  const ctrlHeld = useCtrlHeld();
  const off = useDisabledDistributions();
  const { outdated, components, versions } = useUpgrades(state.doc, true);
  const icons = useMemo(() => new TreeIconResolver(components, versions), [components, versions]);
  const upgrades = useMemo(() => new Map(outdated.map((node) => [node.nodeId, node.upgrade])), [outdated]);
  const switchesById = useMemo(
    () => new Map(AbTestingModel.collectSwitches(state.doc, components).map((sw) => [sw.nodeId, sw])),
    [state.doc, components],
  );
  const switchEntry = useMemo(() => AbTestingModel.findSwitchEntry(components), [components]);
  const dockTab = useDiOptional(DOCK_TAB_TOKEN);
  const project = useProjectPrefabs(true);

  useEffect(() => {
    const named = state.kind === 'prefabs' ? `prefab ${state.pageName}` : state.pageName;
    dockTab?.rename(state.pageName ? `Tree\u00A0· ${named}` : 'Tree');
  }, [dockTab, state.kind, state.pageName]);

  const rootRef = useRef<HTMLDivElement>(null);
  // Embedded hosts own their shell stylesheet and can update the tree independently.
  // Collapse a layout-consuming handle while preserving its border and drag hit area.
  useLayoutEffect(() => {
    const panel = rootRef.current?.closest('[data-tree-panel]');
    const handle = panel?.nextElementSibling;
    if (!(handle instanceof HTMLElement) || !handle.matches('.mosetta-embedded-editor__splitter')) return;
    const style = getComputedStyle(handle);
    if (style.marginInlineEnd !== '0px') return;
    const previous = handle.style.cssText;
    handle.style.marginInlineEnd = `-${style.width}`;
    handle.style.position = 'relative';
    handle.style.zIndex = '3';
    return () => { handle.style.cssText = previous; };
  }, [Boolean(state.doc)]);
  const clickedHere = useRef<string | null>(null);
  const { foldedHere, toggleFold } = useTreeFoldAndFollow(state, rootRef, clickedHere, project.treeOf);
  const { drag, onPointerDown, onKeyDown } = useTreeMove(rootRef, session, state, notices);

  if (!state.doc) {
    return (
      <div className="tree-view tree-view__empty"
           data-tree-empty>Open a page draft (Pages panel)</div>
    );
  }

  const doc = state.doc;
  const readOnly = state.revision !== null;
  const movingId = drag?.id ?? state.movingNodeId;
  const movingFamily = TreeViewModel.movingFamilyOf(doc, movingId);
  const headerDetail = readOnly ? `r${state.revision}` : (doc as { title?: string }).title ?? state.draftId?.slice(0, 8);

  return (
    <TooltipHost>
      <div ref={rootRef}
           onPointerDown={onPointerDown}
           onKeyDown={onKeyDown}
           data-tree-dragging={drag?.id}
           onClickCapture={(e) => {
             clickedHere.current = null;
             if (movingId || e.ctrlKey || e.metaKey || (e.target as Element).closest('button')) return;
             const row = (e.target as Element).closest?.('[data-node-id], [data-part-id]');
             clickedHere.current = row?.getAttribute('data-node-id') ?? row?.getAttribute('data-part-id') ?? null;
           }}
           className={`tree-view${ctrlHeld ? ' tree-view--ctrl' : ''}${movingId ? ' tree-view--move' : ''}`}
           data-test-id="tree"
           data-tree
           data-tree-moving={movingId ?? undefined}
           data-tree-readonly={readOnly || undefined}>
        <div className="tree-view__header">
          <span data-edited-page={state.pageName}
                data-edited-kind={state.kind}>
            {state.kind === 'prefabs' ? 'prefab ' : ''}{state.pageName}&nbsp;· {headerDetail}
          </span>
          {state.dirty && (
            <span className="tree-view__dirty"
                  data-dirty
                  data-tooltip="Unsaved changes — the draft saves itself after a pause">●</span>
          )}
        </div>
        {state.saveFailure && (
          <div className="tree-view__error"
               data-save-error={state.saveFailure}>{state.saveFailure}</div>
        )}
        <NodeRow node={doc}
                 depth={0}
                 doc={doc}
                 icons={icons}
                 dragId={drag?.id ?? null}
                 state={drag ? { ...state, movingNodeId: drag.id } : state}
                 session={session}
                 notices={notices}
                 movingFamily={movingFamily}
                 readOnly={readOnly}
                 prefabTreeOf={project.treeOf}
                 projectNamespace={project.namespace}
                 prefabsReady={project.ready}
                 folded={foldedHere}
                 onFold={toggleFold}
                 off={off}
                 upgrades={upgrades}
                 components={components}
                 switchesById={switchesById}
                 switchEntry={switchEntry} />
        {drag && <TreeDragPreview drag={drag} icons={icons} />}
      </div>
    </TooltipHost>
  );
}

function TreeView(): ReactElement {
  if (useIsPreviewMode()) return <TreeViewPreview />;
  return <TreeViewLive />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: TreeView,
  defaultSettings() {
    return {};
  },
}));
