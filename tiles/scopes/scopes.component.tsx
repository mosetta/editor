// Dedicated Workbench tile for `/workbench/scopes` and `/workbench/scopes/{...rest}`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode, useRoute } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { ScopePage, ScopesView } from '../content/scopesView';
import { WorkbenchAddress } from '../workbench/workbenchAddress';

function readScopeId(route: ReturnType<typeof useRoute>): string | null {
  const param = route?.params.rest;
  if (Array.isArray(param) && param.length > 0) return param[0] || null;
  if (typeof param === 'string' && param.length > 0) return param;
  if (typeof window === 'undefined') return null;
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, window.location.pathname);
  const view = WorkbenchAddress.parseWorkbenchPath(window.location.pathname, base, new URLSearchParams(window.location.search));
  return view.view === 'scopes' && view.scopeId ? view.scopeId : null;
}

function ScopesPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-scopes"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Scopes</h1>
          <p className="wb-page__intro">Project resource scopes appear here.</p>
        </div>
      </header>
    </section>
  );
}

function ScopesContent(): ReactElement {
  const scopeId = readScopeId(useRoute());
  if (scopeId) return <ScopePage key={scopeId} id={scopeId} />;
  return <ScopesView />;
}

function ScopesRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <ScopesPreview />;
  if (typeof window === 'undefined') return null;
  return <ScopesContent />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: ScopesRoute,
  defaultSettings() {
    return {};
  },
}));
