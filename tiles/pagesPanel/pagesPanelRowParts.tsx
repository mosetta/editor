// Folded tags bar, tree action buttons, and row modals for a PagesPanel route row.
import type { ReactElement } from 'react';
import type { IPageDraftListItem, IPageListEntry } from '../content/contentCommon';
import { PublishModal } from '../content/publishModal';
import { LOCKED_TOOLTIP, PagesPanelModel } from './pagesPanelModel';
import type { IEntityWords, IRouteVm } from './pagesPanelModel';
import type { IDocOpener } from './pagesPanelOpener';
import { DeleteIcon, EditIcon, LockIcon, MoveIcon, NewDraftIcon, OpenOutIcon, VersionsIcon } from './pagesPanelIcons';
import { RouteButton, useFittingTags } from './pagesPanelPrimitives';
import { DeletePageModal, MoveResourceModal } from './pagesPanelModals';
import type { IRouteRowController } from './pagesPanelRowActions';

export function FoldedRouteTags({ entity, live, locked, tagDrafts, opener, onExpand }: {
  readonly entity: IPageListEntry;
  readonly live: number | null;
  readonly locked: boolean;
  readonly tagDrafts: readonly IPageDraftListItem[];
  readonly opener: IDocOpener;
  readonly onExpand: () => void;
}): ReactElement {
  const tags = useFittingTags(tagDrafts.map((draft) => PagesPanelModel.draftLabel(draft)));
  return (
    <div className="pages-panel__tags"
         ref={tags.ref}
         data-test-id="pages-route-tags">
      {locked ? (
        <span className="pages-panel__tag pages-panel__tag--locked"
              data-tag-kind="locked"
              data-tooltip={entity.managed ? `Managed by ${entity.managed.palette}. Open versions for unlock and copy.` : LOCKED_TOOLTIP}
              aria-label={entity.managed ? `Managed by ${entity.managed.palette}` : undefined}>
          {LockIcon}
        </span>
      ) : null}
      {live !== null ? (
        <button type="button"
                className="pages-panel__tag pages-panel__tag--published"
                data-tag-kind="live"
                data-rev={live}
                data-tooltip={`Open r${live}, the live revision, in a canvas — read-only`}
                onClick={(e) => {
                  e.stopPropagation();
                  opener.openRevision(entity.name, live);
                }}>
          r{live}
        </button>
      ) : null}
      {tagDrafts.map((draft, i) => {
        const label = PagesPanelModel.draftLabel(draft);
        return (
          <button key={draft.id}
                  type="button"
                  className={`pages-panel__tag pages-panel__tag--draft${i < tags.shown ? '' : ' pages-panel__tag--unfit'}`}
                  data-tag-kind="draft"
                  data-draft-id={draft.id}
                  tabIndex={i < tags.shown ? 0 : -1}
                  aria-hidden={i < tags.shown ? undefined : true}
                  data-tooltip={`Open the draft ${label} in a canvas, for editing`}
                  onClick={(e) => {
                    e.stopPropagation();
                    opener.openDraft(entity.name, draft.id);
                  }}>
            {label}
          </button>
        );
      })}
      {tagDrafts.length > 0 ? (
        <button type="button"
                className={`pages-panel__tag pages-panel__tag--more${tags.shown < tagDrafts.length ? '' : ' pages-panel__tag--unfit'}`}
                data-tag-kind="more"
                tabIndex={tags.shown < tagDrafts.length ? 0 : -1}
                aria-hidden={tags.shown < tagDrafts.length ? undefined : true}
                data-tooltip={`Show every version — ${tagDrafts.length - tags.shown} more draft(s) do not fit here`}
                onClick={(e) => {
                  e.stopPropagation();
                  onExpand();
                }}>
          …
        </button>
      ) : null}
    </div>
  );
}

