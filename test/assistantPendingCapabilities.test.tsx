// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DI_CONTAINER_TOKEN, DiContainer } from '@mosetta/di';
import { ROUTER_TOKEN } from '@mosetta/runtime/client';
import { AssistantPanel } from '../tiles/workbench/assistant';
import { ProjectInfoStore } from '../tiles/workbench/projectInfo';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@mosetta/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mosetta/react')>()),
  useComponent: () => ({ reference: { namespace: '@mosetta/editor', name: 'workbench', version: '0.0.1' } }),
  useDi: () => globalThis.__testAssistantDi,
  useDiOptional: (token: unknown) => (
    (globalThis.__testAssistantDi as DiContainer).hasByToken(token as never)
      ? (globalThis.__testAssistantDi as DiContainer).getByToken(token as never)
      : null
  ),
  useRoute: () => ({ pattern: '/workbench/{...rest}', path: '/workbench/assistant', params: {}, search: {} }),
}));

vi.mock('@mosetta/react/server-action', () => ({
  useServerAction: () => ({
    isSuccess: () => true,
    serverData: {
      ok: true,
      components: [],
      distributions: [
        { id: '@mosetta/forge@0.0.4', namespace: '@mosetta/forge', version: '0.0.4', title: 'Forge' },
      ],
    },
  }),
  useServerActionCall: () => async () => ({ ok: true }),
}));

declare global {
  var __testAssistantDi: DiContainer;
}

let mounted: { host: HTMLDivElement; root: Root } | undefined;

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount());
    mounted.host.remove();
    mounted = undefined;
  }
  ProjectInfoStore.reset();
  vi.unstubAllGlobals();
});

describe('AssistantPanel pending palette capabilities notice', () => {
  it('@ui:workbench.assistant.pending-capabilities-notice shows a review banner and forwards pendingCapabilities in assistant turn context', async () => {
    const navigated: string[] = [];
    const di = new DiContainer();
    di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
    di.registerValueOfToken(ROUTER_TOKEN, {
      active: true,
      navigate: async (href: string) => {
        navigated.push(href);
        return true;
      },
      back: () => undefined,
      snapshot: () => ({ pending: false, href: '/workbench/assistant' }),
      subscribe: () => () => undefined,
      attach: () => () => undefined,
    } as never);
    globalThis.__testAssistantDi = di;
    HTMLElement.prototype.scrollTo = () => undefined;

    const turnPayloads: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/__mosetta__/project') {
        return Response.json({
          host: 'docs.mosetta.link',
          capabilities: { palettes: '/__mosetta__/distributions' },
          disabledDistributions: [],
        });
      }
      if (url.startsWith('/__mosetta__/distributions/capabilities')) {
        return Response.json({
          owner: true,
          palette: '@mosetta/forge',
          version: '0.0.4',
          source: 'platform',
          revision: 0,
          reviewedVersion: null,
          actions: [
            { moduleId: '@mosetta/forge@0.0.4/sandbox/server', name: 'checkCode', required: ['host.outbound'], optional: [] },
            { moduleId: '@mosetta/forge@0.0.4/sandbox/server', name: 'buildDraft', required: ['host.outbound'], optional: [] },
          ],
          capabilities: [
            { name: 'host.outbound', required: true, granted: false, needsConsent: true },
          ],
        });
      }
      if (url === '/api/assistant') {
        turnPayloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        const payload = `data: ${JSON.stringify({ type: 'done', usage: { cost: 0 } })}\n\n`;
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(payload));
            controller.close();
          },
        }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return new Response('not found', { status: 404 });
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mounted = { host, root };

    await act(async () => {
      root.render(createElement(AssistantPanel, {
        host: { assistant: '/api/assistant', conversations: false },
      }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const banner = host.querySelector<HTMLElement>('[data-test-id="assistant-pending-capabilities"]');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Approval required');
    expect(banner!.textContent).toContain('Forge');
    expect(banner!.textContent).toContain('host.outbound');
    expect(banner!.textContent).toContain('sandbox.buildDraft');

    const link = host.querySelector<HTMLAnchorElement>('[data-test-id="assistant-pending-capabilities-link"]')!;
    expect(link.getAttribute('href')).toBe('/workbench/palettes?palette=%40mosetta%2Fforge');
    act(() => link.click());
    expect(navigated).toEqual(['/workbench/palettes?palette=%40mosetta%2Fforge']);

    const textarea = host.querySelector<HTMLTextAreaElement>('[data-test-id="assistant-input"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, 'Build a block');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-test-id="assistant-send"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(turnPayloads).toHaveLength(1);
    const sentContext = (turnPayloads[0].input as { context?: Record<string, unknown> }).context;
    expect(sentContext?.pendingCapabilities).toEqual([
      { palette: '@mosetta/forge', capabilities: ['host.outbound'], actions: ['sandbox.checkCode', 'sandbox.buildDraft'] },
    ]);
  });
});
