// Prefab rows, slot headers, insertion points, and row badges for TreeView.
import { CSSProperties, Fragment, ReactElement, ReactNode } from 'react';
import { EditingSession, IBlueprintNodeDoc, IEditingState, isOutletReference } from '@mosetta/content';
import { UNIT_ID_SEPARATOR } from '@mosetta/content/units';
import { blocksLabel, EditingNotices } from '../content/editingNotices';
import type { IUpgrade } from '../content/catalogVersions';
import { TreeIcon, TreeGuides, type TreeIconResolver } from './treeViewIcons';
import { TreeViewModel } from './treeViewModel';
import { AbTestingModel } from '../canvas/abTestingModel';
import type { IVariantSwitchInfo } from '../canvas/abTestingModel';
import { AB_SPLIT_ICON } from '../canvas/canvasAbControls';

const MOVE_ICON = (
  <svg viewBox="0 0 16 16"
       aria-hidden="true">
    <path d="M8 2.5v11M2.5 8h11M6 4.5L8 2.5l2 2M6 11.5L8 13.5l2-2M4.5 6L2.5 8l2 2M11.5 6L13.5 8l-2 2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4" />
  </svg>
);

export function PrefabRows({ nodes, depth, owner, state, session, body, icons }: {
  readonly icons: TreeIconResolver;
  readonly nodes: readonly IBlueprintNodeDoc[];
  readonly depth: number;
  readonly owner: string;
  readonly state: IEditingState;
  readonly session: EditingSession;
  readonly body: (depth: number) => ReactNode;
}): ReactElement {
  return (
    <>
      {nodes.map((n) => {
        const outlet = isOutletReference(n.reference);
        const partId = `${owner}${UNIT_ID_SEPARATOR}${n.id}`;
        const selected = !outlet && state.selectedNodeId === partId;
        const hovered = !outlet && !selected && state.hoveredNodeId === partId;
        const rowClass = `tree-view__node tree-view__node--prefab${selected ? ' tree-view__node--selected' : ''}${hovered ? ' tree-view__node--hovered' : ''}`;
        return (
          <Fragment key={n.id}>
            <div className={rowClass}
                 data-test-id="tree-prefab-row"
                 data-prefab-block={n.id}
                 data-reference={n.reference}
                 data-depth={depth}
                 data-part-id={outlet ? undefined : partId}
                 data-selected={selected || undefined}
                 data-tooltip={outlet
                   ? 'Where the page\'s own blocks go inside the prefab'
                   : 'A block of the prefab — seen here, changed in the prefab itself'}
                 style={{ paddingLeft: `${8 + depth * 14}px` }}
                 onClick={(e) => {
                   e.stopPropagation();
                   session.selectNode(outlet ? owner : partId);
                 }}>
              <TreeGuides depth={depth} active={selected || hovered} />
              <TreeIcon icons={icons} reference={n.reference} />
              <span className="tree-view__label">{TreeViewModel.shortName(n.reference)}</span>
            </div>
            {outlet
              ? body(depth)
              : <PrefabRows nodes={n.children ?? []}
                            icons={icons}
                            depth={depth + 1}
                            owner={owner}
                            state={state}
                            session={session}
                            body={body} />}
          </Fragment>
        );
      })}
    </>
  );
}

export function TreeSlotRow({ ownerId, slotName, kids, base, state, session, active, variantSwitch }: {
  readonly active: boolean;
  readonly ownerId: string;
  readonly slotName: string;
  readonly kids: readonly IBlueprintNodeDoc[];
  readonly base: number;
  readonly state: IEditingState;
  readonly session: EditingSession;
  readonly variantSwitch?: IVariantSwitchInfo;
}): ReactElement {
  const allPicked = kids.length > 0 && kids.every((kid) => state.multiSelectedIds.includes(kid.id));
  const isSelected = state.selectedSlot?.parentId === ownerId && state.selectedSlot.slot === slotName;
  const activeBranch = variantSwitch ? AbTestingModel.activeBranchOf(variantSwitch, state.views) : null;
  const isVariantBranch = Boolean(variantSwitch && variantSwitch.branches.includes(slotName));
  const isBranchActive = isVariantBranch && activeBranch === slotName;
  const rowClass = `tree-view__slot${allPicked ? ' tree-view__slot--multi' : ''}${isSelected ? ' tree-view__slot--selected' : ''}${isVariantBranch && !isBranchActive ? ' tree-view__slot--inactive-branch' : ''}`;
  return (
    <div className={rowClass}
         data-test-id="tree-slot-row"
         data-tooltip={isVariantBranch
           ? `Variant ${slotName} (${isBranchActive ? 'shown on canvas' : 'click badge to preview on canvas'})`
           : 'Select this slot — a paste lands inside it\u00A0· Ctrl+click picks every block in it'}
         data-slot={slotName}
         data-depth={base + 1}
         data-slot-of={ownerId}
         data-selected={isSelected || undefined}
         data-multi-selected={allPicked || undefined}
         data-variant-branch={isVariantBranch ? slotName : undefined}
         data-variant-active={isBranchActive || undefined}
         style={{ paddingLeft: `${8 + (base + 1) * 14}px` }}
         onClick={(e) => {
           e.stopPropagation();
           if (state.movingNodeId) {
             session.cancelMove();
             return;
           }
           if (e.ctrlKey || e.metaKey) session.toggleMultiSelectSlot(ownerId, slotName);
           else {
             if (variantSwitch && isVariantBranch) AbTestingModel.setActiveBranch(session, variantSwitch, slotName);
             session.selectSlot(ownerId, slotName);
           }
         }}>
      <TreeGuides depth={base + 1} active={isSelected || active} />
      <TreeIcon slot />
      <span>#{slotName}</span>
      {variantSwitch && isVariantBranch ? (
        <button type="button"
                className={`tree-view__ab-branch${isBranchActive ? ' tree-view__ab-branch--active' : ''}`}
                data-test-id="tree-variant-branch-badge"
                data-variant-branch={slotName}
                data-variant-active={isBranchActive || undefined}
                aria-label={`Preview Variant ${slotName}`}
                data-tooltip={isBranchActive ? `Variant ${slotName} is currently previewed on Canvas` : `Switch Canvas preview to Variant ${slotName}`}
                onClick={(e) => {
                  e.stopPropagation();
                  AbTestingModel.setActiveBranch(session, variantSwitch, slotName);
                }}>
          {isBranchActive ? `${slotName} · active` : slotName}
        </button>
      ) : null}
    </div>
  );
}