export function RouteTreeActions({ words, pattern, live, locked, tagDrafts, versionsCount, busy, onEdit, onCloneLive, onVersions, onMove, onDelete }: {
  readonly words: IEntityWords;
  readonly pattern: string;
  readonly live: number | null;
  readonly locked: boolean;
  readonly tagDrafts: readonly IPageDraftListItem[];
  readonly versionsCount: number;
  readonly busy: boolean;
  readonly onEdit: () => void;
  readonly onCloneLive: (rev: number) => void;
  readonly onVersions: () => void;
  readonly onMove: () => void;
  readonly onDelete: () => void;
}): ReactElement {
  return (
    <span className="pages-panel__route-actions"
          data-test-id="pages-route-actions">
      {live !== null || tagDrafts.length > 0 ? (
        <RouteButton testId="pages-route-edit"
                     action="edit"
                     tooltip={tagDrafts.length > 0
                       ? `Open the newest draft, ${PagesPanelModel.draftLabel(tagDrafts[0])}, in a canvas for editing`
                       : `Open r${live}, the live revision, in a canvas — read-only (make a new draft to change it)`}
                     disabled={busy}
                     icon={EditIcon}
                     onClick={onEdit}>
          Edit
        </RouteButton>
      ) : null}
      {live !== null && PagesPanelModel.isConcreteRoute(pattern) && words.kind === 'pages' ? (
        <RouteButton testId="pages-route-open"
                     action="open-live"
                     tooltip={`Open the live page ${pattern} in a new tab, as a reader sees it`}
                     href={PagesPanelModel.safeLiveHref(pattern)}
                     icon={OpenOutIcon}>
          Open
        </RouteButton>
      ) : null}
      {live !== null && !locked ? (
        <RouteButton testId="pages-route-new-draft"
                     action="duplicate"
                     tooltip={`New draft from r${live}, the live revision — it opens in the editor`}
                     disabled={busy}
                     icon={NewDraftIcon}
                     onClick={() => onCloneLive(live)}>
          New draft
        </RouteButton>
      ) : null}
      <RouteButton testId="pages-route-versions"
                   action="versions"
                   tooltip={`View all ${versionsCount}\u00A0${versionsCount === 1 ? 'version' : 'versions'} of ${pattern} (revisions and drafts)`}
                   disabled={busy}
                   icon={VersionsIcon}
                   onClick={onVersions}>
        Versions
      </RouteButton>
      {locked ? null : (
        <RouteButton testId="pages-route-move"
                     action="move"
                     tooltip={`Move or rename this ${words.noun}`}
                     disabled={busy}
                     icon={MoveIcon}
                     onClick={onMove}>
          Move
        </RouteButton>
      )}
      {locked ? null : (
        <RouteButton testId="pages-route-delete"
                     action="delete-page"
                     tooltip={`Delete the whole ${words.noun} with every revision and draft — asks to confirm first`}
                     disabled={busy}
                     danger
                     icon={DeleteIcon}
                     onClick={onDelete}>
          Delete
        </RouteButton>
      )}
    </span>
  );
}

export function RouteRowModals({ host, words, route, live, ctrl }: {
  readonly host: Document;
  readonly words: IEntityWords;
  readonly route: IRouteVm;
  readonly live: number | null;
  readonly ctrl: IRouteRowController;
}): ReactElement {
  return (
    <>
      {ctrl.moving ? (
        <MoveResourceModal host={host}
                           noun={words.noun}
                           name={route.entity.name}
                           scopeId={route.entity.meta.scopeId}
                           moving={ctrl.moveLoading}
                           error={ctrl.moveError}
                           onCancel={() => ctrl.setMoving(false)}
                           onConfirm={ctrl.confirmMove} />
      ) : null}
      {ctrl.publishingDraft ? (
        <PublishModal key={ctrl.publishingDraft.id}
                      host={host}
                      draft={{ name: route.entity.name, kind: words.kind, target: route.entity.target, draftId: ctrl.publishingDraft.id }}
                      noun={words.noun}
                      route={route.pattern}
                      suggested={PagesPanelModel.draftLabel(ctrl.publishingDraft)}
                      live={live}
                      publishing={ctrl.publishLoading}
                      error={ctrl.publishModalError}
                      onCancel={() => ctrl.setPublishingDraft(null)}
                      onConfirm={ctrl.confirmPublish} />
      ) : null}
      {ctrl.confirmingDelete ? (
        <DeletePageModal host={host}
                         noun={words.noun}
                         route={route}
                         deleting={ctrl.removeLoading}
                         error={ctrl.removeError}
                         onCancel={() => ctrl.setConfirmingDelete(false)}
                         onConfirm={ctrl.confirmDelete} />
      ) : null}
    </>
  );
}
