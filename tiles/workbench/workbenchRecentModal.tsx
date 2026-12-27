// Compact modal listing recently opened pages and prefabs for instant switching (PM-0158).
import type { MouseEvent, ReactElement } from 'react';
import { Link } from '@mosetta/react';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import type { IRecentEntry } from './recent';
import { WorkbenchAddress } from './workbenchAddress';
import type { IWorkbenchNavigation } from './workbenchNavigation';
import { PagesIcon, PrefabsIcon } from './workbenchIcons';

export interface IWorkbenchRecentModalProps {
  readonly open: boolean;
  readonly recent: readonly IRecentEntry[];
  readonly base: string;
  readonly selectedScope: string;
  readonly scopeClassName?: string;
  readonly nav?: IWorkbenchNavigation;
  readonly onClose: () => void;
}

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Mini-modal triggered by the sidebar's compact Recent button. */
export function WorkbenchRecentModal({
  open,
  recent,
  base,
  selectedScope,
  scopeClassName,
  nav,
  onClose,
}: IWorkbenchRecentModalProps): ReactElement {
  return (
    <Modal open={open}
           title="Recent"
           description="Recently opened pages and prefabs in this browser."
           size="sm"
           className="nc-dialog--sm"
           scopeClassName={scopeClassName}
           testId="workbench-recent-modal"
           onClose={onClose}>
      {recent.length > 0 ? (
        <ul className="workbench__recent-list"
            data-test-id="workbench-recent">
          {recent.map((entry) => {
            const target = { view: 'editor' as const, kind: entry.kind, page: entry.page };
            const href = WorkbenchAddress.scopeHref(WorkbenchAddress.pathOfView(base, target).pathname, selectedScope);
            return (
              <li key={`${entry.kind}:${entry.page}`}>
                <Link className="workbench__recent-row"
                      href={href}
                      data-test-id="workbench-recent-entry"
                      data-recent-kind={entry.kind}
                      data-recent-page={entry.page}
                      onClick={(event) => {
                        onClose();
                        if (!nav || !isPlainLeftClick(event)) return;
                        event.preventDefault();
                        void nav.navigate(href, target);
                      }}>
                  <span className="workbench__nav-icon">{entry.kind === 'prefabs' ? PrefabsIcon : PagesIcon}</span>
                  <span className="workbench__recent-label">{entry.title}</span>
                  <span className="workbench__recent-kind">{entry.kind === 'prefabs' ? 'Prefab' : 'Page'}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="workbench__recent-empty"
           data-test-id="workbench-recent-empty">
          No recently opened pages or prefabs yet.
        </p>
      )}
    </Modal>
  );
}
