// Dedicated Workbench tile for `/workbench/mcp` (built-in site MCP settings).
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { McpView } from './mcpView';

function McpPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-mcp"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">MCP</h1>
          <p className="wb-page__intro">Built-in /mcp endpoint URL, connection guide, and per-palette tool switches appear here.</p>
        </div>
      </header>
    </section>
  );
}

function McpRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <McpPreview />;
  if (typeof window === 'undefined') return null;
  return <McpView />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: McpRoute,
  defaultSettings() {
    return {};
  },
}));
