// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublishModal } from '../tiles/content/publishModal';
import { ProjectInfoStore } from '../tiles/workbench/projectInfo';

vi.mock('@mosetta/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mosetta/react')>()),
  useComponent: () => ({ reference: { namespace: '@mosetta/editor', name: 'pagesPanel', version: '1.0.0' } }),
  useIsPreviewMode: () => false,
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const draft = {
  kind: 'pages', name: 'about', draftId: 'draft-1',
  target: { resourceId: 'about-id', incarnation: 'first', accessVersion: 1 },
} as const;
const file = {
  reference: '/__mosetta__/media/resource/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222',
  title: 'Private photo', type: 'image/png',
};
const video = { ...file, reference: file.reference.replaceAll('2', '3'), title: 'Trailer', type: 'video/webm' };
const confirm = () => document.querySelector<HTMLButtonElement>('[data-test-id="publish-modal-confirm"]')!;
const click = async () => act(async () => confirm().click());
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  ProjectInfoStore.reset();
  vi.unstubAllGlobals();
});

async function mount(...responses: unknown[]) {
  const calls: unknown[] = [];
  const publish = vi.fn();
  const cancel = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    if (path === '/__mosetta__/project') return Response.json({ host: 'local', capabilities: { media: '/__mosetta__/media/upload' } });
    expect(path).toBe('/__mosetta__/media/approval');
    expect(init.method).toBe('POST');
    calls.push(JSON.parse(init.body as string));
    const reply = responses.shift();
    return reply instanceof Response ? reply : Response.json(reply);
  }));
  root = createRoot(document.createElement('div'));
  const render = async (error: string | null) => act(async () => {
    root.render(<PublishModal host={document} noun="page" route="/about" suggested="Update" draft={draft}
                              publishing={false} live={1} error={error} onCancel={cancel} onConfirm={publish} />);
  });
  await render(null);
  return { calls, publish, cancel, render };
}

describe('draft publication', () => {
  it('@ui:workbench.publish.media-approval shows each private file once and asks again for a changed revision', async () => {
    const { calls, publish } = await mount(
      { revision: '1', files: [file, file] },
      { revision: '2', error: 'changed', files: [video] },
      { revision: '2', files: [] },
    );
    expect(calls).toEqual([draft]);
    expect(document.body.textContent).toContain('Publish page and files?');
    expect(document.querySelectorAll('[data-test-id="publish-modal-file"]')).toHaveLength(1);
    expect(document.querySelector('img')?.getAttribute('src')).toBe(file.reference);
    await click();
    expect(publish).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('changed');
    expect(document.body.textContent).not.toContain(file.title);
    expect(document.querySelector('video')?.getAttribute('src')).toBe(video.reference);
    await click();
    expect(calls).toEqual([
      draft, { ...draft, approval: { revision: '1', references: [file.reference] } },
      { ...draft, approval: { revision: '2', references: [video.reference] } },
    ]);
    expect(publish).toHaveBeenCalledExactlyOnceWith('Update', 2);
  });

  it('keeps the draft on partial publication and retries only the files still private', async () => {
    const { calls, publish } = await mount(
      { revision: '8', files: [file, video] },
      { revision: '8', error: 'failed', files: [video], statuses: [{ ...file, published: true }, { ...video, published: false }] },
      { revision: '8', files: [] },
    );
    await click();
    expect(publish).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Private photo · Public');
    expect(document.body.textContent).toContain('Trailer · Private');
    expect(document.body.textContent?.match(/Trailer/g)).toHaveLength(1);
    await click();
    expect(calls[2]).toEqual({ ...draft, approval: { revision: '8', references: [video.reference] } });
    expect(publish).toHaveBeenCalledExactlyOnceWith('Update', 8);
  });

  it('cancels without disclosing any private files', async () => {
    const { calls, cancel, publish } = await mount({ revision: '7', files: [file] });
    await act(async () => document.querySelector<HTMLButtonElement>('[data-test-id="publish-modal-cancel"]')!.click());
    expect(cancel).toHaveBeenCalledOnce();
    expect(calls).toEqual([draft]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('publishes directly if everything is public and reloads the review on a final CAS conflict', async () => {
    const { calls, publish, render } = await mount({ revision: '9', files: [] }, { revision: '10', files: [file] });
    expect(confirm().textContent).toBe('Publish');
    await click();
    expect(calls).toEqual([draft]);
    expect(publish).toHaveBeenCalledExactlyOnceWith('Update', 9);
    await render('CONFLICT');
    expect(document.body.textContent).toContain(file.title);
    expect(confirm().textContent).toBe('Publish with files');
  });

  it('never publishes on a refused approval, including retry', async () => {
    const { publish } = await mount({ revision: '4', files: [file] }, new Response(null, { status: 403 }), { revision: '4', files: [file] });
    await click();
    expect(document.body.textContent).toContain('permission');
    expect(confirm().textContent).toBe('Check again');
    await click();
    expect(confirm().textContent).toBe('Publish with files');
    expect(publish).not.toHaveBeenCalled();
  });

  it('keeps the file status visible if page validation fails after approval', async () => {
    const { publish, render } = await mount(
      { revision: '1', files: [file] },
      { revision: '1', files: [], statuses: [{ ...file, published: true }] },
    );
    await click();
    expect(publish).toHaveBeenCalledOnce();
    await render('PUBLISH_VALIDATION');
    expect(document.body.textContent).toContain('Private photo · Public');
    expect(confirm().textContent).toBe('Publish');
    expect(document.body.textContent).toContain('PUBLISH_VALIDATION');
  });

  it('rejects malformed or unavailable plans and keeps the dialog cancellable', async () => {
    const { publish, cancel } = await mount({ revision: '0', files: [] }, new Response(null, { status: 503 }));
    expect(confirm().textContent).toBe('Check again');
    await click();
    expect(confirm().textContent).toBe('Check again');
    await act(async () => document.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })));
    expect(cancel).toHaveBeenCalledOnce();
    expect(publish).not.toHaveBeenCalled();
  });

  it('blocks implicit consent by Enter when the author is editing the title', async () => {
    const { publish, calls } = await mount({ revision: '1', files: [file] });
    await act(async () => document.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })));
    expect(calls).toEqual([draft]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('keeps offline embedded publication local', async () => {
    ProjectInfoStore.setOffline();
    const { publish } = await mount();
    await click();
    expect(fetch).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledExactlyOnceWith('Update', undefined);
  });
});
