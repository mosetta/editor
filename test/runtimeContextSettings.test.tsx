// @vitest-environment jsdom
import { act, createElement } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PROJECT_KEY,
  RuntimeContextModel,
  writeRuntimePolicy,
} from '../tiles/workbenchHome/runtimeContextModel';
import { RuntimeContextSettings } from '../tiles/workbenchHome/runtimeContextSettings';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface IRecordedCall {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
}

const PATH = '/__mosetta__/runtime-context';
let mounted: { readonly host: HTMLDivElement; readonly root: Root } | null = null;

function mount(node: ReactElement): void {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted = { host, root };
  act(() => {
    root.render(node);
  });
}

function unmount(): void {
  if (!mounted) return;
  act(() => {
    mounted!.root.unmount();
  });
  mounted.host.remove();
  mounted = null;
}

function byTestId<T extends HTMLElement = HTMLElement>(id: string, scope: ParentNode = document): T {
  const el = scope.querySelector<T>(`[data-test-id="${id}"]`);
  expect(el, `missing [data-test-id="${id}"]`).not.toBeNull();
  return el!;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function selectTarget(value: string): Promise<void> {
  await click(byTestId<HTMLButtonElement>('runtime-context-target'));
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]
    .find((el) => el.dataset.value === value);
  expect(option, `missing option ${value}`).not.toBeNull();
  await click(option!);
}

function mockFetch(
  handler: (call: IRecordedCall, init: RequestInit | undefined) => Response | Promise<Response>,
): IRecordedCall[] {
  const calls: IRecordedCall[] = [];
  vi.stubGlobal('fetch', vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    const call: IRecordedCall = { url, method, body };
    calls.push(call);
    return Promise.resolve(handler(call, init));
  }));
  return calls;
}

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('RuntimeContextModel', () => {
  it('builds fixed-path URLs and deduplicates catalog entries', () => {
    expect(RuntimeContextModel.catalogUrl(PATH)).toBe(`${PATH}?catalog=1`);
    expect(RuntimeContextModel.policyUrl(PATH, null)).toBe(PATH);
    expect(RuntimeContextModel.policyUrl(PATH, { kind: 'action', id: '@acme/blog/posts.list' })).toBe(
      `${PATH}?kind=action&id=%40acme%2Fblog%2Fposts.list`,
    );
    expect(RuntimeContextModel.parseCatalog({
      targets: [
        { kind: 'ssr', id: 'home' },
        { kind: 'ssr', id: 'home' },
        { kind: 'action', id: '@acme/blog/posts.create' },
        { kind: '', id: 'bad' },
      ],
    })).toEqual([
      { kind: 'ssr', id: 'home' },
      { kind: 'action', id: '@acme/blog/posts.create' },
    ]);
  });

  it('re-reads GET after PUT {contextPolicy:"inherit"} to resolve effective policy', async () => {
    const calls = mockFetch((call) => {
      if (call.method === 'PUT') return Response.json({ contextPolicy: 'inherit' });
      return Response.json({ contextPolicy: 'isolated', handlerPolicy: 'inherit' });
    });

    const reply = await writeRuntimePolicy(PATH, { kind: 'ssr', id: 'home' }, 'inherit');
    expect(reply).toEqual({ ok: true, value: { contextPolicy: 'isolated', handlerPolicy: 'inherit' } });
    expect(calls).toEqual([
      { url: `${PATH}?kind=ssr&id=home`, method: 'PUT', body: { contextPolicy: 'inherit' } },
      { url: `${PATH}?kind=ssr&id=home`, method: 'GET', body: null },
    ]);
  });
});

