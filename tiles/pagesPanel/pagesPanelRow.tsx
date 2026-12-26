// Single route row for PagesPanel (full screen uses Versions modal; compact picker keeps inline expansion).
import { CSSProperties, ReactElement, useCallback, useState } from 'react';
import type { IPageDraftListItem } from '../content/contentCommon';
import { PagesPanelModel } from './pagesPanelModel';
import type { IEntityWords, IPanelBusy, IRouteVm } from './pagesPanelModel';
import type { IDocOpener } from './pagesPanelOpener';
import { ChevronIcon, MoveIcon } from './pagesPanelIcons';
import { ManagedPageControls } from './pagesPanelManaged';
import { Lit } from './pagesPanelPrimitives';
import { RouteExpander } from './pagesPanelRevisions';
import { useRouteRowActions } from './pagesPanelRowActions';
import { FoldedRouteTags, RouteRowModals, RouteTreeActions } from './pagesPanelRowParts';
import { PagesVersionsModal } from './pagesVersionsModal';
import { EntityBadge } from '../workbench/entityBadge';

export interface IRouteItemProps {
  readonly words: IEntityWords;
  readonly busyPanel: IPanelBusy;
  readonly route: IRouteVm;
  readonly text: string;
  readonly lit: readonly number[];
  readonly tree: boolean;
  readonly showChevronColumn?: boolean;
  readonly hasChildren?: boolean;
  readonly branchFolded?: boolean;
  readonly onToggleBranch?: () => void;
  readonly depth: number;
  readonly expanded: boolean;
  readonly highlighted: boolean;
  readonly onToggle: () => void;
  readonly onExpand: () => void;
  readonly opener: IDocOpener;
  readonly registerEl: (name: string, el: HTMLLIElement | null) => void;
}

function rowTooltipOf(options: {
  readonly pattern: string;
  readonly live: number | null;
  readonly tagDrafts: readonly IPageDraftListItem[];
}): string {
  const { pattern, live, tagDrafts } = options;
  if (tagDrafts.length > 0) return `Open ${pattern} in a canvas — its newest draft ${PagesPanelModel.draftLabel(tagDrafts[0])}, for editing`;
  if (live !== null) return `Open ${pattern} in a canvas — its live revision r${live}, read-only`;
  return `Show the versions of ${pattern}`;
}

function CompactVersionsToggle({ expanded, noun, pushRight, onToggle }: {
  readonly expanded: boolean;
  readonly noun: string;
  readonly pushRight?: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  const tooltip = expanded
    ? undefined
    : `Show every version of this ${noun} — its revisions and drafts`;
  return (
    <button type="button"
            className={`pages-panel__chevron pages-panel__chevron--end${pushRight ? ' pages-panel__chevron--push' : ''}`}
            data-action="toggle"
            data-folded={expanded ? undefined : true}
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide versions' : 'Show versions'}
            data-tooltip={tooltip ?? ''}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}>
      {ChevronIcon}
    </button>
  );
}

function BranchChevronSlot({ hasChildren, folded, onToggleBranch }: {
  readonly hasChildren: boolean;
  readonly folded: boolean;
  readonly onToggleBranch?: () => void;
}): ReactElement {
  if (!hasChildren) {
    return <span className="pages-panel__chevron-spacer"
                 data-test-id="pages-chevron-spacer"
                 aria-hidden="true" />;
  }
  return (
    <button type="button"
            className="pages-panel__chevron"
            data-test-id="pages-branch-chevron"
            data-action="fold"
            data-folded={folded || undefined}
            aria-expanded={!folded}
            aria-label={folded ? 'Expand child pages' : 'Collapse child pages'}
            data-tooltip={folded ? 'Show child pages under this path' : 'Hide child pages under this path'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleBranch?.();
            }}>
      {ChevronIcon}
    </button>
  );
}

function RouteRowLine(options: {
  readonly props: IRouteItemProps;
  readonly live: number | null;
  readonly locked: boolean;
  readonly tagDrafts: readonly IPageDraftListItem[];
  readonly versionsCount: number;
  readonly busy: boolean;
  readonly onEdit: () => void;
  readonly onOpenPage: () => void;
  readonly onCloneLive: (rev: number) => void;
  readonly onVersions: () => void;
  readonly onDelete: () => void;
  readonly onMove: () => void;
}): ReactElement {
  const { props, live, locked, tagDrafts, versionsCount, busy, onEdit, onOpenPage, onCloneLive, onVersions, onDelete, onMove } = options;
  const {
    words, route, text, lit, tree, showChevronColumn = false, hasChildren = false, branchFolded = false,
    onToggleBranch, depth, expanded, onToggle, opener,
  } = props;
  const rowAction = tree ? onEdit : onOpenPage;
  const routeStyle = showChevronColumn
    ? { paddingLeft: `${8 + depth * 20}px`, '--pages-depth': String(depth) } as CSSProperties
    : undefined;

  return (
    <div className="pages-panel__route"
         role="button"
         tabIndex={0}
         style={routeStyle}
         data-action="open-page"
         data-tooltip={rowTooltipOf({ pattern: route.pattern, live, tagDrafts })}
         onClick={rowAction}
         onKeyDown={(e) => {
           if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
             e.preventDefault();
             rowAction();
           }
         }}>
      {showChevronColumn ? (
        <BranchChevronSlot hasChildren={hasChildren}
                           folded={branchFolded}
                           onToggleBranch={onToggleBranch} />
      ) : null}
      <span className="pages-panel__path">
        <Lit text={text}
             indices={lit} />
      </span>
      {words.kind === 'pages' ? (
        <EntityBadge target={{ kind: 'page', id: route.entity.name, pattern: route.pattern }}
                     testId="pages-entity-badge" />
      ) : null}
      {(!expanded || tree) && (
        <FoldedRouteTags entity={route.entity}
                         live={live}
                         locked={locked}
                         tagDrafts={tagDrafts}
                         opener={opener}
                         onExpand={tree ? onVersions : props.onExpand} />
      )}
      {tree ? (
        <RouteTreeActions words={words}
                          pattern={route.pattern}
                          live={live}
                          locked={locked}
                          tagDrafts={tagDrafts}
                          versionsCount={versionsCount}
                          busy={busy}
                          onEdit={onEdit}
                          onCloneLive={onCloneLive}
                          onVersions={onVersions}
                          onMove={onMove}
                          onDelete={onDelete} />
      ) : null}
      {!tree && !locked ? (
        <button type="button"
                className="pages-panel__move-btn"
                data-test-id="pages-route-move"
                aria-label={`Move or rename this ${words.noun}`}
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  onMove();
                }}>
          {MoveIcon}
          <span>Move</span>
        </button>
      ) : null}
      {!tree ? (
        <CompactVersionsToggle expanded={expanded}
                               noun={words.noun}
                               pushRight={locked}
                               onToggle={onToggle} />
      ) : null}
    </div>
  );
}

