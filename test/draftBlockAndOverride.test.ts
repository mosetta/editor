// Tests for PM-0100 blind spots in editor content tools:
// 1) edit_draft saves/infers/clears doc.previewOverride so Canvas ("Open in the editor") renders draft blocks.
// 2) describe_block reads draft block manifests & settings schemas (including no-settings draft blocks).
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ContentRepository } from '@mosetta/content';
import type { IContentMutationPort, IContentTransport } from '@mosetta/content';
import type { IAdminApi } from '@mosetta/server-action/admin';
import { CatalogService } from '../tiles/content/contentCatalog';
import { CONTENT_READ_TOOLS } from '../tiles/content/contentToolsRead';
import { CONTENT_WRITE_TOOLS } from '../tiles/content/contentToolsWrite';

const ToolDescribeBlock = CONTENT_READ_TOOLS.find((cls) => cls.name === 'ToolDescribeBlock')!;
const ToolEditDraft = CONTENT_WRITE_TOOLS.find((cls) => cls.name === 'ToolEditDraft')!;
const ToolPublishPage = CONTENT_WRITE_TOOLS.find((cls) => cls.name === 'ToolPublishPage')!;

const TARGET = { resourceId: 'page-home', incarnation: 'inc-1', accessVersion: 1 };

function makeDraftTransport(initialDoc: Record<string, unknown>): IContentTransport {
  const store = new Map<string, unknown>([
    ['pages/home/page.json', { scopeId: 'common', accessVersion: 1, live: 1, versions: { 1: { at: '2026-12-19T00:00:00Z' } }, resourceId: TARGET.resourceId, incarnation: TARGET.incarnation }],
    ['pages/home/drafts/d1.json', initialDoc],
  ]);
  return {
    read: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    readManaged: vi.fn((key: string) => {
      const document = store.get(key) ?? null;
      return Promise.resolve(document === null ? null : { document, target: TARGET });
    }),
    listManaged: vi.fn(() => Promise.resolve([])),
    write: vi.fn(() => Promise.resolve()),
    delete: vi.fn(() => Promise.resolve()),
    list: vi.fn(() => Promise.resolve([])),
    keys: vi.fn(() => Promise.resolve([...store.keys()])),
  } as unknown as IContentTransport;
}

function makeCatalogWithDrafts(options: {
  readonly draftHasSettings?: boolean;
  readonly draftSchema?: Record<string, unknown>;
} = {}): CatalogService {
  const { draftHasSettings = true, draftSchema = { type: 'object', properties: { mood: { type: 'string' } } } } = options;
  const releasedIndex = {
    version: 1,
    palettes: {
      '@mosetta/ui': { latest: '1.0.0', versions: ['1.0.0'] },
    },
  };
  const releasedManifest = {
    version: 1,
    pkg: '@mosetta/ui',
    release: '1.0.0',
    entities: [
      { id: '@mosetta/ui@1.0.0/Page/component', reference: { namespace: '@mosetta/ui', name: 'Page', version: '1.0.0', type: 'component' }, isRoot: true, assets: [], dependencies: [] },
    ],
  };
  const draftPool = {
    drafts: [
      { id: 'agent-gleb-v1', channel: 'agent-gleb', revision: 1, version: '0.0.1', at: '2026-12-19T12:00:00Z', blocks: ['runawayGleb'] },
    ],
  };
  const draftManifest = {
    version: 1,
    pkg: 'docs',
    release: '0.0.1',
    entities: [
      {
        id: 'docs@0.0.1/runawayGleb/component',
        reference: { namespace: 'docs', name: 'runawayGleb', version: '0.0.1', type: 'component' },
        hasSettings: draftHasSettings,
        assets: [],
        dependencies: [],
      },
    ],
  };

  const responses = new Map<string, unknown>([
    ['https://code.test/projects/platform/index.json', releasedIndex],
    ['https://code.test/projects/platform/@mosetta/ui@1.0.0/manifest.json', releasedManifest],
    ['https://code.test/projects/docs/index.json', { version: 1, palettes: {} }],
    ['https://code.test/projects/docs/drafts/pool.json', draftPool],
    ['https://code.test/projects/docs/drafts/docs/agent-gleb-v1/manifest.json', draftManifest],
    ...(draftHasSettings ? [['https://code.test/projects/docs/drafts/docs/agent-gleb-v1/docs@0.0.1/runawayGleb/runawayGleb.component.json', { settings: draftSchema }] as const] : []),
  ]);

  const fakeSite: IAdminApi = {
    origin: 'https://docs.test',
    fetch: vi.fn(async () => new Response('not found', { status: 404 })),
  };
  const catalog = new CatalogService(
    [
      { key: 'platform', publicBase: 'https://code.test/projects/platform/' },
      { key: 'docs', publicBase: 'https://code.test/projects/docs/', palettes: ['docs'] },
    ],
    fakeSite,
  );
  (catalog as unknown as { fetchImpl: typeof fetch }).fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (responses.has(url)) return Response.json(responses.get(url));
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
  return catalog;
}

