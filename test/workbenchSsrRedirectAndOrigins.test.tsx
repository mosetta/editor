// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiContainer, DI_CONTAINER_TOKEN } from '@mosetta/di';
import { ProvideDi, ProvideDiScope } from '@mosetta/react/internal';
import { createAppContainer } from '@mosetta/runtime/client';
import { WorkbenchBlock } from '../tiles/workbench/workbench.component';
import {
  WORKBENCH_HTTP_RESPONSE_TOKEN,
  evaluateWorkbenchSsrGate,
} from '../tiles/workbench/workbenchHttpResponse';
import type { IHttpResponseControl, ISsrWorkbenchChannel } from '../tiles/workbench/workbenchHttpResponse';
import { RedirectOriginsSection } from '../tiles/domains/redirectOriginsSection';
import { normalizeRedirectOriginRule, REDIRECT_ORIGINS_PATH } from '../tiles/domains/redirectOriginsClient';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function renderWorkbenchSsr(options: {
  readonly path: string;
  readonly search?: Readonly<Record<string, string>>;
  readonly channel: ISsrWorkbenchChannel;
}): { readonly html: string; readonly redirects: Array<{ location: string; status?: number }>; readonly statuses: number[] } {
  const redirects: Array<{ location: string; status?: number }> = [];
  const statuses: number[] = [];
  const control: IHttpResponseControl = {
    redirect(location, status) {
      redirects.push({ location, status });
    },
    setStatus(status) {
      statuses.push(status);
    },
  };
  const di = createAppContainer({
    moduleTreeNode: {
      id: 'workbench',
      reference: '@mosetta/editor@0.0.190/page',
      children: [],
      route: {
        pattern: '/workbench/{...rest}',
        path: options.path,
        params: {},
        query: {},
        search: options.search ?? {},
      },
    } as never,
    ssrChannel: {
      addToHead: () => undefined,
      beginAction: () => undefined,
      completeAction: () => undefined,
      redirect: (location: string, status?: number) => control.redirect(location, status as never),
      setStatus: (status: number) => control.setStatus(status),
      ...options.channel,
    } as never,
  });

  const html = renderToStaticMarkup(
    createElement(
      ProvideDi,
      { di },
      createElement(
        ProvideDiScope,
        { scope: di.globalScope },
        createElement(WorkbenchBlock),
      ),
    ),
  );
  return { html, redirects, statuses };
}

describe('PM-0135 editor tile privacy and SSR page config', () => {
  it('marks every tile component side in tiles/*/*.component.tsx with private: true', () => {
    const tilesDir = path.join(REPO_ROOT, 'tiles');
    const missing: string[] = [];
    let count = 0;
    for (const dir of fs.readdirSync(tilesDir, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const fullDir = path.join(tilesDir, dir.name);
      for (const file of fs.readdirSync(fullDir)) {
        if (!file.endsWith('.component.tsx')) continue;
        count++;
        const source = fs.readFileSync(path.join(fullDir, file), 'utf8');
        if (!/\bprivate\s*:\s*true\b/.test(source)) {
          missing.push(`${dir.name}/${file}`);
        }
      }
    }
    expect(count).toBeGreaterThanOrEqual(23);
    expect(missing).toEqual([]);
  });

  it('enables ssr: true on every managed workbench page in site-pages.json', () => {
    const pages = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'site-pages.json'), 'utf8')) as {
      entries: Array<{ name: string; document: { ssr?: unknown } }>;
    };
    expect(pages.entries.length).toBeGreaterThan(0);
    for (const entry of pages.entries) {
      expect(entry.document.ssr, `${entry.name} should enable ssr: true`).toBe(true);
    }
  });
});

