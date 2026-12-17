// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IPaletteServerVersionsSnapshot } from '../tiles/content/paletteConsentClient';
import { PaletteServerVersions } from '../tiles/content/paletteServerVersions';

vi.mock('@mosetta/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mosetta/react')>()),
  useComponent: () => ({ reference: { namespace: '@mosetta/editor', name: 'distributions', version: '1.0.0' } }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactElement; [k: string]: unknown }) => (
    createElement('a', { href, ...rest }, children)
  ),
}));

vi.mock('../tiles/workbench/projectInfo', () => ({ useHostCapability: () => '/__mosetta__/distributions' }));
vi.mock('../tiles/content/paletteUpgradeModal', () => ({
  PaletteUpgradeModal: ({ open, palette }: { open: boolean; palette: string }) => (
    open ? createElement('div', { 'data-test-id': 'mock-upgrade-modal' }, `Upgrade ${palette}`) : null
  ),
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let mounted: { host: HTMLDivElement; root: Root } | undefined;

function mount(node: ReactElement): void {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted = { host, root };
  act(() => root.render(node));
}

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount());
    mounted.host.remove();
    mounted = undefined;
  }
  vi.unstubAllGlobals();
});

const transitionalSnapshot: IPaletteServerVersionsSnapshot = {
  owner: true,
  palette: '@acme/shop',
  source: 'host',
  external: false,
  activeVersion: '0.0.13',
  hasServerActions: true,
  legacyVersions: [
    {
      version: '0.0.12',
      pages: [{ name: 'pricing', path: '/pricing', title: 'pricing' }],
      endpoints: [{ name: 'checkoutApi', path: '/api/checkout' }],
      prefabs: [{ id: 'promoCard', name: 'promoCard' }],
      retired: false,
    },
  ],
};

describe('PaletteServerVersions', () => {
  it('@ui:workbench.distributions.server-versions renders transitional state, links, Upgrade in project, and Retire now -> Restore flow', async () => {
    const requests: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
    const responses: IPaletteServerVersionsSnapshot[] = [
      transitionalSnapshot,
      {
        ...transitionalSnapshot,
        legacyVersions: [{ ...transitionalSnapshot.legacyVersions[0], retired: true }],
      },
      transitionalSnapshot,
    ];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      requests.push({
        method: init.method ?? 'GET',
        url,
        body: typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null,
      });
      return Promise.resolve(Response.json(responses.shift()));
    }));

    mount(createElement(PaletteServerVersions, { palette: '@acme/shop', versions: ['0.0.13', '0.0.12'] }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(document.querySelector('[data-test-id="server-version-active-row"]')?.textContent).toContain('v0.0.13');
    expect(document.querySelector('[data-test-id="server-version-active-badge"]')?.textContent).toBe('Active');
    const legacyRow = document.querySelector('[data-test-id="server-version-legacy-row"]');
    expect(legacyRow?.textContent).toContain('v0.0.12');
    expect(legacyRow?.textContent).toContain('Kept alive for 1 page / 1 API endpoint / 1 prefab');

    const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-test-id="server-version-holder-link"]')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/workbench/pages/pricing',
      '/workbench/api/checkoutApi',
      '/workbench/prefabs/promoCard',
    ]);

    // Open Upgrade in project modal
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-test-id="server-version-upgrade-btn"]')?.click();
    });
    expect(document.querySelector('[data-test-id="mock-upgrade-modal"]')?.textContent).toContain('@acme/shop');

    // Click Retire now -> opens ConfirmDialog -> confirm sends POST
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-test-id="server-version-retire-btn"]')?.click();
    });
    const dialog = document.querySelector('[data-test-id="server-version-retire-confirm"]');
    expect(dialog?.textContent).toContain('Requests to ServerActions of v0.0.12 will immediately return 404');
    const confirmBtn = [...document.querySelectorAll<HTMLButtonElement>('[data-test-id="server-version-retire-confirm"] button')]
      .find((btn) => btn.textContent === 'Retire now');
    expect(confirmBtn).toBeDefined();

    await act(async () => {
      confirmBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(requests[1]).toMatchObject({ method: 'POST', body: { version: '0.0.12' } });
    expect(document.querySelector('[data-test-id="server-version-status-badge"]')?.textContent).toBe('Retired (404)');
    expect(document.querySelector('[data-test-id="server-version-restore-btn"]')?.textContent).toBe('Restore');

    // Click Restore -> sends DELETE
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-test-id="server-version-restore-btn"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(requests[2].method).toBe('DELETE');
    expect(requests[2].url).toContain('version=0.0.12');
    expect(document.querySelector('[data-test-id="server-version-status-badge"]')?.textContent).toContain('Kept alive');
  });

  it('renders healthy single-row state and client-only empty state cleanly', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({
      ...transitionalSnapshot,
      legacyVersions: [],
    }))));
    mount(createElement(PaletteServerVersions, { palette: '@acme/shop', versions: ['0.0.13'] }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.querySelector('[data-test-id="server-version-active-row"]')?.textContent).toContain('No older server versions are reachable.');
    expect(document.querySelectorAll('[data-test-id="server-version-legacy-row"]')).toHaveLength(0);

    act(() => mounted?.root.unmount());
    mounted?.host.remove();
    mounted = undefined;

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({
      ...transitionalSnapshot,
      hasServerActions: false,
      legacyVersions: [],
    }))));
    mount(createElement(PaletteServerVersions, { palette: '@mosetta/ui-kit-react', versions: ['0.0.15'] }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.querySelector('[data-test-id="server-versions-empty"]')?.textContent).toContain('No server actions — client-only palette');
  });
});
