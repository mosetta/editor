// Dedicated Workbench tile for `/workbench/api` and `/workbench/api/{...rest}`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode, useRoute } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { ApiAddressPage, ApiView } from '../content/apiView';
import { WorkbenchAddress } from '../workbench/workbenchAddress';

function readApiAddress(route: ReturnType<typeof useRoute>): string | null {
  const param = route?.params.rest;
  if (Array.isArray(param) && param.length > 0) return param[0] || null;
  if (typeof param === 'string' && param.length > 0) return param;
  if (typeof window === 'undefined') return null;
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, window.location.pathname);
  const view = WorkbenchAddress.parseWorkbenchPath(window.location.pathname, base, new URLSearchParams(window.location.search));
  return view.view === 'api' && view.address ? view.address : null;
}

function ApiPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="api-view"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">API</h1>
          <p className="wb-page__intro">Site API routes, webhooks, and MCP connectors appear here.</p>
        </div>
      </header>
    </section>
  );
}

function ApiContent(): ReactElement {
  const address = readApiAddress(useRoute());
  if (address) return <ApiAddressPage key={address} name={address} />;
  return <ApiView />;
}

function ApiRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <ApiPreview />;
  if (typeof window === 'undefined') return null;
  return <ApiContent />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: ApiRoute,
  defaultSettings() {
    return {};
  },
}));