describe('edit_draft previewOverride persistence', () => {
  it('saves explicit previewOverride onto the draft document and clears it with null', async () => {
    const savedDocs: Record<string, unknown>[] = [];
    const mutations = {
      save: vi.fn(async ({ document }: { document: Record<string, unknown> }) => {
        savedDocs.push(document);
        return { ok: true as const, value: {} };
      }),
    } as unknown as IContentMutationPort;

    const baseDoc = { id: 'root', reference: '@mosetta/ui@1.0.0/Page/component', pattern: '/', settings: {}, children: [], seq: 1 };
    const action = new ToolEditDraft(mutations, makeDraftTransport(baseDoc), makeCatalogWithDrafts());
    action.createSchema({ builder: z });

    const withOverride = await action.action({
      input: {
        target: TARGET,
        name: 'home',
        draftId: 'd1',
        seq: 1,
        previewOverride: 'docs:agent-gleb-v1',
        ops: [{ op: 'insert', parent: 'root', block: { id: 'gleb', reference: 'docs@0.0.1/runawayGleb/component', settings: {} } }],
      },
      block: null,
    });
    expect(withOverride).toMatchObject({ ok: true, seq: 2, previewOverride: 'docs:agent-gleb-v1' });
    expect(savedDocs[0].previewOverride).toBe('docs:agent-gleb-v1');

    const clearedAction = new ToolEditDraft(mutations, makeDraftTransport({ ...savedDocs[0], seq: 2 }), makeCatalogWithDrafts());
    clearedAction.createSchema({ builder: z });
    const cleared = await clearedAction.action({
      input: {
        target: TARGET,
        name: 'home',
        draftId: 'd1',
        seq: 2,
        previewOverride: null,
        ops: [{ op: 'meta', meta: { title: 'Clean' } }],
      },
      block: null,
    });
    expect(cleared).toMatchObject({ ok: true, seq: 3 });
    expect((cleared as Record<string, unknown>).previewOverride).toBeUndefined();
    expect(savedDocs[1].previewOverride).toBeUndefined();
  });

  it('automatically infers doc.previewOverride from catalog drafts when inserting an unreleased draft block', async () => {
    const savedDocs: Record<string, unknown>[] = [];
    const mutations = {
      save: vi.fn(async ({ document }: { document: Record<string, unknown> }) => {
        savedDocs.push(document);
        return { ok: true as const, value: {} };
      }),
    } as unknown as IContentMutationPort;

    const baseDoc = { id: 'root', reference: '@mosetta/ui@1.0.0/Page/component', pattern: '/', settings: {}, children: [], seq: 1 };
    const action = new ToolEditDraft(mutations, makeDraftTransport(baseDoc), makeCatalogWithDrafts());
    action.createSchema({ builder: z });

    const reply = await action.action({
      input: {
        target: TARGET,
        name: 'home',
        draftId: 'd1',
        seq: 1,
        ops: [{ op: 'insert', parent: 'root', block: { id: 'gleb', reference: 'docs@0.0.1/runawayGleb/component', settings: {} } }],
      },
      block: null,
    });
    expect(reply).toMatchObject({ ok: true, seq: 2, previewOverride: 'docs:agent-gleb-v1' });
    expect(savedDocs[0].previewOverride).toBe('docs:agent-gleb-v1');
  });

  it('publish_page clears stale doc.previewOverride once all blocks are released, but leaves it untouched while unreleased', async () => {
    const savedDocs: Record<string, unknown>[] = [];
    const mutations = {
      save: vi.fn(async ({ document }: { document: Record<string, unknown> }) => {
        savedDocs.push(document);
        return { ok: true as const, value: {} };
      }),
      publish: vi.fn(async () => ({ ok: true as const, live: 2 })),
    } as unknown as IContentMutationPort;

    const releasedDoc = {
      id: 'root',
      reference: '@mosetta/ui@1.0.0/Page/component',
      pattern: '/',
      previewOverride: 'docs:agent-gleb-v1',
      settings: {},
      children: [],
      seq: 2,
    };
    const actionReleased = new ToolPublishPage(mutations, makeDraftTransport(releasedDoc), makeCatalogWithDrafts());
    actionReleased.createSchema({ builder: z });
    const published = await actionReleased.action({ input: { target: TARGET, name: 'home', draftId: 'd1' }, block: null });
    expect(published).toMatchObject({ ok: true, live: 2 });
    expect(savedDocs).toHaveLength(1);
    expect(savedDocs[0].previewOverride).toBeUndefined();

    const unreleasedDoc = {
      ...releasedDoc,
      children: [{ id: 'gleb', reference: 'docs@0.0.1/runawayGleb/component', settings: {}, children: [] }],
    };
    const actionUnreleased = new ToolPublishPage(mutations, makeDraftTransport(unreleasedDoc), makeCatalogWithDrafts());
    actionUnreleased.createSchema({ builder: z });
    await actionUnreleased.action({ input: { target: TARGET, name: 'home', draftId: 'd1' }, block: null });
    expect(savedDocs, 'unreleased draft block must not strip previewOverride').toHaveLength(1);
  });
});

