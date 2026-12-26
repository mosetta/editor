// Dedicated Workbench tile for `/workbench/palettes` and `/workbench/palettes/{...name}`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode, useRoute } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { DistributionsView } from '../content/distributions';
import { AddPalettePage } from '../content/paletteServer';
import { NEW_ITEM } from '../workbench/workbenchAddress';

function readPaletteTail(route: ReturnType<typeof useRoute>): string | null {
  const param = route?.params.name;
  if (Array.isArray(param) && param.length > 0) return param.join('/');
  if (typeof param === 'string' && param.length > 0) return param;
  if (typeof window === 'undefined') return null;
  const marker = '/palettes/';
  const index = window.location.pathname.indexOf(marker);
  if (index === -1) return null;
  const tail = window.location.pathname.slice(index + marker.length).replace(/^\/+|\/+$/g, '');
  if (!tail) return null;
  return tail.split('/').map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      // fallback: preserve raw segment on malformed URI encoding
      return part;
    }
  }).join('/');
}

function PalettesPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="distributions"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Tile palettes</h1>
          <p className="wb-page__intro">Installed tile palettes and their blocks appear here.</p>
        </div>
      </header>
    </section>
  );
}

function PalettesContent(): ReactElement {
  const tail = readPaletteTail(useRoute());
  if (tail === NEW_ITEM) return <AddPalettePage />;
  return <DistributionsView initialPalette={tail} />;
}

function PalettesRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <PalettesPreview />;
  if (typeof window === 'undefined') return null;
  return <PalettesContent />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: PalettesRoute,
  defaultSettings() {
    return {};
  },
}));
