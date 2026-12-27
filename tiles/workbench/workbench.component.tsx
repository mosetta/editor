/** @ui-surface workbench.shell — Workbench navigation shell, tabs, sidebar, and routed studio views */
// The SHELL of the workbench (routed by pages): a sidebar — the project,
// Home / Pages / Prefabs, the documents recently opened, the account — and the content beside it.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactElement, ReactNode } from 'react';
import {
  defineComponentSide,
  useAddToHead,
  useChildren,
  useComponent,
  useDi,
  useDiOptional,
  useIsPreviewMode,
  useRoute,
} from '@mosetta/react';
import { markInternalTile, ProvideDiScope, tileScopeClass, useChildEntries, useDiScope } from '@mosetta/react/internal';
import { ROUTER_TOKEN } from '@mosetta/runtime/client';
import { SERVER_DATA_MANAGER } from '@mosetta/server-action/client';
import { BlockScope, DI_CONTAINER_TOKEN } from '@mosetta/di';
import { Mosaic, PlatformTheme, usePlatformTheme } from '@mosetta/ui';
import '@mosetta/ui/platform-theme.css';
import { TooltipHost } from '../content/tooltips';
import { WorkbenchAssetPrefetch } from '../content/workbenchAssetPrefetch';
import '../content/workbenchScale.css';
import './workbench.css';
import './workbenchTheme.css';
import { WorkbenchAddress } from './workbenchAddress';
import { RecentDocumentsStore } from './recent';
import type { IRecentEntry } from './recent';
import { SidebarCache } from './sidebarCache';
import { ProjectInfoStore, useHostDescription, useProjectInfo } from './projectInfo';
import type { IProjectInfo } from './projectInfo';
import { ensureScopesRepository } from '../content/scopesRepository';
import { CanvasTools, EDITOR_TOOLS_TOKEN } from '../canvas/canvasTools';
import { RolePalettesContext, roleRouteOf, useRolePalettesState } from './paletteRoles';
import { ONBOARDING_PARAM } from './onboarding';
import { Sidebar, WORKBENCH_SIDEBAR_LINKS } from './workbenchNav';
import { useSidebarLayout, useWorkbenchNavigation, WorkbenchNavOverlays } from './workbenchNavigation';
import type { IWorkbenchNavigation } from './workbenchNavigation';
import { ApiIcon, DatabaseIcon, DistributionsIcon, HomeIcon, McpIcon, PagesIcon, PrefabsIcon, ServerActionsIcon } from './workbenchIcons';
import { EntityBadgesProvider } from './entityBadgesProvider';
import {
  buildWorkbenchReturnPath,
  evaluateWorkbenchSsrGate,
  useWorkbenchHttpResponse,
  useWorkbenchSsrContext,
} from './workbenchHttpResponse';
import type { IHttpResponseControl } from './workbenchHttpResponse';

function useRecent(): readonly IRecentEntry[] {
  const [held, setHeld] = useState<readonly IRecentEntry[]>(() => RecentDocumentsStore.read(window));
  useEffect(() => RecentDocumentsStore.subscribe(window, () => setHeld(RecentDocumentsStore.read(window))), []);
  return held;
}

const subscribeToHistory = (listen: () => void): (() => void) => {
  window.addEventListener('popstate', listen);
  return () => window.removeEventListener('popstate', listen);
};
const readSearch = (): string => window.location.search;
const noSearch = (): string => '';

function useToolsScope(): BlockScope {
  const di = useDi(DI_CONTAINER_TOKEN);
  const parentScope = useDiScope();
  const tools = CanvasTools.nodesOf(useChildEntries().map((entry) => entry.node));
  const held = useRef(tools);
  held.current = tools;
  const [scope] = useState(() => {
    const shellScope = new BlockScope(parentScope);
    di.registerScope(shellScope);
    di.registerValueOfToken(EDITOR_TOOLS_TOKEN, { list: () => held.current }, shellScope);
    return shellScope;
  });
  useEffect(() => () => di.disposeScope(scope), [di, scope]);
  return scope;
}

const NOOP_SUBSCRIBE = (): (() => void) => () => undefined;
const CLIENT_SNAPSHOT = (): boolean => true;
const SERVER_SNAPSHOT = (): boolean => false;

function useWorkbenchClientRedirect(project: IProjectInfo, httpResponse: IHttpResponseControl): void {
  const redirected = useRef(false);
  useEffect(() => {
    if (redirected.current || !project.described || typeof window === 'undefined') return;
    const returnPath = buildWorkbenchReturnPath(window.location.pathname, window.location.search);
    if (project.domainsOrigin) {
      try {
        const canonical = new URL(project.domainsOrigin);
        if (canonical.host.toLowerCase() !== window.location.host.toLowerCase()) {
          redirected.current = true;
          httpResponse.redirect(new URL(returnPath, canonical.origin).toString(), 302);
          return;
        }
      } catch {
        // ignore malformed domainsOrigin
      }
    }
    if (project.authOrigin && !project.signedIn) {
      redirected.current = true;
      httpResponse.redirect(`/__mosetta__/identity/start?return=${encodeURIComponent(returnPath)}`, 302);
    }
  }, [project.described, project.domainsOrigin, project.authOrigin, project.signedIn, httpResponse]);
}

