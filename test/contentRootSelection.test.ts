import { describe, expect, it } from 'vitest';
import { ContentToolsSupport } from '../tiles/content/contentToolsSupport';
import type { CatalogService } from '../tiles/content/contentBase';

describe('ContentToolsSupport.pageRootOf', () => {
  it('skips non-editor internal roots like @mosetta/platform/main and selects @mosetta/editor/page', async () => {
    const catalog = {
      entries: async () => [
        {
          id: '@mosetta/platform@0.0.80/main/component',
          reference: { namespace: '@mosetta/platform', name: 'main', version: '0.0.80', type: 'component' },
          isRoot: true,
          internal: true,
        },
        {
          id: '@mosetta/editor@0.0.179/page/component',
          reference: { namespace: '@mosetta/editor', name: 'page', version: '0.0.179', type: 'component' },
          isRoot: true,
          internal: true,
        },
      ],
    } as unknown as CatalogService;

    await expect(ContentToolsSupport.pageRootOf(catalog)).resolves.toBe('@mosetta/editor@0.0.179/page/component');
  });

  it('prefers a non-internal custom root over @mosetta/editor/page', async () => {
    const catalog = {
      entries: async () => [
        {
          id: '@mosetta/platform@0.0.80/main/component',
          reference: { namespace: '@mosetta/platform', name: 'main', version: '0.0.80', type: 'component' },
          isRoot: true,
          internal: true,
        },
        {
          id: '@mosetta/editor@0.0.179/page/component',
          reference: { namespace: '@mosetta/editor', name: 'page', version: '0.0.179', type: 'component' },
          isRoot: true,
          internal: true,
        },
        {
          id: '@acme/site@1.0.0/shell/component',
          reference: { namespace: '@acme/site', name: 'shell', version: '1.0.0', type: 'component' },
          isRoot: true,
        },
      ],
    } as unknown as CatalogService;

    await expect(ContentToolsSupport.pageRootOf(catalog)).resolves.toBe('@acme/site@1.0.0/shell/component');
  });
});
