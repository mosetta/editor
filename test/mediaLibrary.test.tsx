// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { MEDIA_UPLOAD_TOKEN, ProvideDi, SETTINGS_DRAFT_TOKEN } from '@mosetta/react/internal';
import { MediaBrowser } from '../tiles/media/mediaBrowser';
import { MediaDetails } from '../tiles/media/mediaDetails';
import type { IMediaItem } from '../tiles/media/mediaModel';
import { MediaCatalog } from '../tiles/media/mediaModel';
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
  reference: '/__mosetta__/media/resource/private/first', type: 'image/png', size: 12505, sha256: 'digest',
  originalName: 'new-photo.png', createdAt: 1766304000000, title: 'Mountain view',
  description: 'Sunrise from the trail', published: false, historical: false, inUse: true,
  usages: [
    { kind: 'pages', key: 'first', scopeId: 'common', draftId: 'draft1', draft: true, published: false },
    { kind: 'pages', key: 'second', scopeId: 'site', draftId: 'draft2', draft: true, published: false },
  ],
};
const published: IMediaItem = {
  ...picture, resourceId: 'public', reference: '/__mosetta__/media/resource/public/first',
  title: 'Beach', originalName: 'waves.jpg', description: 'Sea', published: true, usages: [], inUse: false,
};
const video = { ...published, resourceId: 'video', reference: '/__mosetta__/media/resource/video/first', type: 'video/mp4' };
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

function setup(items: readonly IMediaItem[], change = () => Response.json({ ok: true })) {
  const calls: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    expect(path).toBe('/__mosetta__/media/library');
    const request = JSON.parse(String(init.body));
    calls.push(request);
    return request.action === 'list' ? Response.json({ items }) : change();
  }));
  root = createRoot(document.body.appendChild(document.createElement('div')));
  return calls;
}

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('Project media', () => {
  it('resolves a managed library and its file detail without a shallow list transition', () => {
    const { view, base } = WorkbenchAddress.shellLocation('/workbench/media', '/workbench/media', new URLSearchParams());
    expect(view).toEqual({ view: 'media' });
    expect(WorkbenchNavPolicy.canUseShallow('/workbench/{kind}', { view: 'list', kind: 'pages' }, view)).toBe(false);
    expect(WorkbenchAddress.parseWorkbenchPath('/workbench/media/private', base, new URLSearchParams()))
      .toEqual({ view: 'media', resourceId: 'private' });
  });

  it('@ui:workbench.media.search finds an image from its original name, title or description and links both pages', async () => {
    const calls = setup([published, picture]);
    await act(async () => root.render(<MediaBrowser href={(id) => `/workbench/media/${id}`} />));
    expect(all('media-item')).toHaveLength(2);
    for (const term of ['NEW-photo', 'mountain', 'trail']) {
      await type('media-search', term);
      expect(all('media-item')).toHaveLength(1);
      expect(get('media-item').getAttribute('href')).toBe('/workbench/media/private');
    }
    await click('media-unused');
    expect(all('media-item')).toHaveLength(0);
    expect(calls).toEqual([{ action: 'list' }]);
    await act(async () => root.render(<MediaDetails resourceId="private" />));
    expect(all('media-usage').map((link) => link.getAttribute('href'))).toEqual([
      '/workbench/pages/first?draft=draft1', '/workbench/pages/second?draft=draft2&scope=site',
    ]);
    expect(get('media-delete').disabled).toBe(true);
    await type('media-title', 'New title');
    await click('media-save');
    expect(calls.at(-1)).toEqual({ action: 'edit', resourceId: 'private', incarnation: 'first',
      metadata: { title: 'New title', description: picture.description } });
    expect(document.querySelector('img')?.getAttribute('src')).toBe(picture.reference);
  });

  it('combines type and visibility filters and never counts a hidden dependency as unused', () => {
    const items = [published, picture, video, { ...picture, usages: [] }];
    expect(MediaCatalog.filter(items, { query: '', kind: 'video', publication: 'published', unused: false })).toEqual([video]);
    expect(MediaCatalog.filter(items, { query: '', kind: 'image', publication: 'private', unused: true })).toEqual([]);
  });

  it('@ui:workbench.media.protection warns for historical or public files and blocks deletion on a newer reference', async () => {
    const usage = { ...picture.usages[0], kind: 'prefabs', key: 'banner', published: true };
    const calls = setup([published], () => Response.json({
      error: { code: 'MEDIA_IN_USE', message: 'File is in use' }, usages: [usage],
    }, { status: 409 }));
    expect(MediaCatalog.deleteWarning({ ...picture, historical: true })).toContain('older revision');
    await act(async () => root.render(<MediaDetails resourceId="public" />));
    await click('media-delete');
    expect(get('media-delete-dialog').textContent).toContain('CDN links');
    await click('media-delete-dialog-confirm');
    expect(calls.at(-1)).toEqual({ action: 'delete', resourceId: 'public', incarnation: 'first' });
    expect(get('media-delete').disabled).toBe(true);
    expect(get('media-usage').textContent).toContain('Published and draft');
    expect(get('media-usage').getAttribute('href')).toBe('/workbench/prefabs/banner?draft=draft1');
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
    expect(get('media-file').getAttribute('accept')).toContain('image/');
    await click('media-item');
    expect(update).toHaveBeenCalledWith({ poster: picture.reference });
    await click('media-pick-src');
    expect(document.querySelector('video')).toBeTruthy();
    await click('media-item');
    expect(update).toHaveBeenCalledWith({ src: video.reference });
    expect(upload).not.toHaveBeenCalled();
    expect(calls).toEqual([{ action: 'list' }, { action: 'list' }]);
  });
});
