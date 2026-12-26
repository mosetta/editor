// Dedicated Workbench tile for `/workbench/memory`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { MemoryView } from './memoryView';

function MemoryPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-memory"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Memory</h1>
          <p className="wb-page__intro">Shared project notes, linked resources, journal, and personal history appear here.</p>
        </div>
      </header>
    </section>
  );
}

function MemoryRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <MemoryPreview />;
  if (typeof window === 'undefined') return null;
  return <MemoryView />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: MemoryRoute,
  defaultSettings() {
    return {};
  },
}));
