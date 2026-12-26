// Dedicated Workbench tile for `/workbench/people` and `/workbench/people/{...rest}`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode, useRoute } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { PersonPage, PeopleView } from '../workbenchHome/peopleView';
import { WorkbenchAddress } from '../workbench/workbenchAddress';

function readPersonId(route: ReturnType<typeof useRoute>): string | null {
  const param = route?.params.rest;
  if (Array.isArray(param) && param.length > 0) return param[0] || null;
  if (typeof param === 'string' && param.length > 0) return param;
  if (typeof window === 'undefined') return null;
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, window.location.pathname);
  const view = WorkbenchAddress.parseWorkbenchPath(window.location.pathname, base, new URLSearchParams(window.location.search));
  return view.view === 'people' && view.personId ? view.personId : null;
}

function PeoplePreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-people"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">People</h1>
          <p className="wb-page__intro">Project members and invitations appear here.</p>
        </div>
      </header>
    </section>
  );
}

function PeopleContent(): ReactElement {
  const personId = readPersonId(useRoute());
  if (personId) return <PersonPage key={personId} id={personId} />;
  return <PeopleView />;
}

function PeopleRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <PeoplePreview />;
  if (typeof window === 'undefined') return null;
  return <PeopleContent />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: PeopleRoute,
  defaultSettings() {
    return {};
  },
}));
