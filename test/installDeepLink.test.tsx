// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExternalPaletteInstallPage } from '../tiles/content/externalPaletteInstall';
import type { IPaletteReleaseOffers } from '../tiles/content/paletteConsentClient';
import {
  deriveProjectCatalogUrl,
  hasInstallDeepLinkQuery,
  parseInstallDeepLink,
} from '../tiles/content/installLink';

vi.mock('@mosetta/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mosetta/react')>()),
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement('a', { href, ...rest }, children as never),
}));

vi.mock('../tiles/workbench/projectInfo', () => ({ useHostCapability: () => '/__mosetta__/distributions' }));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const palettesPath = '/__mosetta__/distributions';
const catalogUrl = 'https://code.mosetta.link/projects/experiments/';
const inspectedRelease: IPaletteReleaseOffers = {
  url: catalogUrl,
  palette: '@mosetta/experiments',
  version: '0.0.12',
  integrity: 'sha256-experimentspin',
  tiles: [{ id: '@mosetta/experiments@0.0.12/variantSwitch/component', tile: 'variantSwitch' }],
  actions: [{ moduleId: '@mosetta/experiments@0.0.12/experiments/server', name: 'listExperiments', required: ['content.read'], optional: [] }],
  pages: {
    digest: 'exp-pages-v1',
    entries: [{ kind: 'pages', name: 'workbenchExperiments', pattern: '/workbench/experiments', nameConflict: false, routeConflict: false, serverRequired: false }],
  },
};

let mounted: { host: HTMLDivElement; root: Root } | undefined;

function mount(node: ReactElement): void {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted = { host, root };
  act(() => root.render(node));
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount());
    mounted.host.remove();
    mounted = undefined;
  }
  window.history.replaceState(null, '', '/workbench/palettes/new');
  vi.unstubAllGlobals();
});

describe('install deep-link on /workbench/palettes/new', () => {
  it('validates deep-links strictly and rejects non-HTTPS, private hosts, and traversal', () => {
    expect(hasInstallDeepLinkQuery('?catalog=1')).toBe(false);
    expect(hasInstallDeepLinkQuery('?catalog=https://code.mosetta.link/projects/experiments/')).toBe(true);
    expect(hasInstallDeepLinkQuery('?from=https://experiments.mosetta.link')).toBe(true);
    expect(parseInstallDeepLink('?from=http://evil.invalid').ok).toBe(false);
    expect(parseInstallDeepLink('?catalog=javascript:alert(1)').ok).toBe(false);
    expect(parseInstallDeepLink('?catalog=https://127.0.0.1/projects/a/').ok).toBe(false);
    expect(parseInstallDeepLink('?catalog=https://code.mosetta.link/projects/../evil/').ok).toBe(false);
    expect(deriveProjectCatalogUrl('https://experiments.mosetta.link')).toBe(catalogUrl);
  });

  it('auto-runs read-only catalog + inspect on GET deep-link and NEVER auto-installs before clicking Connect', async () => {
    window.history.replaceState(null, '', `/workbench/palettes/new?catalog=${encodeURIComponent(catalogUrl)}&palette=%40mosetta%2Fexperiments`);
    const calls: { url: string; method: string; body: Record<string, unknown> | null }[] = [];
    vi.stubGlobal('fetch', vi.fn((input: string | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
      calls.push({ url: String(input), method: init?.method ?? 'GET', body });
      if (body?.operation === 'catalog') {
        return Promise.resolve(Response.json({
          url: catalogUrl,
          owner: true,
          publish: true,
          palettes: [{ palette: '@mosetta/experiments', title: 'Experiments', versions: ['0.0.12'], latest: '0.0.12' }],
        }));
      }
      if (body?.operation === 'inspect') {
        return Promise.resolve(Response.json(inspectedRelease));
      }
      return Promise.reject(new Error(`Unexpected mutating call: ${JSON.stringify(body)}`));
    }));

    mount(createElement(ExternalPaletteInstallPage));
    await flush();

    // Only read-only catalog + inspect calls were sent; ZERO install/connect mutations!
    expect(calls).toEqual([
      { url: `${palettesPath}/external`, method: 'POST', body: { operation: 'catalog', url: catalogUrl } },
      { url: `${palettesPath}/external`, method: 'POST', body: { operation: 'inspect', url: catalogUrl, palette: '@mosetta/experiments', version: '0.0.12' } },
    ]);
    expect(document.querySelector('[data-test-id="external-tile-host-review"]')).not.toBeNull();
    expect(document.querySelector('[data-test-id="external-tile-host-integrity"]')?.textContent).toContain('sha256-experimentspin');
    expect(document.querySelector('[data-test-id="external-tile-host-install"]')?.textContent).toBe('Connect');
    expect(document.querySelector('[data-test-id="external-tile-host-installed"]')).toBeNull();
  });

  it('discovers catalog via /.well-known/mosetta-catalog.json for ?from=... without mutating state', async () => {
    window.history.replaceState(null, '', '/workbench/palettes/new?from=https%3A%2F%2Fexperiments.mosetta.link');
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url === 'https://experiments.mosetta.link/.well-known/mosetta-catalog.json') {
        return Promise.resolve(Response.json({ version: 1, catalog: catalogUrl, palette: '@mosetta/experiments' }));
      }
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
      if (body?.operation === 'catalog') {
        return Promise.resolve(Response.json({
          url: catalogUrl,
          owner: true,
          publish: true,
          palettes: [{ palette: '@mosetta/experiments', title: 'Experiments', versions: ['0.0.12'], latest: '0.0.12' }],
        }));
      }
      if (body?.operation === 'inspect') {
        return Promise.resolve(Response.json(inspectedRelease));
      }
      return Promise.reject(new Error(`Unexpected call: ${url}`));
    }));

    mount(createElement(ExternalPaletteInstallPage));
    await flush();

    expect(calls).toEqual([
      'https://experiments.mosetta.link/.well-known/mosetta-catalog.json',
      `${palettesPath}/external`,
      `${palettesPath}/external`,
    ]);
    expect(document.querySelector('[data-test-id="external-tile-host-review"]')).not.toBeNull();
  });

  it('rejects non-HTTPS deep-link inline with zero network requests', async () => {
    window.history.replaceState(null, '', '/workbench/palettes/new?from=http%3A%2F%2Fevil.invalid');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    mount(createElement(ExternalPaletteInstallPage));
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector('[data-test-id="external-tile-host-error"]')?.textContent).toContain('https://');
  });
});
