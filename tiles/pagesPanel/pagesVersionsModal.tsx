// Versions modal for viewing revisions, drafts, and managed controls of a page or prefab.
import type { ReactElement } from 'react';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import type { IPageDraftListItem, IPageListEntry } from '../content/contentCommon';
import type { IEntityWords, IPanelBusy, IRevisionEntry } from './pagesPanelModel';
import type { IDocOpener } from './pagesPanelOpener';
import { ManagedPageControls } from './pagesPanelManaged';
import { RouteExpander } from './pagesPanelRevisions';
import type { IRouteRowController } from './pagesPanelRowActions';

export function PagesVersionsModal({
  host,
  words,
  entity,
  pattern,
  revisions,
  drafts,
  live,
  locked,
  busyPanel,
  opener,
  ctrl,
  onClose,
}: {
  readonly host: Document;
  readonly words: IEntityWords;
  readonly entity: IPageListEntry;
  readonly pattern: string;
  readonly revisions: readonly IRevisionEntry[];
  readonly drafts: readonly IPageDraftListItem[];
  readonly live: number | null;
  readonly locked: boolean;
  readonly busyPanel: IPanelBusy;
  readonly opener: IDocOpener;
  readonly ctrl: IRouteRowController;
  readonly onClose: () => void;
}): ReactElement {
  const self = useComponent().reference;
  const totalCount = revisions.length + drafts.length;
  const subtitle = `${totalCount}\u00A0${totalCount === 1 ? 'version' : 'versions'} (${revisions.length}\u00A0${revisions.length === 1 ? 'revision' : 'revisions'}, ${drafts.length}\u00A0${drafts.length === 1 ? 'draft' : 'drafts'})`;

  return (
    <Modal open
           portalHost={host}
           scopeClassName={tileScopeClass(self)}
           testId="pages-versions-modal"
           title={`Versions — ${pattern}`}
           description={subtitle}
           onClose={onClose}>
      <div className="pages-panel__versions-modal-body"
           data-page={entity.name}
           data-pattern={pattern}>
        <RouteExpander words={words}
                       entity={entity}
                       pattern={pattern}
                       revisions={revisions}
                       drafts={drafts}
                       live={live}
                       locked={locked}
                       tree
                       depth={0}
                       busy={ctrl.busy}
                       deleteArmed={ctrl.deleteArmed}
                       publishError={ctrl.publishError}
                       publishDataError={ctrl.publishDataError}
                       opener={opener}
                       onCloneRev={(rev) => {
                         onClose();
                         ctrl.cloneRev(rev);
                       }}
                       onCloneDraft={ctrl.cloneDraft}
                       onPublishDraft={ctrl.setPublishingDraft}
                       onDiscardClick={ctrl.handleDiscardClick}
                       onDeletePage={() => {
                         onClose();
                         ctrl.setConfirmingDelete(true);
                       }}
                       managedControls={entity.managed ? (
                         <ManagedPageControls host={host}
                                              words={words}
                                              entity={entity}
                                              busyPanel={busyPanel}
                                              opener={opener} />
                       ) : null} />
      </div>
    </Modal>
  );
}
