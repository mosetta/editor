// Dedicated Workbench tile for `/workbench/domains`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { DomainsView } from './domainsView';

function DomainsPreview(): ReactElement {
  return (
    <section className="wb-page wb-page--narrow"
             data-test-id="workbench-domains"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Domains</h1>
          <p className="wb-page__intro">Site address and custom domains appear here.</p>
        </div>
      </header>
    </section>
  );
}

function DomainsRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <DomainsPreview />;
  if (typeof window === 'undefined') return null;
  return <DomainsView />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: DomainsRoute,
  defaultSettings() {
    return {};
  },
}));