describe('WorkbenchBlock SSR redirect & access gate via HTTP_RESPONSE_TOKEN', () => {
  it('redirects unauthenticated visitors during SSR with 302 to /__mosetta__/identity/start?return=...', () => {
    const result = renderWorkbenchSsr({
      path: '/workbench/pages',
      search: { tab: 'drafts' },
      channel: {
        requestOrigin: 'https://acme.mosetta.dev',
        canonicalOrigin: 'https://acme.mosetta.dev',
        authConfigured: true,
        caller: null,
      },
    });
    expect(result.redirects).toEqual([
      { location: '/__mosetta__/identity/start?return=%2Fworkbench%2Fpages%3Ftab%3Ddrafts', status: 302 },
    ]);
    expect(result.statuses).toEqual([]);
    expect(result.html).toBe('');
  });

  it('redirects custom domain workbench requests during SSR to canonicalOrigin with 302', () => {
    const result = renderWorkbenchSsr({
      path: '/workbench/domains',
      search: {},
      channel: {
        requestOrigin: 'https://shop.example.com',
        canonicalOrigin: 'https://acme.mosetta.dev',
        authConfigured: true,
        caller: null,
      },
    });
    expect(result.redirects).toEqual([
      { location: 'https://acme.mosetta.dev/workbench/domains', status: 302 },
    ]);
    expect(result.html).toBe('');
  });

  it('sets HTTP 403 and renders forbidden message when authenticated user has zero project allowances', () => {
    const result = renderWorkbenchSsr({
      path: '/workbench',
      channel: {
        requestOrigin: 'https://acme.mosetta.dev',
        canonicalOrigin: 'https://acme.mosetta.dev',
        authConfigured: true,
        caller: { id: 'usr_1', login: 'outsider', may: [] },
      },
    });
    expect(result.redirects).toEqual([]);
    expect(result.statuses).toEqual([403]);
    expect(result.html).toContain('Access denied');
  });

  it('allows authorized editors and local dev mode (authConfigured: false) without redirect', () => {
    const authorized = renderWorkbenchSsr({
      path: '/workbench',
      channel: {
        requestOrigin: 'https://acme.mosetta.dev',
        canonicalOrigin: 'https://acme.mosetta.dev',
        authConfigured: true,
        caller: { id: 'usr_1', login: 'editor', may: [{ projectId: 'p1', permission: 'content.read', scopeId: 'common' }] },
      },
    });
    expect(authorized.redirects).toEqual([]);
    expect(authorized.statuses).toEqual([]);

    const devMode = evaluateWorkbenchSsrGate({
      channel: { requestOrigin: 'http://localhost:4123', authConfigured: false, caller: null },
      returnPath: '/workbench',
    });
    expect(devMode).toEqual({ action: 'allow' });
  });
});