describe('describe_block on draft blocks', () => {
  it('reads settings schema of an unreleased draft block with explicit previewOverride or automatic draft pool lookup', async () => {
    const content = new ContentRepository(makeDraftTransport({}));
    const action = new ToolDescribeBlock(content, makeCatalogWithDrafts({ draftHasSettings: true }));
    action.createSchema({ builder: z });

    const explicit = await action.action({
      input: { reference: 'docs@0.0.1/runawayGleb/component', previewOverride: 'docs:agent-gleb-v1' },
      block: null,
    });
    expect(explicit).toMatchObject({
      ok: true,
      reference: 'docs@0.0.1/runawayGleb/component',
      draft: 'docs:agent-gleb-v1',
      settings: { type: 'object', properties: { mood: { type: 'string' } } },
    });

    const implicit = await action.action({
      input: { reference: 'docs/runawayGleb' },
      block: null,
    });
    expect(implicit).toMatchObject({
      ok: true,
      reference: 'docs@0.0.1/runawayGleb/component',
      draft: 'docs:agent-gleb-v1',
    });
  });

  it('returns an empty settings schema cleanly instead of NOT_FOUND when a draft block defines no settings', async () => {
    const content = new ContentRepository(makeDraftTransport({}));
    const action = new ToolDescribeBlock(content, makeCatalogWithDrafts({ draftHasSettings: false }));
    action.createSchema({ builder: z });

    const reply = await action.action({
      input: { reference: 'docs@0.0.1/runawayGleb/component', previewOverride: 'docs:agent-gleb-v1' },
      block: null,
    });
    expect(reply).toMatchObject({
      ok: true,
      reference: 'docs@0.0.1/runawayGleb/component',
      draft: 'docs:agent-gleb-v1',
      settings: { type: 'object', properties: {} },
      note: 'this draft block defines no settings',
    });
  });
});
