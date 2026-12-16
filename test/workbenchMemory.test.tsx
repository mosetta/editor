// @vitest-environment jsdom
import { act, createElement } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IManagedProjectNotes, IProjectHomeMemory, TProjectMemoryResult } from '@mosetta/content';
import { DI_CONTAINER_TOKEN, DiContainer, GlobalScope } from '@mosetta/di';
import { nodeStatesOf, ProvideDi, ProvideDiScope, ProvideNode } from '@mosetta/react/internal';
import { DefaultPageManager, PAGE_MANAGER_TOKEN, ROUTER_TOKEN } from '@mosetta/runtime/client';
import {
  CLIENT_SERIALIZER_TOKEN,
  JsonClientSerializer,
  SERVER_ACTION_EXECUTOR_TOKEN,
  ServerActionExecutor,
} from '@mosetta/server-action/core';
import type { IExecuteServerActionOptions, IServerActionResult } from '@mosetta/server-action/core';
import { ServerDataManager } from '@mosetta/server-action/client';
import { EXECUTION_ENV_TOKEN, SSR_ACTION_RECORDER_TOKEN } from '@mosetta/server-action/internal';
import type { IConversationHead, IKeptConversation } from '../tiles/memory/memoryCommon';
import { MemoryModel } from '../tiles/memory/memoryModel';
import { MemoryView } from '../tiles/memory/memoryView';
import { ProjectInfoStore } from '../tiles/workbench/projectInfo';
import type { IProjectInfo } from '../tiles/workbench/projectInfo';
import { HomeMemorySummary } from '../tiles/workbenchHome/homeMemorySummary';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface IMockHandlers {
  readHomeMemory?: () => Promise<IProjectHomeMemory>;
  readNotes?: () => Promise<{ notes: IManagedProjectNotes | null }>;
  writeNotes?: (input: unknown) => Promise<TProjectMemoryResult>;
  listConversations?: () => Promise<{ conversations: readonly IConversationHead[] }>;
  readConversation?: (input: { id: string }) => Promise<{ conversation: IKeptConversation | null }>;
  removeConversation?: (input: { id: string }) => Promise<{ conversations: readonly IConversationHead[] }>;
}

class MemoryTestExecutor extends ServerActionExecutor {
  readonly calls: { readonly actionName: string; readonly input: unknown }[] = [];

  constructor(private readonly handlers: IMockHandlers) {
    super();
  }

