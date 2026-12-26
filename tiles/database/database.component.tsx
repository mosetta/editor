/** @ui-surface none — Thin route wrapper delegating to workbench.database */
// Dedicated Workbench tile for `/workbench/database`.
import type { ReactElement } from 'react';
import { defineComponentSide, useComponent, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile, tileScopeClass } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { DatabaseView } from './databaseView';

function DatabasePreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-database"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Database</h1>
          <p className="wb-page__intro">Inspect project SQLite tables, schema, applied migrations, and run read-only SQL queries.</p>
        </div>
      </header>
    </section>
  );
}

function DatabaseLive(): ReactElement {
  const scopeClass = tileScopeClass(useComponent().reference);
  return <DatabaseView scopeClassName={scopeClass} />;
}

function DatabaseRoute(): ReactElement | null {
  const preview = useIsPreviewMode();
  if (preview) return <DatabasePreview />;
  if (typeof window === 'undefined') return null;
  return <DatabaseLive />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: DatabaseRoute,
  defaultSettings() {
    return {};
  },
}));
