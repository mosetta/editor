// Dedicated Workbench tile for `/workbench/actions`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { ServerActionsView } from './actionsView';

function ActionsPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-actions"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Server actions</h1>
          <p className="wb-page__intro">Project server actions grouped by palette and tile appear here.</p>
        </div>
      </header>
    </section>
  );
}

function ActionsRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <ActionsPreview />;
  if (typeof window === 'undefined') return null;
  return <ServerActionsView />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: ActionsRoute,
  defaultSettings() {
    return {};
  },
}));
