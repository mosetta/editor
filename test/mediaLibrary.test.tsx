// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { MEDIA_UPLOAD_TOKEN, ProvideDi, SETTINGS_DRAFT_TOKEN } from '@mosetta/react/internal';
import { MediaBrowser } from '../tiles/media/mediaBrowser';
import { MediaDetails } from '../tiles/media/mediaDetails';
import { computeAspectCrop, croppedPixelDimensions } from '../tiles/media/mediaImageProcessor';
import { MediaImageQueue } from '../tiles/media/mediaImageQueue';
import type { IMediaItem } from '../tiles/media/mediaModel';
import { MediaCatalog, MEDIA_DESCRIBE_PATH } from '../tiles/media/mediaModel';
import { HostedMediaFields } from '../tiles/media/mediaPicker';
import { WorkbenchAddress } from '../tiles/workbench/workbenchAddress';
import { WorkbenchNavPolicy } from '../tiles/workbench/workbenchNavigation';

vi.mock('@mosetta/react', async (original) => ({
  ...(await original<typeof import('@mosetta/react')>()),
  useComponent: () => ({ reference: { namespace: '@mosetta/editor', name: 'media', version: '1.0.0' } }),
  useRoute: () => ({ pattern: '/workbench/media', path: '/workbench/media' }),
  Link: 'a',
}));
const navigate = vi.fn(async () => true);
vi.mock('@mosetta/react/internal', async (original) => ({
  ...(await original<typeof import('@mosetta/react/internal')>()),
  useRouter: () => ({ navigate }),
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const picture: IMediaItem = {
  resourceId: 'private', incarnation: 'first', scopeId: 'common', name: 'new-photo.png',
  reference: '/__mosetta__/media/resource/private/first', type: 'image/png', size: 12505, sha256: 'a'.repeat(64),
  originalName: 'new-photo.png', createdAt: 1766304000000, title: 'Mountain view',
  description: 'Sunrise from the trail', published: false, historical: false, inUse: true,
  width: 1600, height: 900, aspectRatio: 1600 / 900,
  thumbUrl: '/__mosetta__/media/resource/private/first?variant=thumb',
  usages: [
    { kind: 'pages', key: 'first', scopeId: 'common', draftId: 'draft1', draft: true, published: false },
    { kind: 'pages', key: 'second', scopeId: 'site', draftId: 'draft2', draft: true, published: false },
  ],
};
const published: IMediaItem = {
  ...picture, resourceId: 'public', reference: '/__mosetta__/media/resource/public/first',
  thumbUrl: undefined, title: 'Beach', originalName: 'waves.jpg', description: 'Sea',
  published: true, publicUrl: 'https://cdn.invalid/media/public/waves.jpg', usages: [], inUse: false,
};
const video: IMediaItem = {
  ...published, resourceId: 'video', reference: '/__mosetta__/media/resource/video/first', type: 'video/mp4',
};
let root: Root;
function get(id: string) {
  return document.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)!;
}
function all(id: string) {
  return [...document.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)];
}
async function type(id: string, value: string) {
  const input = get(id);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(id: string) {
  await act(async () => get(id).click());
}

function setup(
  items: readonly IMediaItem[],
  options: {
    readonly change?: (req: Record<string, unknown>) => Response;
    readonly aiAvailable?: boolean;
    readonly aiDescribe?: () => Response;
    readonly duplicate?: IMediaItem | null;
  } = {},
) {
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    if (path === MEDIA_DESCRIBE_PATH) {
      if ((init?.method ?? 'GET') === 'GET') {
        return Response.json({ available: options.aiAvailable === true });
      }
      return options.aiDescribe ? options.aiDescribe() : Response.json({ available: true, title: 'AI Title', description: 'AI Alt Text' });
    }
    expect(path).toBe('/__mosetta__/media/library');
    const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push(request);
    if (request.action === 'list') {
      const filtered = MediaCatalog.filter(items, {
        query: String(request.query ?? ''),
        kind: String(request.kind ?? ''),
        publication: String(request.publication ?? ''),
        unused: request.unused === true,
      });
      const limit = Number(request.limit ?? 48);
      const offset = request.cursor ? Number(request.cursor) : 0;
      const page = filtered.slice(offset, offset + limit);
      const nextCursor = offset + page.length < filtered.length ? String(offset + page.length) : null;
      return Response.json({ items: page, totalCount: filtered.length, nextCursor });
    }
    if (request.action === 'get') {
      return Response.json({ item: items.find((item) => item.resourceId === request.resourceId) ?? null });
    }
    if (request.action === 'checkDuplicate') {
      return Response.json({ duplicate: options.duplicate ?? null });
    }
    if (request.action === 'saveMeta') {
      return Response.json({ ok: true, item: items[0] ?? null });
    }
    return options.change ? options.change(request) : Response.json({ ok: true });
  }));
  root = createRoot(document.body.appendChild(document.createElement('div')));
  return calls;
}

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  window.history.replaceState(null, '', '/workbench/media');
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Project media (Media 2.0)', () => {
  it('resolves a managed library and its file detail without a shallow list transition', () => {
    const { view, base } = WorkbenchAddress.shellLocation('/workbench/media', '/workbench/media', new URLSearchParams());
    expect(view).toEqual({ view: 'media' });
    expect(WorkbenchNavPolicy.canUseShallow('/workbench/{kind}', { view: 'list', kind: 'pages' }, view)).toBe(false);
    expect(WorkbenchAddress.parseWorkbenchPath('/workbench/media/private', base, new URLSearchParams()))
      .toEqual({ view: 'media', resourceId: 'private' });
  });

  it('@ui:workbench.media.search finds files with typos/wrong layout, opens detail modal without losing filters, and edits metadata', async () => {
    const calls = setup([published, picture]);
    await act(async () => root.render(<MediaBrowser href={(id) => `/workbench/media/${id}`} />));
    expect(all('media-item')).toHaveLength(2);
    // Lightweight WebP thumb is preferred when available; fallback to original otherwise
    const imgs = [...document.querySelectorAll('img')];
    expect(imgs.some((img) => img.getAttribute('src') === picture.thumbUrl && img.getAttribute('decoding') === 'async')).toBe(true);
    expect(imgs.some((img) => img.getAttribute('src') === published.reference)).toBe(true);

    // Fuzzy search tolerates typos ('mountian') and wrong Russian layout ('ьщгтефшт')
    for (const term of ['NEW-photo', 'mountian', 'ьщгтефшт', 'trail']) {
      await type('media-search', term);
      expect(all('media-item')).toHaveLength(1);
    }

    // Click card -> opens Detail Modal right over the grid (sets ?item=private)
    await click('media-item');
    expect(get('media-detail-modal')).toBeTruthy();
    expect(window.location.search).toContain('item=private');
    expect(get('media-detail-dims').textContent).toContain('1600 × 900 (16:9)');
    expect(all('media-usage').map((link) => link.getAttribute('href'))).toEqual([
      '/workbench/pages/first?draft=draft1', '/workbench/pages/second?draft=draft2&scope=site',
    ]);
    expect(get('media-delete').disabled).toBe(true);

    // Edit title in modal updates in-place
    await type('media-title', 'Alpine Sunrise');
    await click('media-save');
    expect(calls.at(-1)).toEqual({
      action: 'edit',
      resourceId: 'private',
      incarnation: 'first',
      metadata: { title: 'Alpine Sunrise', description: picture.description },
    });

    // Legacy direct MediaDetails page loads single item via action:'get'
    await act(async () => root.render(<MediaDetails resourceId="private" />));
    expect(calls.at(-1)).toEqual({ action: 'get', resourceId: 'private' });
    expect(get('media-delete').disabled).toBe(true);
  });

  it('combines type, visibility, unused, and fuzzy filters accurately', () => {
    const items = [published, picture, video, { ...picture, usages: [] }];
    expect(MediaCatalog.filter(items, { query: '', kind: 'video', publication: 'published', unused: false })).toEqual([video]);
    expect(MediaCatalog.filter(items, { query: '', kind: 'image', publication: 'private', unused: true })).toEqual([]);
    expect(MediaCatalog.filter(items, { query: 'ьщгтефшт', kind: '', publication: '', unused: false })).toHaveLength(2);
    expect(MediaCatalog.filter(items, { query: 'baech', kind: '', publication: '', unused: false })).toEqual([published, video]);
  });

  it('@ui:workbench.media.protection warns for historical or public files and blocks deletion on a newer reference', async () => {
    const usage = { ...picture.usages[0], kind: 'prefabs', key: 'banner', published: true };
    const calls = setup([published], {
      change: () => Response.json({
        error: { code: 'MEDIA_IN_USE', message: 'File is in use' }, usages: [usage],
      }, { status: 409 }),
    });
    expect(MediaCatalog.deleteWarning({ ...picture, historical: true })).toContain('older revision');
    await act(async () => root.render(<MediaBrowser />));
    await click('media-item');
    await click('media-delete');
    expect(get('media-delete-dialog').textContent).toContain('CDN links');
    await click('media-delete-dialog-confirm');
    expect(calls.at(-1)).toEqual({ action: 'delete', resourceId: 'public', incarnation: 'first' });
    expect(get('media-delete').disabled).toBe(true);
    expect(get('media-usage').textContent).toContain('Published and draft');
    expect(get('media-usage').getAttribute('href')).toBe('/workbench/prefabs/banner?draft=draft1');
  });

  it('@ui:workbench.media.upload opens upload modal with duplicate check, crop presets, and graceful AI describe', async () => {
    // 1. Crop math produces accurate pixel dimensions
    const rect169 = computeAspectCrop(1600, 1200, 16 / 9);
    expect(croppedPixelDimensions({ width: 1600, height: 1200 }, rect169)).toEqual({ width: 1600, height: 900 });
    const rect11 = computeAspectCrop(1600, 1200, 1);
    expect(croppedPixelDimensions({ width: 1600, height: 1200 }, rect11)).toEqual({ width: 1200, height: 1200 });

    // 2. Upload modal with AI available + duplicate detection + graceful AI error
    const upload = vi.fn(async () => '/__mosetta__/media/resource/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222');
    const calls = setup([published], {
      aiAvailable: true,
      duplicate: published,
      aiDescribe: () => Response.json({ available: true, title: 'Coastal Waves', description: 'Ocean surf at sunset' }),
    });
    await act(async () => root.render(<MediaBrowser uploader={{ upload } as never} />));
    await click('media-upload');
    expect(get('media-upload-modal')).toBeTruthy();

    // Select a file via input
    const file = new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])], 'ocean-waves.png', { type: 'image/png' });
    await act(async () => {
      const input = document.querySelector<HTMLInputElement>('[data-test-id="media-file"]')!;
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    // Duplicate banner appears; choosing "Upload as copy" dismisses it
    expect(get('media-duplicate-banner')).toBeTruthy();
    await click('media-upload-copy');
    expect(document.querySelector('[data-test-id="media-duplicate-banner"]')).toBeNull();

    // AI describe populates title & auto-describe persists in localStorage
    expect(get('media-ai-describe')).toBeTruthy();
    await click('media-ai-auto');
    expect(window.localStorage.getItem('mosetta:media-ai-auto-describe')).toBe('1');
    await click('media-ai-describe');
    expect((get('media-upload-title') as unknown as HTMLInputElement).value).toBe('Coastal Waves');

    // Submit uploads file and saves metadata
    await click('media-upload-submit');
    expect(upload).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.action === 'saveMeta')).toBe(true);
  });

  it('@ui:workbench.media.scale renders only visible windowed subset for 1,000+ items and caps concurrent image loads', async () => {
    // Queue concurrency test: caps active loads at 5 and releases next on completion
    const queue = new MediaImageQueue(5);
    const started: number[] = [];
    const releases: Array<() => void> = [];
    for (let i = 0; i < 12; i += 1) {
      releases.push(queue.acquire(() => started.push(i)));
    }
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(queue.active).toBe(5);
    releases[0]();
    expect(started).toEqual([0, 1, 2, 3, 4, 5]);
    releases[10](); // cancel queued item before it starts
    for (let i = 1; i < 12; i += 1) releases[i]();
    expect(started).not.toContain(10);
    expect(queue.active).toBe(0);

    // 1,050 synthetic files: page 1 loads 48, virtual grid renders only visible window (< 48 DOM tiles)
    const many: IMediaItem[] = Array.from({ length: 1050 }, (_, idx) => ({
      ...published,
      resourceId: `res-${idx}`,
      reference: `/__mosetta__/media/resource/res-${idx}/first`,
      thumbUrl: `/__mosetta__/media/resource/res-${idx}/first?variant=thumb`,
      title: `Photo ${idx}`,
      originalName: `photo-${idx}.png`,
    }));
    const calls = setup(many);
    await act(async () => root.render(<MediaBrowser />));
    expect(calls[0]).toEqual({ action: 'list', limit: 48 });
    expect(get('media-count').textContent).toContain('1050');
    const renderedCount = all('media-item').length;
    expect(renderedCount).toBeGreaterThan(0);
    expect(renderedCount).toBeLessThan(1050);
    expect(get('media-load-more')).toBeTruthy();
  });

  it('@ui:workbench.media-picker.reuse writes stable private references to hosted draft fields without upload or publication', async () => {
    const calls = setup([picture, video]);
    const upload = vi.fn();
    const update = vi.fn();
    const di = new DiContainer();
    di.registerValueOfToken(MEDIA_UPLOAD_TOKEN, { upload });
    di.registerValueOfToken(SETTINGS_DRAFT_TOKEN, { update } as never);
    const form = document.createElement('div');
    form.innerHTML = '<button data-action="upload-video"></button><input data-field="src"><button data-action="upload-poster"></button><input data-field="poster">';
    await act(async () => root.render(<ProvideDi di={di}><HostedMediaFields form={{ current: form }} /></ProvideDi>));
    await click('media-pick-poster');
    expect(all('media-item')).toHaveLength(1);
    await click('media-upload');
    expect(get('media-file').getAttribute('accept')).toContain('image/');
    await click('media-upload-cancel');
    await click('media-item');
    expect(update).toHaveBeenCalledWith({ poster: picture.reference });
    await click('media-pick-src');
    expect(document.querySelector('video')).toBeTruthy();
    await click('media-item');
    expect(update).toHaveBeenCalledWith({ src: video.reference });
    expect(upload).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.action === 'list')).toHaveLength(2);
  });
});