describe('Allowed redirect origins UI (owner manage vs member read-only)', () => {
  const containers: HTMLElement[] = [];

  afterEach(() => {
    for (const el of containers) el.remove();
    containers.length = 0;
  });

  function mount(node: ReturnType<typeof createElement>): { container: HTMLElement; unmount: () => Promise<void> } {
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    act(() => {
      root.render(node);
    });
    return {
      container,
      unmount: async () => {
        await act(async () => {
          root.unmount();
        });
      },
    };
  }

  it('validates exact HTTPS origins and safe subdomain wildcards', () => {
    expect(normalizeRedirectOriginRule('HTTPS://Login.Example.com')).toBe('https://login.example.com');
    expect(normalizeRedirectOriginRule('https://*.clerk.accounts.dev')).toBe('https://*.clerk.accounts.dev');
    expect(normalizeRedirectOriginRule('http://login.example.com')).toBeNull();
    expect(normalizeRedirectOriginRule('https://*.com')).toBeNull();
    expect(normalizeRedirectOriginRule('https://login.example.com/path')).toBeNull();
    expect(normalizeRedirectOriginRule('javascript:alert(1)')).toBeNull();
  });

  it('lets project owners add and remove allowed redirect origins via modal and confirm dialog', async () => {
    let stored = ['https://login.mycompany.com'];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      expect(url).toBe(REDIRECT_ORIGINS_PATH);
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { origins: string[] };
        stored = [...body.origins].sort();
      }
      return new Response(JSON.stringify({ origins: stored, canManage: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const { container, unmount } = mount(createElement(RedirectOriginsSection, { fetchImpl: fetchMock as unknown as typeof fetch }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-test-id="redirect-origins-table"]')?.textContent).toContain('https://login.mycompany.com');
    const addBtn = container.querySelector<HTMLButtonElement>('[data-test-id="workbench-redirect-origin-add-open"]');
    expect(addBtn).not.toBeNull();

    await act(async () => {
      addBtn!.click();
    });

    const input = document.body.querySelector<HTMLInputElement>('[data-test-id="workbench-redirect-origin-input"]');
    const form = input!.closest('form')!;
    expect(input).not.toBeNull();

    // Invalid input shows client validation alert without hitting network
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input!, 'http://evil.example');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.querySelector('[data-test-id="workbench-redirect-origin-validation"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Valid wildcard origin persists via PUT
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input!, 'https://*.clerk.accounts.dev');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(stored).toEqual(['https://*.clerk.accounts.dev', 'https://login.mycompany.com']);
    expect(container.querySelector('[data-test-id="redirect-origins-table"]')?.textContent).toContain('https://*.clerk.accounts.dev');
    expect(container.querySelector('[data-test-id="redirect-origins-table"]')?.textContent).toContain('Wildcard');

    // Remove via ConfirmDialog
    const removeButtons = container.querySelectorAll<HTMLButtonElement>('[data-test-id="workbench-redirect-origin-remove"]');
    expect(removeButtons.length).toBe(2);
    await act(async () => {
      removeButtons[0]!.click();
    });
    const confirmDialog = document.body.querySelector('[data-test-id="workbench-redirect-origin-remove-dialog"]');
    expect(confirmDialog).not.toBeNull();
    const confirmBtn = Array.from(confirmDialog!.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Remove origin'));
    await act(async () => {
      confirmBtn!.click();
      await Promise.resolve();
    });
    expect(stored).toEqual(['https://login.mycompany.com']);

    await unmount();
  });

  it('renders read-only table without mutation controls for non-owner members', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      origins: ['https://*.clerk.accounts.dev'],
      owner: false,
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const { container, unmount } = mount(createElement(RedirectOriginsSection, { fetchImpl: fetchMock as unknown as typeof fetch }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-test-id="redirect-origins-table"]')?.textContent).toContain('https://*.clerk.accounts.dev');
    expect(container.querySelector('[data-test-id="workbench-redirect-origin-add-open"]')).toBeNull();
    expect(container.querySelector('[data-test-id="workbench-redirect-origin-remove"]')).toBeNull();
    expect(container.querySelector('[data-test-id="workbench-redirect-origins-readonly"]')?.textContent).toContain('Only project owners');

    await unmount();
  });

  it('recognizes host owner: true payload and nested error.message on mutation failure', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        return new Response(JSON.stringify({
          error: { code: 'INVALID_REDIRECT_ORIGIN', message: 'Each entry must be an HTTPS origin.' },
        }), { status: 400, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        origins: [],
        owner: true,
        canonicalOrigin: 'https://demo.mosetta.link',
        authOrigin: 'https://auth.mosetta.link',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    const { container, unmount } = mount(createElement(RedirectOriginsSection, { fetchImpl: fetchMock as unknown as typeof fetch }));
    await act(async () => {
      await Promise.resolve();
    });

    const addOpen = container.querySelector<HTMLButtonElement>('[data-test-id="workbench-redirect-origin-add-open"]');
    expect(addOpen).not.toBeNull();
    await act(async () => {
      addOpen!.click();
    });
    const input = document.body.querySelector<HTMLInputElement>('[data-test-id="workbench-redirect-origin-input"]')!;
    const form = input.closest('form')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'https://*.example.com');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain('Each entry must be an HTTPS origin.');

    await unmount();
  });
});