export function RouteItem(props: IRouteItemProps): ReactElement {
  const { words, busyPanel, route, tree, depth, expanded, highlighted, onExpand, opener, registerEl } = props;
  const { entity, pattern } = route;
  const ctrl = useRouteRowActions({ words, route, busyPanel, opener });
  const { revisions, drafts } = PagesPanelModel.versionsOf(entity);
  const live = entity.meta.live ?? null;
  const locked = entity.meta.locked === true;
  const tagDrafts = [...drafts].reverse();
  const [versionsOpen, setVersionsOpen] = useState(false);

  const [itemEl, setItemEl] = useState<HTMLLIElement | null>(null);
  const itemRef = useCallback((el: HTMLLIElement | null) => {
    registerEl(entity.name, el);
    setItemEl(el);
  }, [entity.name]);

  const openPage = (): void => {
    if (live !== null) opener.openRevision(entity.name, live);
    else if (tagDrafts.length > 0) opener.openDraft(entity.name, tagDrafts[0].id);
    else if (tree) setVersionsOpen(true);
    else onExpand();
  };
  const editPage = (): void => {
    if (tagDrafts.length > 0) opener.openDraft(entity.name, tagDrafts[0].id);
    else if (live !== null) opener.openRevision(entity.name, live);
    else setVersionsOpen(true);
  };

  return (
    <li className={`pages-panel__route-item${highlighted ? ' pages-panel__route-item--flash' : ''}`}
        ref={itemRef}
        data-test-id="pages-route"
        data-page={entity.name}
        data-pattern={pattern}
        data-managed-palette={entity.managed?.palette}
        data-depth={tree ? depth : undefined}
        data-expanded={(!tree && expanded) || undefined}>
      <RouteRowLine props={props}
                    live={live}
                    locked={locked}
                    tagDrafts={tagDrafts}
                    versionsCount={revisions.length + drafts.length}
                    busy={ctrl.busy}
                    onEdit={editPage}
                    onOpenPage={openPage}
                    onCloneLive={ctrl.cloneRev}
                    onVersions={() => setVersionsOpen(true)}
                    onDelete={() => ctrl.setConfirmingDelete(true)}
                    onMove={() => ctrl.setMoving(true)} />
      {!tree && expanded ? (
        <RouteExpander words={words}
                       entity={entity}
                       pattern={pattern}
                       revisions={revisions}
                       drafts={drafts}
                       live={live}
                       locked={locked}
                       tree={false}
                       depth={depth}
                       busy={ctrl.busy}
                       deleteArmed={ctrl.deleteArmed}
                       publishError={ctrl.publishError}
                       publishDataError={ctrl.publishDataError}
                       opener={opener}
                       onCloneRev={ctrl.cloneRev}
                       onCloneDraft={ctrl.cloneDraft}
                       onPublishDraft={ctrl.setPublishingDraft}
                       onDiscardClick={ctrl.handleDiscardClick}
                       onDeletePage={() => ctrl.setConfirmingDelete(true)}
                       managedControls={itemEl && entity.managed ? (
                         <ManagedPageControls host={itemEl.ownerDocument}
                                              words={words}
                                              entity={entity}
                                              busyPanel={busyPanel}
                                              opener={opener} />
                       ) : null} />
      ) : null}
      {tree && versionsOpen && itemEl ? (
        <PagesVersionsModal host={itemEl.ownerDocument}
                            words={words}
                            entity={entity}
                            pattern={pattern}
                            revisions={revisions}
                            drafts={drafts}
                            live={live}
                            locked={locked}
                            busyPanel={busyPanel}
                            opener={opener}
                            ctrl={ctrl}
                            onClose={() => setVersionsOpen(false)} />
      ) : null}
      {itemEl ? (
        <RouteRowModals host={itemEl.ownerDocument}
                        words={words}
                        route={route}
                        live={live}
                        ctrl={ctrl} />
      ) : null}
    </li>
  );
}
