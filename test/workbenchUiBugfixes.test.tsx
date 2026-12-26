// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { EditingSession, prefabReference } from '@mosetta/content';
import type { IPageDoc } from '@mosetta/content';
import type { IBlueprint } from '@mosetta/core';
import { PagesPanelModel, PAGE_WORDS } from '../tiles/pagesPanel/pagesPanelModel';
import { RouteTreeActions } from '../tiles/pagesPanel/pagesPanelRowParts';
import { PreviewStandInTree } from '../tiles/previewBridge/standIn';
import { NodeRow } from '../tiles/treeView/treeViewNodeRow';
import type { ICatalogVersions } from '../tiles/content/catalogVersions';
import { TreeIconResolver } from '../tiles/treeView/treeViewIcons';

describe('PM-0136: route validation and safe Open href in PagesPanel', () => {
  it('rejects leading/repeated slashes and backslashes in PagesPanelModel.isValidPageRoute', () => {
    expect(PagesPanelModel.isValidPageRoute('/')).toBe(true);
    expect(PagesPanelModel.isValidPageRoute('/foo/bar')).toBe(true);
    expect(PagesPanelModel.isValidPageRoute('/blog/{slug}')).toBe(true);
    expect(PagesPanelModel.isValidPageRoute('/search?next=https://example.com')).toBe(true);

    expect(PagesPanelModel.isValidPageRoute('//foo//bar')).toBe(false);
    expect(PagesPanelModel.isValidPageRoute('//evil.com/path')).toBe(false);
    expect(PagesPanelModel.isValidPageRoute('/foo//bar')).toBe(false);
    expect(PagesPanelModel.isValidPageRoute('/foo\\bar')).toBe(false);
    expect(PagesPanelModel.isValidPageRoute('foo/bar')).toBe(false);
  });

  it('normalizes legacy double-slash routes into safe same-origin hrefs in safeLiveHref and RouteTreeActions', async () => {
    expect(PagesPanelModel.safeLiveHref('//foo//bar')).toBe('/foo/bar');
    expect(PagesPanelModel.safeLiveHref('///evil.com//x')).toBe('/evil.com/x');
    expect(PagesPanelModel.safeLiveHref('/foo/bar?a=1')).toBe('/foo/bar?a=1');
    expect(PagesPanelModel.safeLiveHref('//foo//bar').startsWith('//')).toBe(false);

    const previewHref = PagesPanelModel.previewHrefOf({
      kind: 'pages',
      pattern: '//foo//bar',
      name: 'fooBar',
      token: 'r1',
    });
    expect(new URL(previewHref, 'https://site.test').searchParams.get('path')).toBe('/foo/bar');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <RouteTreeActions
          words={PAGE_WORDS}
          pattern="//foo//bar"
          live={1}
          locked={false}
          tagDrafts={[]}
          versionsCount={1}
          busy={false}
          onEdit={vi.fn()}
          onCloneLive={vi.fn()}
          onVersions={vi.fn()}
          onMove={vi.fn()}
          onDelete={vi.fn()}
        />,
      );
    });
    const openLink = host.querySelector('[data-test-id="pages-route-open"]') as HTMLAnchorElement | null;
    expect(openLink).not.toBeNull();
    expect(openLink?.getAttribute('href')).toBe('/foo/bar');
    expect(openLink?.href).not.toContain('https://foo');
    await act(async () => root.unmount());
    host.remove();
  });
});

describe('PM-0137: non-fatal deleted prefab stand-in on canvas and badge+delete in TreeView', () => {
  it('replaces unexpanded deleted prefab nodes with stand-ins and preserves inner children without leaving raw prefab refs', () => {
    const agentRef = '@mosetta/editor@0.0.181/previewBridge';
    const page: IBlueprint = {
      id: 'root',
      reference: '@mosetta/ui-kit-react@0.0.15/page',
      pattern: '/p1',
      children: [
        { id: 'own-heading', reference: '@mosetta/ui-kit-react@0.0.15/heading', children: [] },
        {
          id: 'broken-prefab',
          reference: prefabReference('qa-site', 'qaBanner'),
          slot: 'main',
          children: [
            { id: 'kept-child', reference: '@mosetta/ui-kit-react@0.0.15/text', children: [] },
          ],
        },
      ],
    };

    const next = PreviewStandInTree.withStandIns(page, [], agentRef);
    const kids = next.children ?? [];
    expect(kids.map((n) => n.id)).toEqual(['own-heading', 'broken-prefab', 'kept-child']);
    expect(kids[1]).toMatchObject({
      id: 'broken-prefab',
      reference: agentRef,
      slot: 'main',
      settings: { standIn: prefabReference('qa-site', 'qaBanner'), standInReason: 'missing-prefab' },
      ssr: false,
    });
    expect(kids[2]).toMatchObject({ id: 'kept-child', slot: 'main' });
    // Ensure zero raw @live/*/prefab references remain in the tree sent to runtime
    expect(JSON.stringify(kids.map((n) => n.reference))).not.toContain('@live/');
  });

  it('shows a deleted badge for missing project prefabs in TreeView and lets the user remove the broken link', async () => {
    const doc: IPageDoc = {
      id: 'root',
      reference: '@mosetta/ui-kit-react@0.0.15/page',
      pattern: '/p1',
      children: [
        { id: 'n-banner', reference: prefabReference('qa-site', 'qaBanner'), children: [] },
      ],
    };
    const session = new EditingSession();
    session.openPage('p1', 'draft-1', doc, 'pages', { resourceId: 'r1', incarnation: 'i1', accessVersion: 1 });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <NodeRow
          node={doc}
          depth={0}
          doc={doc}
          state={session.snapshot()}
          session={session}
          notices={null}
          icons={new TreeIconResolver([], { latest: () => undefined, distribution: () => undefined } as unknown as ICatalogVersions)}
          dragId={null}
          movingFamily={new Set()}
          readOnly={false}
          prefabTreeOf={() => null}
          projectNamespace="qa-site"
          prefabsReady
          folded={new Set()}
          onFold={vi.fn()}
          off={[]}
          upgrades={new Map()}
        />,
      );
    });

    const missingRow = host.querySelector('[data-node-id="n-banner"]');
    expect(missingRow?.getAttribute('data-missing-prefab')).toBe('qaBanner');
    const badge = missingRow?.querySelector('[data-test-id="tree-missing-prefab"]');
    expect(badge?.textContent).toBe('deleted');

    const removeBtn = missingRow?.querySelector('[data-test-id="tree-remove-button"]') as HTMLButtonElement | null;
    expect(removeBtn).not.toBeNull();
    await act(async () => {
      removeBtn?.click();
    });
    expect(session.snapshot().doc?.children ?? []).toHaveLength(0);

    await act(async () => root.unmount());
    host.remove();
  });
});