  executeServerAction = async <TOutput,>(options: IExecuteServerActionOptions): Promise<IServerActionResult<TOutput>> => {
    const { actionName, input } = options.request;
    this.calls.push({ actionName, input });
    const handler = (this.handlers as Record<string, ((arg: unknown) => Promise<unknown>) | undefined>)[actionName];
    if (!handler) {
      return { requestHash: options.requestHash, output: {} as TOutput };
    }
    const output = await handler(input);
    return { requestHash: options.requestHash, output: output as TOutput };
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeProjectInfo(overrides: Partial<IProjectInfo> = {}): IProjectInfo {
  return {
    host: 'demo.mosetta.dev',
    publicOrigin: 'https://demo.mosetta.dev',
    pages: [],
    signedIn: { via: 'oidc', login: 'alice@mosetta.dev' },
    may: [
      { projectId: 'p1', permission: 'content.read', scopeId: 'common' },
      { projectId: 'p1', permission: 'content.edit', scopeId: 'common' },
      { projectId: 'p1', permission: 'content.delete', scopeId: 'common' },
    ],
    authOrigin: null,
    platformOrigin: null,
    disabledDistributions: [],
    capabilities: { repositories: '/__mosetta__/repositories' },
    described: true,
    icon: null,
    ...overrides,
  };
}

async function mountInWorkbench(element: ReactElement, executor: MemoryTestExecutor, info: IProjectInfo | null): Promise<HTMLDivElement> {
  ProjectInfoStore.reset();
  vi.spyOn(ProjectInfoStore, 'describe').mockResolvedValue(info);

  const di = new DiContainer();
  di.registerValueOfToken(DI_CONTAINER_TOKEN, di);
  di.registerValueOfToken(EXECUTION_ENV_TOKEN, 'browser');
  di.registerValueOfToken(SSR_ACTION_RECORDER_TOKEN, null);
  di.registerValueOfToken(CLIENT_SERIALIZER_TOKEN, new JsonClientSerializer());
  di.registerValueOfToken(SERVER_ACTION_EXECUTOR_TOKEN, executor);
  di.registerServices(ServerDataManager);

  const currentPage = {
    id: 'workbenchList',
    reference: '@mosetta/editor@0.0.151/page',
    children: [],
    route: { path: '/workbench/memory', pattern: '/workbench/{kind}', params: { kind: 'memory' }, query: {} },
  };
  di.registerValueOfToken(PAGE_MANAGER_TOKEN, new DefaultPageManager(currentPage as never));
  const routerSnapshot = { pending: false, href: '/workbench/memory' };
  di.registerValueOfToken(ROUTER_TOKEN, {
    active: true,
    navigate: vi.fn(() => Promise.resolve(true)),
    prefetch: vi.fn(),
    href: (p: string) => p,
    snapshot: () => routerSnapshot,
    subscribe: () => () => undefined,
  } as never);
  nodeStatesOf(di).set('memory-node', {
    node: { id: 'memory-node', reference: '@mosetta/editor@0.0.151/pagesPanel', children: [] },
    ssrRendered: false,
    children: [],
  });

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);

  await act(async () => {
    root!.render(
      createElement(
        ProvideDi,
        { di },
        createElement(
          ProvideDiScope,
          { scope: GlobalScope.singleton() },
          createElement(ProvideNode, { value: { id: 'memory-node' } }, element),
        ),
      ),
    );
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

const SAMPLE_NOTES: IManagedProjectNotes = {
  target: { resourceId: 'notes-1', incarnation: 'inc-1', accessVersion: 1 },
  scopeId: 'common',
  text: '# Launch Checklist\n\n- Keep [docs](https://docs.mosetta.dev) updated\n- Neutralize <script>alert(1)</script> and [bad](javascript:alert(1))\n\n```ts\nexport const ready = true;\n```',
  rev: 3,
  at: '2026-12-16T10:00:00.000Z',
  by: 'alice@mosetta.dev',
};

const SAMPLE_MEMORY: IProjectHomeMemory = {
  notes: SAMPLE_NOTES,
  resources: [
    {
      id: 'github:mosetta/editor',
      target: { resourceId: 'res-1', incarnation: 'inc-r1', accessVersion: 1 },
      scopeId: 'common',
      kind: 'github',
      link: { kind: 'github', fullName: 'mosetta/editor', installationId: 42 },
      title: 'mosetta/editor',
      href: 'https://github.com/mosetta/editor',
      addedBy: { via: 'oidc', login: 'alice@mosetta.dev' },
      addedAt: '2026-12-15T12:00:00.000Z',
      removable: true,
    },
    {
      id: 'web:https://docs.mosetta.dev/',
      target: { resourceId: 'res-2', incarnation: 'inc-r2', accessVersion: 1 },
      scopeId: 'docs',
      kind: 'web',
      link: { kind: 'web', url: 'https://docs.mosetta.dev/' },
      title: 'docs.mosetta.dev',
      href: 'https://docs.mosetta.dev/',
      addedBy: { via: 'oidc', login: 'bob@mosetta.dev' },
      addedAt: '2026-12-14T08:00:00.000Z',
      removable: false,
    },
  ],
  entries: [
    {
      target: { resourceId: 'j-1', incarnation: 'inc-j1', accessVersion: 1 },
      scopeId: 'common',
      at: '2026-12-16T09:30:00.000Z',
      by: { via: 'oidc', login: 'alice@mosetta.dev' },
      source: 'assistant',
      action: 'publish_page',
      summary: 'Published `/pricing` with updated hero banner',
    },
    {
      target: { resourceId: 'j-2', incarnation: 'inc-j2', accessVersion: 1 },
      scopeId: 'blog',
      at: '2026-12-13T16:00:00.000Z',
      by: { via: 'oidc', login: 'bob@mosetta.dev' },
      source: 'editor',
      action: 'create_page',
      summary: 'Created `/blog/release-notes` draft',
    },
  ],
};

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
  ProjectInfoStore.reset();
  vi.restoreAllMocks();
});

describe('Workbench Memory UI and Home summary (PM-0013)', () => {
  it('@ui:workbench.memory.browse-filter-markdown lists Notes, Resources, Journal with safe Markdown, search, unified Select filter, and empty/error/forbidden states', async () => {
    const executor = new MemoryTestExecutor({
      readHomeMemory: () => Promise.resolve(SAMPLE_MEMORY),
    });
    const host = await mountInWorkbench(createElement(MemoryView), executor, makeProjectInfo());

    // Zero native <select> elements (PM-0012)
    expect(host.querySelectorAll('select')).toHaveLength(0);

    // Lists all 5 project records (1 Note + 2 Resources + 2 Journal)
    const items = host.querySelectorAll('[data-test-id="wb-memory-item"]');
    expect(items).toHaveLength(5);

    // Safe Markdown renders headings, safe links, code, and neutralizes XSS
    const mdRoot = host.querySelector('[data-test-id="wb-memory-notes-markdown"]');
    expect(mdRoot).not.toBeNull();
    expect(mdRoot?.querySelector('h1')?.textContent).toBe('Launch Checklist');
    expect(mdRoot?.querySelectorAll('script')).toHaveLength(0);
    const links = Array.from(mdRoot?.querySelectorAll<HTMLAnchorElement>('a') ?? []);
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://docs.mosetta.dev/');

    // Metadata shows source, scope, freshness, format
    const meta = host.querySelector('[data-test-id="wb-memory-detail-meta"]')?.textContent ?? '';
    expect(meta).toContain('alice@mosetta.dev');
    expect(meta).toContain('common');
    expect(meta).toContain('Markdown');

    // Unified @mosetta/ui Select filters by Resources
    const selectTrigger = host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-type-filter"]');
    expect(selectTrigger).not.toBeNull();
    act(() => {
      selectTrigger!.click();
    });
    const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
    const resourcesOption = options.find((opt) => opt.textContent?.includes('Resources'));
    expect(resourcesOption).toBeDefined();
    act(() => {
      resourcesOption!.click();
    });
    expect(host.querySelectorAll('[data-test-id="wb-memory-item"]')).toHaveLength(2);

    // Search narrows down to GitHub resource
    const searchInput = host.querySelector<HTMLInputElement>('[data-test-id="wb-memory-search"]');
    act(() => {
      setInputValue(searchInput!, 'mosetta/editor');
    });
    expect(host.querySelectorAll('[data-test-id="wb-memory-item"]')).toHaveLength(1);

    // No match state with reset
    act(() => {
      setInputValue(searchInput!, 'nonexistent-needle-xyz');
    });
    expect(host.querySelector('[data-test-id="wb-memory-no-match"]')).not.toBeNull();
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-clear-filters"]')?.click();
    });
    expect(host.querySelectorAll('[data-test-id="wb-memory-item"]')).toHaveLength(5);

    // Forbidden state when user lacks content.read
    act(() => root!.unmount());
    root = null;
    container?.remove();
    const deniedHost = await mountInWorkbench(
      createElement(MemoryView),
      executor,
      makeProjectInfo({ may: [] }),
    );
    expect(deniedHost.querySelector('[data-test-id="wb-memory-forbidden"]')).not.toBeNull();
  });

  it('@ui:workbench.memory.notes-edit-and-conflict handles Notes editing, 412 conflict recovery without losing draft, and read-only enforcement', async () => {
    let writeCount = 0;
    const executor = new MemoryTestExecutor({
      readHomeMemory: () => Promise.resolve(SAMPLE_MEMORY),
      readNotes: () => Promise.resolve({
        notes: {
          ...SAMPLE_NOTES,
          rev: 4,
          text: '# Launch Checklist\n\n- Teammate added security audit',
          by: 'bob@mosetta.dev',
        },
      }),
      writeNotes: (input) => {
        writeCount += 1;
        const payload = input as { rev: number; text: string };
        if (payload.rev === 3) {
          return Promise.resolve({ ok: false, code: 'CONFLICT', message: '412 revision mismatch' });
        }
        return Promise.resolve({ ok: true, target: SAMPLE_NOTES.target, rev: 5 });
      },
    });

    const host = await mountInWorkbench(createElement(MemoryView), executor, makeProjectInfo());

    // Enter edit mode
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-edit"]')?.click();
    });
    const textarea = host.querySelector<HTMLTextAreaElement>('[data-test-id="wb-memory-notes-input"]');
    expect(textarea).not.toBeNull();

    const myDraft = '# Updated Plan\n\n- Keep my local edits intact';
    act(() => {
      setInputValue(textarea!, myDraft);
    });

    // Live Markdown preview tab works before saving
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-mode-preview"]')?.click();
    });
    expect(host.querySelector('[data-test-id="wb-memory-notes-live-preview"] h1')?.textContent).toBe('Updated Plan');
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-mode-write"]')?.click();
    });

    // Trigger conflict (rev 3 -> server returns CONFLICT)
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-save"]')?.click();
      await Promise.resolve();
    });
    expect(writeCount).toBe(1);
    expect(host.querySelector('[data-test-id="wb-memory-notes-conflict"]')).not.toBeNull();
    // Draft MUST be preserved!
    expect(host.querySelector<HTMLTextAreaElement>('[data-test-id="wb-memory-notes-input"]')?.value).toBe(myDraft);
    expect(host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-save"]')?.disabled).toBe(true);

    // Reload latest revision (rev 4)
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-reload"]')?.click();
      await Promise.resolve();
    });
    expect(host.querySelector('[data-test-id="wb-memory-notes-reloaded"]')?.textContent).toContain('Teammate added security audit');
    expect(host.querySelector<HTMLTextAreaElement>('[data-test-id="wb-memory-notes-input"]')?.value).toBe(myDraft);
    expect(host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-save"]')?.disabled).toBe(false);

    // Save again against rev 4 -> succeeds at rev 5
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-notes-save"]')?.click();
      await Promise.resolve();
    });
    expect(writeCount).toBe(2);
    expect(host.querySelector('[data-test-id="wb-memory-notes-markdown"] h1')?.textContent).toBe('Updated Plan');

    // Read-only user sees Read-only badge and no Edit button
    act(() => root!.unmount());
    root = null;
    container?.remove();
    const roHost = await mountInWorkbench(
      createElement(MemoryView),
      executor,
      makeProjectInfo({ may: [{ projectId: 'p1', permission: 'content.read', scopeId: 'common' }] }),
    );
    expect(roHost.querySelector('[data-test-id="wb-memory-notes-readonly"]')).not.toBeNull();
    expect(roHost.querySelector('[data-test-id="wb-memory-notes-edit"]')).toBeNull();
  });

  it('@ui:workbench.memory.personal-isolation isolates personal conversations strictly inside Personal tab with zero leak into Project memory', async () => {
    const privateTitle = 'Secret private brainstorm 991';
    const conversations: IConversationHead[] = [
      { id: 'conv-private-1', title: privateTitle, updatedAt: '2026-12-16T11:00:00.000Z' },
    ];
    const kept: IKeptConversation = {
      id: 'conv-private-1',
      title: privateTitle,
      updatedAt: '2026-12-16T11:00:00.000Z',
      state: {
        items: [
          { kind: 'user', text: 'Draft my private memo with <script>alert(1)</script>' },
          { kind: 'assistant', text: 'Here is a **safe** outline with [bad](javascript:alert(1)).' },
        ],
        history: [],
      },
    };
    const executor = new MemoryTestExecutor({
      readHomeMemory: () => Promise.resolve(SAMPLE_MEMORY),
      listConversations: () => Promise.resolve({ conversations }),
      readConversation: () => Promise.resolve({ conversation: kept }),
      removeConversation: () => Promise.resolve({ conversations: [] }),
    });

    const host = await mountInWorkbench(createElement(MemoryView), executor, makeProjectInfo());

    // On Project tab: personal actions NOT called and private text NEVER appears
    expect(executor.calls.some((c) => c.actionName === 'listConversations')).toBe(false);
    expect(host.textContent).not.toContain(privateTitle);

    // Switch to Personal tab
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-test-id="wb-memory-tab-personal"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(executor.calls.some((c) => c.actionName === 'listConversations')).toBe(true);
    expect(host.querySelector('[data-test-id="wb-memory-personal-notice"]')?.textContent).toContain('Private to alice@mosetta.dev');
    expect(host.querySelectorAll('[data-test-id="wb-memory-personal-item"]')).toHaveLength(1);
    expect(host.querySelector('[data-test-id="wb-memory-personal-transcript"]')?.textContent).toContain('safe');
    // XSS inside personal conversation transcript is neutralized
    expect(host.querySelectorAll('script')).toHaveLength(0);
    expect(host.querySelectorAll('a[href^="javascript:"]')).toHaveLength(0);

    // Shared project notes are not mixed into Personal tab
    expect(host.querySelector('[data-test-id="wb-memory-project-pane"]')).toBeNull();
    expect(host.textContent).not.toContain('Launch Checklist');
  });

  it('@ui:workbench.home.memory-summary renders compact latest-3 summary on Home with /workbench/memory link and inline quick-edit', async () => {
    const executor = new MemoryTestExecutor({
      writeNotes: () => Promise.resolve({ ok: true, target: SAMPLE_NOTES.target, rev: 4 }),
    });
    const host = await mountInWorkbench(
      createElement(HomeMemorySummary, {
        base: '/workbench',
        loading: false,
        error: null,
        memory: SAMPLE_MEMORY,
        canEditNotes: true,
      }),
      executor,
      makeProjectInfo(),
    );

    // Strictly capped at 3 latest items even though SAMPLE_MEMORY has 5 total
    expect(host.querySelectorAll('[data-test-id="workbench-home-memory-item"]')).toHaveLength(3);
    expect(host.querySelector('[data-test-id="workbench-home-memory-counts"]')?.textContent).toContain('2\u00A0resources');
    const openAll = host.querySelector<HTMLAnchorElement>('[data-test-id="workbench-home-memory-open-all"]');
    expect(openAll?.getAttribute('href')).toBe('/workbench/memory');
    expect(host.querySelector('[data-test-id="workbench-home-notes-text"]')?.textContent).toContain('Launch Checklist');

    // Inline quick-edit works for e2e-canary compatibility
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-test-id="workbench-home-notes-edit"]')?.click();
    });
    const input = host.querySelector<HTMLTextAreaElement>('[data-test-id="workbench-home-notes-input"]');
    act(() => {
      setInputValue(input!, 'Updated quick note from Home');
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-test-id="workbench-home-notes-save"]')?.click();
      await Promise.resolve();
    });
    expect(host.querySelector('[data-test-id="workbench-home-notes-text"]')?.textContent).toContain('Updated quick note from Home');
  });

  it('MemoryModel builds Home summary capped at 3 while always surfacing active Notes', () => {
    const summary = MemoryModel.buildHomeSummary(SAMPLE_MEMORY, 3);
    expect(summary.items).toHaveLength(3);
    expect(summary.items[0].isNotes).toBe(true);
    expect(summary.resourceCount).toBe(2);
    expect(summary.journalCount).toBe(2);
    expect(MemoryModel.isConflictError({ status: 412 })).toBe(true);
    expect(MemoryModel.classifyError({ status: 403 }).kind).toBe('forbidden');
  });
});
