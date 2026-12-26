// Recursive tree node row for TreeView; top-level so React preserves row identity and scroll.
import { Fragment, ReactElement, ReactNode, useMemo } from 'react';
import { EditingSession, IBlueprintNodeDoc, ICatalogEntry, IEditingState, IPageDoc, unitOf } from '@mosetta/content';
import { EditingNotices } from '../content/editingNotices';
import { disconnectedOf } from '../content/disconnected';
import type { IUpgrade } from '../content/catalogVersions';
import type { IPrefabTree } from '../content/contentCommon';
import { AbTestingModel } from '../canvas/abTestingModel';
import type { IVariantSwitchInfo } from '../canvas/abTestingModel';
import { AbTestingOps } from '../canvas/abTestingOps';
import { TreeIcon, TreeGuides, type TreeIconResolver } from './treeViewIcons';
import { TreeViewModel } from './treeViewModel';
import { NodeRowBadges, PrefabRows, TreeMoveZone, TreeSlotRow } from './treeViewParts';
import { EntityBadge } from '../workbench/entityBadge';

export interface INodeRowProps {
  readonly node: IBlueprintNodeDoc;
  readonly depth: number;
  readonly doc: IBlueprintNodeDoc;
  readonly state: IEditingState;
  readonly session: EditingSession;
  readonly notices: EditingNotices | null;
  readonly icons: TreeIconResolver;
  readonly dragId: string | null;
  readonly movingFamily: ReadonlySet<string>;
  readonly readOnly: boolean;
  readonly prefabTreeOf: (reference: string) => IPrefabTree | null;
  readonly projectNamespace?: string | null;
  readonly prefabsReady?: boolean;
  readonly folded: ReadonlySet<string>;
  readonly onFold: (nodeId: string) => void;
  readonly off: readonly string[];
  readonly upgrades: ReadonlyMap<string, IUpgrade>;
  readonly components?: readonly ICatalogEntry[];
  readonly switchesById?: ReadonlyMap<string, IVariantSwitchInfo>;
  readonly switchEntry?: ICatalogEntry | null;
}

interface IBranchProps extends INodeRowProps {
  readonly activeBranch: ReadonlySet<string>;
}

const FOLD_ICON = (
  <svg viewBox="0 0 16 16"
       aria-hidden="true">
    <path d="M6 3.5L10.5 8 6 12.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round" />
  </svg>
);

function FoldToggle({ foldable, isFolded, onToggle }: {
  readonly foldable: boolean;
  readonly isFolded: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  if (!foldable) {
    return (
      <span className="tree-view__fold tree-view__fold--none"
            aria-hidden="true" />
    );
  }
  return (
    <button type="button"
            className="tree-view__fold"
            data-test-id="tree-fold-button"
            data-folded={isFolded || undefined}
            aria-label={isFolded ? 'Unfold this block' : 'Fold this block'}
            data-tooltip={isFolded ? 'Show what is inside this block' : 'Hide what is inside this block'}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}>
      {FOLD_ICON}
    </button>
  );
}

function rowClassName(flags: {
  readonly selected: boolean;
  readonly multi: boolean;
  readonly hovered: boolean;
  readonly moving: boolean;
  readonly disconnected: boolean;
  readonly missingPrefab: boolean;
}): string {
  const classes = ['tree-view__node'];
  if (flags.selected) classes.push('tree-view__node--selected');
  if (flags.multi) classes.push('tree-view__node--multi');
  if (flags.hovered) classes.push('tree-view__node--hovered');
  if (flags.moving) classes.push('tree-view__node--moving');
  if (flags.disconnected) classes.push('tree-view__node--off');
  if (flags.missingPrefab) classes.push('tree-view__node--missing');
  return classes.join(' ');
}