describe('RuntimeContextSettings', () => {
  it('stays collapsed by default with zero requests until expanded', () => {
    const calls = mockFetch(() => Response.json({ contextPolicy: 'isolated' }));

    mount(createElement(RuntimeContextSettings, { path: PATH }));

    expect(byTestId('runtime-context-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-test-id="runtime-context-panel"]')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('loads project default and catalog, updates project policy, and warns about shared globals', async () => {
    let projectPolicy: 'isolated' | 'reusable' = 'isolated';
    const calls = mockFetch((call) => {
      if (call.method === 'GET' && call.url === `${PATH}?catalog=1`) {
        return Response.json({ targets: [{ kind: 'ssr', id: 'home' }] });
      }
      if (call.method === 'GET' && call.url === PATH) {
        return Response.json({ contextPolicy: projectPolicy });
      }
      if (call.method === 'PUT' && call.url === PATH) {
        projectPolicy = (call.body as { contextPolicy: 'isolated' | 'reusable' }).contextPolicy;
        return Response.json({ contextPolicy: projectPolicy });
      }
      return Response.json({}, { status: 404 });
    });

    mount(createElement(RuntimeContextSettings, { path: PATH }));
    await click(byTestId('runtime-context-toggle'));

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`GET ${PATH}`, `GET ${PATH}?catalog=1`]);
    expect(document.querySelector('[data-test-id="runtime-context-policy-inherit"]')).toBeNull();
    expect(byTestId('runtime-context-policy-isolated').getAttribute('aria-selected')).toBe('true');
    expect(byTestId('runtime-context-globals-warning').getAttribute('data-tone')).toBe('ok');
    expect(byTestId('runtime-context-globals-warning').textContent).toContain('globalThis');

    await click(byTestId('runtime-context-policy-reusable'));

    expect(calls.at(-1)).toEqual({ url: PATH, method: 'PUT', body: { contextPolicy: 'reusable' } });
    expect(byTestId('runtime-context-summary-pill').textContent).toBe('Default · Reusable');
    expect(byTestId('runtime-context-effective').textContent).toContain('Reusable');
    expect(byTestId('runtime-context-globals-warning').getAttribute('data-tone')).toBe('warn');
    expect(byTestId('runtime-context-globals-warning').textContent).toContain('different visitors');

    // Collapse & re-expand reuses loaded state without re-fetching.
    const count = calls.length;
    await click(byTestId('runtime-context-toggle'));
    await click(byTestId('runtime-context-toggle'));
    expect(calls.length).toBe(count);
  });

  it('reads/writes SSR and ServerAction targets and re-reads GET after PUT inherit', async () => {
    const projectDefault: 'isolated' | 'reusable' = 'isolated';
    const overrides = new Map<string, 'isolated' | 'reusable'>([['action:@acme/blog/posts.create', 'reusable']]);

    const calls = mockFetch((call) => {
      if (call.url === `${PATH}?catalog=1`) {
        return Response.json({
          targets: [
            { kind: 'ssr', id: 'home' },
            { kind: 'action', id: '@acme/blog/posts.create' },
          ],
        });
      }
      if (call.url === PATH && call.method === 'GET') return Response.json({ contextPolicy: projectDefault });
      const parsed = new URL(call.url, 'https://site.invalid');
      const kind = parsed.searchParams.get('kind');
      const id = parsed.searchParams.get('id');
      if (kind && id) {
        const key = `${kind}:${id}`;
        if (call.method === 'GET') {
          const own = overrides.get(key);
          return Response.json({ contextPolicy: own ?? projectDefault, handlerPolicy: own ?? 'inherit' });
        }
        if (call.method === 'PUT') {
          const chosen = (call.body as { contextPolicy: 'inherit' | 'isolated' | 'reusable' }).contextPolicy;
          if (chosen === 'inherit') overrides.delete(key);
          else overrides.set(key, chosen);
          return Response.json({ contextPolicy: chosen });
        }
      }
      return Response.json({}, { status: 404 });
    });

    mount(createElement(RuntimeContextSettings, { path: PATH }));
    await click(byTestId('runtime-context-toggle'));

    // SSR target starts at inherit -> effective Isolated.
    await selectTarget(RuntimeContextModel.encodeKey({ kind: 'ssr', id: 'home' }));
    expect(calls.at(-1)).toEqual({ url: `${PATH}?kind=ssr&id=home`, method: 'GET', body: null });
    expect(byTestId('runtime-context-policy-inherit').getAttribute('aria-selected')).toBe('true');
    expect(byTestId('runtime-context-inherited-note').textContent).toContain('Inherited');

    // Override SSR target to reusable.
    await click(byTestId('runtime-context-policy-reusable'));
    expect(calls.at(-1)).toEqual({ url: `${PATH}?kind=ssr&id=home`, method: 'PUT', body: { contextPolicy: 'reusable' } });
    expect(byTestId('runtime-context-globals-warning').getAttribute('data-tone')).toBe('warn');

    // Switch to ServerAction target (currently reusable) and reset to inherit -> PUT + follow-up GET.
    await selectTarget(RuntimeContextModel.encodeKey({ kind: 'action', id: '@acme/blog/posts.create' }));
    const actionUrl = `${PATH}?kind=action&id=%40acme%2Fblog%2Fposts.create`;
    expect(byTestId('runtime-context-policy-reusable').getAttribute('aria-selected')).toBe('true');

    await click(byTestId('runtime-context-policy-inherit'));
    expect(calls.slice(-2)).toEqual([
      { url: actionUrl, method: 'PUT', body: { contextPolicy: 'inherit' } },
      { url: actionUrl, method: 'GET', body: null },
    ]);
    expect(byTestId('runtime-context-policy-inherit').getAttribute('aria-selected')).toBe('true');
    expect(byTestId('runtime-context-effective').textContent).toContain('Isolated');
    expect(byTestId('runtime-context-globals-warning').getAttribute('data-tone')).toBe('ok');

    // Switch back to Project default (Inherit disappears).
    await selectTarget(PROJECT_KEY);
    expect(calls.at(-1)).toEqual({ url: PATH, method: 'GET', body: null });
    expect(document.querySelector('[data-test-id="runtime-context-policy-inherit"]')).toBeNull();
  });

  it('discards stale target responses when switching targets rapidly', async () => {
    let resolveSlow: ((res: Response) => void) | null = null;
    mockFetch((call) => {
      if (call.url === `${PATH}?catalog=1`) {
        return Response.json({ targets: [{ kind: 'ssr', id: 'slow' }, { kind: 'ssr', id: 'fast' }] });
      }
      if (call.url === PATH) return Response.json({ contextPolicy: 'isolated' });
      if (call.url === `${PATH}?kind=ssr&id=slow`) {
        return new Promise<Response>((resolve) => {
          resolveSlow = resolve;
        });
      }
      return Response.json({ contextPolicy: 'reusable', handlerPolicy: 'reusable' });
    });

    mount(createElement(RuntimeContextSettings, { path: PATH }));
    await click(byTestId('runtime-context-toggle'));

    await selectTarget(RuntimeContextModel.encodeKey({ kind: 'ssr', id: 'slow' }));
    await selectTarget(RuntimeContextModel.encodeKey({ kind: 'ssr', id: 'fast' }));
    expect(byTestId('runtime-context-policy-reusable').getAttribute('aria-selected')).toBe('true');

    resolveSlow!(Response.json({ contextPolicy: 'isolated', handlerPolicy: 'isolated' }));
    await flush();
    expect(byTestId('runtime-context-policy-reusable').getAttribute('aria-selected')).toBe('true');
  });

  it('handles 403 owner-only, 501 unsupported, catalog errors, and PUT failures with traceId', async () => {
    // 403 OWNER_ONLY
    mockFetch(() => Response.json({ error: { code: 'OWNER_ONLY' } }, { status: 403 }));
    mount(createElement(RuntimeContextSettings, { path: PATH }));
    await click(byTestId('runtime-context-toggle'));
    expect(byTestId('runtime-context-notice').getAttribute('data-failure-kind')).toBe('owner-only');
    expect(document.querySelector('[data-test-id="runtime-context-policy"]')).toBeNull();
    unmount();

    // 501 CONTEXT_POLICY_UNSUPPORTED
    mockFetch(() => Response.json({ error: { code: 'CONTEXT_POLICY_UNSUPPORTED' } }, { status: 501 }));
    mount(createElement(RuntimeContextSettings, { path: PATH }));
    await click(byTestId('runtime-context-toggle'));
    expect(byTestId('runtime-context-notice').getAttribute('data-failure-kind')).toBe('unsupported');
    unmount();

    // Catalog failure degrades cleanly; failed PUT keeps prior policy and renders traceId.
    let catalogFails = true;
    mockFetch((call) => {
      if (call.url === `${PATH}?catalog=1`) {
        return catalogFails
          ? Response.json({ error: { code: 'CONTEXT_POLICY_UNAVAILABLE' } }, { status: 503 })
          : Response.json({ targets: [{ kind: 'ssr', id: 'home' }] });
      }
      if (call.method === 'GET') return Response.json({ contextPolicy: 'isolated' });
      return Response.json(
        { error: { code: 'CONTEXT_POLICY_UNAVAILABLE', message: 'Storage busy' } },
        { status: 503, headers: { 'x-mosetta-trace-id': 'tr-ctx-42' } },
      );
    });

    mount(createElement(RuntimeContextSettings, { path: PATH }));
    await click(byTestId('runtime-context-toggle'));
    expect(byTestId('runtime-context-policy-isolated').getAttribute('aria-selected')).toBe('true');
    expect(byTestId('runtime-context-catalog-error').textContent).toContain('Handler list unavailable');

    catalogFails = false;
    await click(byTestId('runtime-context-catalog-retry'));
    expect(document.querySelector('[data-test-id="runtime-context-catalog-error"]')).toBeNull();

    await click(byTestId('runtime-context-policy-reusable'));
    expect(byTestId('runtime-context-policy-isolated').getAttribute('aria-selected')).toBe('true');
    expect(byTestId('runtime-context-save-error').textContent).toContain('Storage busy');
    expect(byTestId('runtime-context-save-error').textContent).toContain('tr-ctx-42');
  });
});