export function TreeMoveZone({ ownerId, slotName, index, zoneDepth, kids, movingId, movingFamily, session, notices }: {
  readonly ownerId: string;
  readonly slotName: string;
  readonly index: number;
  readonly zoneDepth: number;
  readonly kids: readonly IBlueprintNodeDoc[];
  readonly movingId: string | null;
  readonly movingFamily: ReadonlySet<string>;
  readonly session: EditingSession;
  readonly notices: EditingNotices | null;
}): ReactElement | null {
  if (!movingId || movingFamily.has(ownerId)) return null;
  if (TreeViewModel.isNoOpMovePosition(kids, movingId, index)) return null;
  return (
    <div className="tree-view__move-zone"
         data-test-id="tree-move-zone"
         data-move-parent={ownerId}
         data-move-slot={slotName}
         data-move-index={index}
         style={{ '--skewer-left': `${8 + zoneDepth * 14}px` } as CSSProperties}
         data-depth={zoneDepth}>
      <button type="button"
              className="tree-view__move-tip"
              data-test-id="tree-move-tip"
              aria-label={`Move here, ${slotName} of ${ownerId}, position ${index + 1}`}
              onClick={(event) => {
                event.stopPropagation();
                if (event.detail === 0 && TreeViewModel.commitMove(session, movingId, ownerId, slotName, index)) {
                  notices?.show('move', blocksLabel('Moved', 1));
                }
              }}>
        Move here
      </button>
    </div>
  );
}

export function NodeRowBadges({ nodeId, upgrade, disconnected, missingPrefab, variantSwitch, onCreateAb, showActions, session }: {
  readonly nodeId: string;
  readonly upgrade: IUpgrade | undefined;
  readonly disconnected: string | null;
  readonly missingPrefab?: string | null;
  readonly variantSwitch?: { readonly info: IVariantSwitchInfo; readonly activeBranch: string };
  readonly onCreateAb?: () => void;
  readonly showActions: boolean;
  readonly session: EditingSession;
}): ReactElement {
  return (
    <>
      {variantSwitch ? (
        <span className="tree-view__ab-badge"
              data-test-id="tree-variant-switch-badge"
              data-variant-branch={variantSwitch.activeBranch}
              data-tooltip={`A/B test (${variantSwitch.info.label}) — previewing Variant ${variantSwitch.activeBranch}`}>
          {`A/B · ${variantSwitch.activeBranch}`}
        </span>
      ) : null}
      {upgrade ? (
        <span className="tree-view__up"
              data-test-id="tree-outdated"
              data-version={upgrade.toVersion}
              data-tooltip={`${upgrade.fromVersion} here — ${upgrade.toVersion} is out: update it in its settings, or all at once from Updates`}>
          ↑ {upgrade.toVersion}
        </span>
      ) : null}
      {disconnected ? (
        <span className="tree-view__off"
              data-test-id="tree-disconnected"
              data-tooltip="Its tile palette is disconnected from this project: the site does not show this block">
          off
        </span>
      ) : null}
      {missingPrefab ? (
        <span className="tree-view__missing"
              data-test-id="tree-missing-prefab"
              data-tooltip={`The prefab "${missingPrefab}" was deleted or is not published — remove this block to clear the broken link`}>
          deleted
        </span>
      ) : null}
      {(showActions || onCreateAb) && (
        <span className="tree-view__row-actions">
          {onCreateAb ? (
            <button type="button"
                    className="tree-view__ab-create"
                    data-test-id="tree-ab-create-button"
                    data-action="create-ab"
                    aria-label="Create A/B test"
                    data-tooltip="Create A/B test — wrap in VariantSwitch with branches A and B"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCreateAb();
                    }}>
              {AB_SPLIT_ICON}
            </button>
          ) : null}
          {showActions ? (
            <>
              <button type="button"
                      className="tree-view__move"
                      data-test-id="tree-move-button"
                      data-action="move"
                      aria-label="Move block"
                      data-tooltip="Drag to move. With the keyboard, press Enter, choose a position with the arrows and press Enter again. Escape cancels."
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.detail === 0) session.startMove(nodeId);
                      }}>
                {MOVE_ICON}
              </button>
              <button type="button"
                      className="tree-view__remove"
                      data-test-id="tree-remove-button"
                      data-action="remove"
                      data-tooltip="Remove this block with everything inside it (undo brings it back)"
                      onClick={(e) => {
                        e.stopPropagation();
                        session.removeNode(nodeId);
                      }}>
                ✕
              </button>
            </>
          ) : null}
        </span>
      )}
    </>
  );
}
