// Dedicated Workbench tile for `/workbench/secrets`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { SecretsView } from '../content/secretsView';

function SecretsPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-secrets"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Secrets</h1>
          <p className="wb-page__intro">Encrypted project secrets and server settings appear here.</p>
        </div>
      </header>
    </section>
  );
}

function SecretsRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <SecretsPreview />;
  if (typeof window === 'undefined') return null;
  return <SecretsView />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: SecretsRoute,
  defaultSettings() {
    return {};
  },
}));