function useOnboardingRedirect({ project, hasAssistant, studio, base, nav }: {
  readonly project: IProjectInfo;
  readonly hasAssistant: boolean;
  readonly studio: boolean;
  readonly base: string;
  readonly nav: IWorkbenchNavigation;
}): void {
  const redirected = useRef(false);
  useEffect(() => {
    if (redirected.current || studio || !project.described || !project.signedIn || !hasAssistant) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has(ONBOARDING_PARAM)) return;
    redirected.current = true;
    const target = WorkbenchAddress.pathOfView(base, { view: 'studio' }).pathname;
    const value = params.get(ONBOARDING_PARAM);
    const suffix = value ? `?${ONBOARDING_PARAM}=${encodeURIComponent(value)}` : `?${ONBOARDING_PARAM}`;
    void nav.navigate(`${target}${suffix}`, { view: 'studio' });
  }, [project.described, project.signedIn, hasAssistant, studio, base, nav]);
}

function ShellMain({ nav, children }: {
  readonly nav: IWorkbenchNavigation;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <main className="workbench__main"
          data-test-id="workbench-main"
          aria-busy={nav.pending || undefined}>
      <WorkbenchNavOverlays nav={nav} />
      {children}
    </main>
  );
}

function Shell(): ReactElement {
  const di = useDi(DI_CONTAINER_TOKEN);
  const scopeClass = tileScopeClass(useComponent().reference);
  const route = useRoute();
  const project = useProjectInfo();
  const hostDescription = useHostDescription();
  const projectLoading = !project.described && !hostDescription.known;
  const httpResponse = useWorkbenchHttpResponse();
  const children = useChildren({ max: 'many' });
  const toolsScope = useToolsScope();
  const pathname = route?.path ?? window.location.pathname;
  const search = useSyncExternalStore(subscribeToHistory, readSearch, noSearch);
  const searchParams = new URLSearchParams(route?.search ?? search);
  const { base, view } = WorkbenchAddress.shellLocation(route?.pattern ?? null, pathname, searchParams);
  const router = useDiOptional(ROUTER_TOKEN) ?? null;
  const palettesState = useRolePalettesState(project);

  // Parallel sidebar bootstrap: warm project info and scopes together and keep SWR cache fresh.
  useEffect(() => {
    const scopesRepo = ensureScopesRepository(di);
    const cachedScopesPath = SidebarCache.read()?.projectInfo?.capabilities.scopes;
    void Promise.all([
      ProjectInfoStore.describe().then(async (info) => {
        const scopesPath = info?.capabilities.scopes;
        if (scopesPath && scopesPath !== cachedScopesPath) {
          const scopes = await scopesRepo.list(scopesPath).catch(() => null);
          if (scopes) SidebarCache.write({ scopes });
        }
      }),
      cachedScopesPath
        ? scopesRepo.list(cachedScopesPath).then((scopes) => SidebarCache.write({ scopes })).catch(() => undefined)
        : Promise.resolve(),
    ]);
  }, [di]);

  const isBusy = useCallback(
    (): boolean => (di.hasByToken(SERVER_DATA_MANAGER) ? di.getByToken(SERVER_DATA_MANAGER).hasInflight() : false),
    [di],
  );
  const nav = useWorkbenchNavigation({
    route,
    view,
    router,
    prefetchReady: project.described && !palettesState.loading,
    isBusy,
  });
  const sidebar = useSidebarLayout(view.view === 'editor');
  const recent = useRecent();
  const cachedHasAssistant = useMemo(() => SidebarCache.read()?.hasAssistant ?? false, []);
  const liveHasAssistant = Boolean(roleRouteOf(palettesState.palettes, 'assistant'));
  const hasAssistant = palettesState.loading ? cachedHasAssistant : liveHasAssistant;
  useEffect(() => {
    if (!palettesState.loading) SidebarCache.write({ hasAssistant: liveHasAssistant });
  }, [palettesState.loading, liveHasAssistant]);
  const studio = view.view === 'studio';
  useWorkbenchClientRedirect(project, httpResponse);
  useOnboardingRedirect({ project, hasAssistant, studio, base, nav });
  const dataKind = view.view === 'list' || view.view === 'editor' ? view.kind : undefined;
  const routeKey = `${view.view}:${dataKind ?? ''}:${pathname}`;
  const { theme } = usePlatformTheme('dark');
  return (
    <TooltipHost>
      <div className="workbench"
           data-test-id="workbench"
           data-theme={theme}
           data-view={view.view}
           data-kind={dataKind}
           data-pending={nav.pending ? 'true' : undefined}>
        <WorkbenchAssetPrefetch enabled={project.described && !palettesState.loading}
                                paused={nav.pending}
                                isBusy={isBusy}
                                routeKey={routeKey}
                                disabledDistributions={project.disabledDistributions} />
        {studio ? null : (
          <Sidebar view={view}
                   base={base}
                   compact={sidebar.compact}
                   pinned={sidebar.pinned}
                   recent={recent}
                   project={project}
                   projectLoading={projectLoading}
                   assistant={hasAssistant}
                   scopeClassName={scopeClass}
                   nav={nav}
                   onCompact={sidebar.setCompact}
                   onPinned={sidebar.onPinned} />
        )}
        <ProvideDiScope scope={toolsScope}>
          <RolePalettesContext.Provide value={palettesState.palettes}>
            <ShellMain nav={nav}>
              <EntityBadgesProvider>{children}</EntityBadgesProvider>
            </ShellMain>
          </RolePalettesContext.Provide>
        </ProvideDiScope>
      </div>
    </TooltipHost>
  );
}