function NodeRowHeader({ props, foldable, isFolded, disconnected, missingPrefab }: {
  readonly props: IBranchProps;
  readonly foldable: boolean;
  readonly isFolded: boolean;
  readonly disconnected: string | null;
  readonly missingPrefab: string | null;
}): ReactElement {
  const { node, depth, doc, state, session, notices, movingFamily, readOnly, onFold, upgrades, components, switchesById, switchEntry } = props;
  const movingId = state.movingNodeId;
  const inMulti = state.multiSelectedIds.includes(node.id);
  const isSelected = state.selectedNodeId === node.id;
  const isHovered = state.hoveredNodeId === node.id && !isSelected;
  const isMoving = movingFamily.has(node.id);
  const isRoot = node.id === doc.id;
  const variantSwitch = switchesById?.get(node.id);
  const activeVariantBranch = variantSwitch ? AbTestingModel.activeBranchOf(variantSwitch, state.views) : null;
  const wrapTarget = !movingId && !readOnly && switchEntry && components
    ? AbTestingModel.canWrapTarget(doc as IPageDoc, node.id, components)
    : null;
  const onCreateAb = wrapTarget && switchEntry
    ? () => {
      if (AbTestingOps.wrapInSession(session, switchEntry, wrapTarget)) {
        notices?.show('publish', 'Created A/B test — editing Variant B');
      }
    }
    : undefined;
  const label = TreeViewModel.shortName(node.reference);
  const rowClass = rowClassName({
    selected: isSelected,
    multi: inMulti,
    hovered: isHovered,
    moving: isMoving,
    disconnected: disconnected !== null,
    missingPrefab: missingPrefab !== null,
  });
  const rootTooltip = isRoot && state.kind === 'prefabs'
    ? 'The prefab’s frame: it previews the blocks here; on a page, only the blocks are placed'
    : undefined;

  return (
    <div className={rowClass}
         data-test-id="tree-node-row"
         data-node-id={node.id}
         data-reference={node.reference}
         data-depth={depth}
         data-disconnected={disconnected ?? undefined}
         data-missing-prefab={missingPrefab ?? undefined}
         data-selected={isSelected || undefined}
         data-multi-selected={inMulti || undefined}
         data-hovered={isHovered || undefined}
         data-moving={isMoving || undefined}
         style={{ paddingLeft: `${8 + depth * 14}px` }}
         onClick={(e) => {
           e.stopPropagation();
           if (movingId) {
             session.cancelMove();
             return;
           }
           if (e.ctrlKey || e.metaKey) session.toggleMultiSelect(node.id);
           else session.selectNode(node.id);
         }}>
      <TreeGuides depth={depth} active={isHovered || props.activeBranch.has(node.id)} />
      <FoldToggle foldable={foldable}
                  isFolded={isFolded}
                  onToggle={() => onFold(node.id)} />
      <TreeIcon icons={props.icons} reference={node.reference} />
      <span className="tree-view__label"
            data-tooltip={rootTooltip}>
        {isRoot ? `${label} (root)` : label}
      </span>
      {state.kind === 'pages' ? <EntityBadge target={{ kind: 'block', id: node.id, page: state.pageName, pattern: state.doc?.pattern }}
                                             testId="tree-entity-badge" /> : null}
      <NodeRowBadges nodeId={node.id}
                     upgrade={upgrades.get(node.id)}
                     disconnected={disconnected}
                     missingPrefab={missingPrefab}
                     variantSwitch={variantSwitch && activeVariantBranch ? { info: variantSwitch, activeBranch: activeVariantBranch } : undefined}
                     onCreateAb={onCreateAb}
                     showActions={!isRoot && !movingId && !readOnly}
                     session={session} />
    </div>
  );
}

export function NodeRow(props: INodeRowProps): ReactElement {
  const { doc, state } = props;
  const target = state.selectedSlot?.parentId ?? state.selectedNodeId;
  const activeBranch = useMemo(
    () => new Set(target ? [...TreeViewModel.unfoldTargetsOf(doc, target), target] : []),
    [doc, target],
  );
  return <NodeBranch {...props} activeBranch={activeBranch} />;
}

function NodeBranch(props: IBranchProps): ReactElement {
  if (props.dragId === props.node.id) return <div data-tree-origin aria-hidden="true" />;
  const { node, depth, doc, state, session, notices, movingFamily, prefabTreeOf, folded, off, switchesById } = props;
  const sections = TreeViewModel.slotSectionsOf(node, state);
  const prefab = prefabTreeOf(node.reference);
  const isRoot = node.id === doc.id;
  const foldable = !isRoot && (sections.size > 0 || prefab !== null);
  const isFolded = foldable && folded.has(node.id);
  const disconnected = isRoot ? null : disconnectedOf(node.reference, off);
  const unit = isRoot ? null : unitOf(node.reference);
  const missingPrefab = unit !== null && prefab === null && props.prefabsReady === true && unit.namespace === props.projectNamespace
    ? unit.name
    : null;
  const nodeSwitch = switchesById?.get(node.id);

  const renderBody = (base: number): ReactNode => [...sections].map(([slot, slotChildren]) => {
    const moving = state.movingNodeId;
    const allowed = moving && TreeViewModel.acceptsMove(state, node.id, slot, slotChildren, moving);
    return (
      <Fragment key={slot}>
        <TreeSlotRow ownerId={node.id}
                     slotName={slot}
                     kids={slotChildren}
                     active={slotChildren.some((kid) => props.activeBranch.has(kid.id))}
                     base={base}
                     state={state}
                     session={session}
                     variantSwitch={nodeSwitch} />
        {slotChildren.map((child, index) => (
          <Fragment key={child.id}>
            <TreeMoveZone ownerId={node.id}
                          slotName={slot}
                          index={index}
                          zoneDepth={base + 2}
                          kids={slotChildren}
                          movingId={allowed ? moving : null}
                          movingFamily={movingFamily}
                          session={session}
                          notices={notices} />
            <NodeBranch {...props}
                        node={child}
                        depth={base + 2} />
          </Fragment>
        ))}
        <TreeMoveZone ownerId={node.id}
                      slotName={slot}
                      index={slotChildren.length}
                      zoneDepth={base + 2}
                      kids={slotChildren}
                      movingId={allowed ? moving : null}
                      movingFamily={movingFamily}
                      session={session}
                      notices={notices} />
      </Fragment>
    );
  });

  return (
    <>
      <NodeRowHeader props={props}
                     foldable={foldable}
                     isFolded={isFolded}
                     disconnected={disconnected}
                     missingPrefab={missingPrefab} />
      {isFolded ? null : prefab ? (
        <>
          <PrefabRows nodes={prefab.doc.children}
                      icons={props.icons}
                      depth={depth + 1}
                      owner={node.id}
                      state={state}
                      session={session}
                      body={renderBody} />
          {TreeViewModel.hasOutlet(prefab.doc.children) ? null : renderBody(depth)}
        </>
      ) : renderBody(depth)}
    </>
  );
}