const PREVIEW_NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: HomeIcon, active: true },
  { id: 'pages', label: 'Pages', icon: PagesIcon, active: false },
  { id: 'prefabs', label: 'Prefabs', icon: PrefabsIcon, active: false },
  { id: 'api', label: 'API', icon: ApiIcon, active: false },
  { id: 'mcp', label: 'MCP', icon: McpIcon, active: false },
  { id: 'actions', label: 'Server actions', icon: ServerActionsIcon, active: false },
  { id: 'database', label: 'Database', icon: DatabaseIcon, active: false },
  { id: 'distributions', label: 'Tile palettes', icon: DistributionsIcon, active: false },
] as const;

function PreviewShell(): ReactElement {
  const childEntries = useChildEntries();
  const children = useChildren({ max: 'many' });
  return (
    <div className="workbench workbench--preview"
         data-test-id="workbench"
         data-workbench-preview-stub>
      <aside className="workbench__sidebar"
             data-test-id="workbench-sidebar">
        <div className="workbench__sidebar-head">
          <div className="workbench__project">
            <Mosaic seed="preview"
                    size={24} />
            <span className="workbench__project-name">preview.mosetta.dev</span>
          </div>
        </div>
        <div className="workbench__nav">
          {PREVIEW_NAV_ITEMS.map((item) => (
            <div key={item.id}
                 className={`workbench__nav-item${item.active ? ' workbench__nav-item--active' : ''}`}>
              <span className="workbench__nav-icon">{item.icon}</span>
              <span className="workbench__nav-label">{item.label}</span>
            </div>
          ))}
        </div>
      </aside>
      <main className="workbench__main"
            data-test-id="workbench-main">
        {childEntries.length > 0 ? children : (
          <div className="workbench__preview-summary">
            <h2 className="workbench__preview-title">Workbench</h2>
            <p className="workbench__preview-meta">preview.mosetta.dev&nbsp;· 3 published pages&nbsp;· 2 prefabs</p>
          </div>
        )}
      </main>
    </div>
  );
}

function WorkbenchForbidden(): ReactElement {
  return (
    <div className="workbench workbench--bare"
         data-test-id="workbench-forbidden"
         role="alert">
      <h1 className="workbench__preview-title">Access denied</h1>
      <p className="workbench__preview-meta">Your account does not have permission to open this project&apos;s Workbench.</p>
    </div>
  );
}

export function WorkbenchBlock(): ReactElement | null {
  useAddToHead()('nc-theme-boot', 'script', {}, PlatformTheme.bootstrapScript());
  const preview = useIsPreviewMode();
  const isClient = useSyncExternalStore(NOOP_SUBSCRIBE, CLIENT_SNAPSHOT, SERVER_SNAPSHOT);
  const httpResponse = useWorkbenchHttpResponse();
  const ssrContext = useWorkbenchSsrContext();
  const route = useRoute();
  if (preview) return <PreviewShell />;
  if (!isClient) {
    const returnPath = buildWorkbenchReturnPath(route?.path, route?.search);
    const gate = evaluateWorkbenchSsrGate({ channel: ssrContext, returnPath });
    if (gate.action === 'redirect') {
      httpResponse.redirect(gate.location, gate.status);
      return null;
    }
    if (gate.action === 'forbidden') {
      httpResponse.setStatus(403);
      return <WorkbenchForbidden />;
    }
    return null;
  }
  return <Shell />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: WorkbenchBlock,
  definesSlots: [WORKBENCH_SIDEBAR_LINKS],
  defaultSettings() {
    return {};
  },
}));
