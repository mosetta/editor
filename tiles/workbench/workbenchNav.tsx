/**
 * @ui-case workbench.shell.home-and-routes — Shell mounts on Home and routes to Pages view tree
 * @ui-case workbench.shell.sidebar-pin — Sidebar folds to icons in editor, unfolds in lists, and a pin keeps it open
 * @ui-case workbench.shell.tabs-and-history — Multiple draft tabs stay isolated, URL carries open tabs, Back navigates history, closing last tab returns to list
 * @ui-case workbench.shell.quick-picker — Plus button opens quick page picker; pick opens draft; backdrop and Escape close it
 * @ui-case workbench.shell.preview-realm-stub — Workbench inside a preview realm renders a stub without nested iframes
 * @ui-case workbench.shell.theme-toggle — Workbench opens in dark theme by default, toggles light and dark via sidebar button and keyboard, persists choice without affecting preview content
 * @ui-case workbench.shell.navigation-loading — Workbench shows instant progress bar and sidebar pending state on slow navigation, delayed 250ms skeleton without white flash, cancels races on rapid clicks and Back/Forward, and recovers from navigation errors
 */
// Sidebar navigation and compact Recent modal trigger for WorkbenchShell.
import { useState } from 'react';
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { ExtensionSlot, Link } from '@mosetta/react';
import { Mosaic } from '@mosetta/ui';
import type { TContentKind } from '@mosetta/content';
import { ScopePicker } from '../content/scopePicker';
import type { IProjectInfo } from './projectInfo';
import type { IRecentEntry } from './recent';
import { useSelectedScope } from './selectedScope';
import { WorkbenchAddress } from './workbenchAddress';
import type { TWorkbenchView } from './workbenchAddress';
import { SidebarAccount } from './workbenchAccount';
import { WorkbenchNavPolicy } from './workbenchNavigation';
import type { IWorkbenchNavigation } from './workbenchNavigation';
import { WorkbenchRecentModal } from './workbenchRecentModal';
import {
  ApiIcon,
  AssistantIcon,
  BackIcon,
  ClockIcon,
  DatabaseIcon,
  DistributionsIcon,
  DomainsIcon,
  FoldIcon,
  HomeIcon,
  McpIcon,
  MemoryIcon,
  PagesIcon,
  PeopleIcon,
  PinIcon,
  PrefabsIcon,
  RolesIcon,
  ScopesIcon,
  SecretsIcon,
  ServerActionsIcon,
  UnfoldIcon,
  WorkbenchFlags,
} from './workbenchIcons';

export const WORKBENCH_SIDEBAR_LINKS = 'workbench.sidebar.links';

export interface ISidebarProps {
  readonly view: TWorkbenchView;
  readonly base: string;
  readonly compact: boolean;
  readonly pinned: boolean;
  readonly recent: readonly IRecentEntry[];
  readonly project: IProjectInfo;
  readonly projectLoading?: boolean;
  readonly assistant: boolean;
  readonly scopeClassName?: string;
  readonly nav?: IWorkbenchNavigation;
  readonly onCompact: (compact: boolean) => void;
  readonly onPinned: (pinned: boolean) => void;
}
type TNavTarget = 'home' | 'distributions' | 'studio' | 'api' | 'actions' | 'database' | 'mcp' | 'scopes' | 'people' | 'roles' | 'secrets' | 'domains' | 'media' | 'memory' | TContentKind;

function viewOfNavTarget(target: TNavTarget): TWorkbenchView {
  return target === 'pages' || target === 'prefabs' ? { view: 'list', kind: target } : { view: target };
}
function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function NavItem({ active, target, href, icon, children, testId, tooltip, nav }: {
  active: boolean; target: TNavTarget; href: string; icon: ReactNode; children: string;
  testId: string; tooltip?: string; nav?: IWorkbenchNavigation;
}): ReactElement {
  const pending = WorkbenchNavPolicy.matchesPending(href, nav?.pendingHref ?? null);
  const targetView = viewOfNavTarget(target);
  return (
    <Link className={`workbench__nav-item${active ? ' workbench__nav-item--active' : ''}${pending ? ' workbench__nav-item--pending' : ''}`}
          href={href}
          data-test-id={testId}
          data-pending={pending ? 'true' : undefined}
          data-tooltip={tooltip}
          aria-label={children}
          aria-busy={pending || undefined}
          aria-current={active ? 'page' : undefined}
          onMouseEnter={() => nav?.prefetch(href, targetView)}
          onFocus={() => nav?.prefetch(href, targetView)}
          onClick={(event) => {
            if (!nav || !isPlainLeftClick(event)) return;
            event.preventDefault();
            void nav.navigate(href, targetView);
          }}>
      <span className="workbench__nav-icon">{icon}</span>
      <span className="workbench__nav-label">{children}</span>
    </Link>
  );
}

type TNavProps = Pick<ISidebarProps, 'view' | 'base' | 'project' | 'projectLoading' | 'compact' | 'assistant' | 'nav'> & { pathTo: (target: TNavTarget) => string };

function SidebarCapabilityLinks({ view, project, compact, assistant, pathTo, nav, base }: TNavProps): ReactElement {
  const scopeId = useSelectedScope();
  return (
    <>
      {project.capabilities.scopes ? <NavItem active={view.view === 'scopes'}
                                              target="scopes"
                                              href={pathTo('scopes')}
                                              testId="workbench-nav-scopes"
                                              icon={ScopesIcon}
                                              nav={nav}
                                              tooltip={compact ? 'Scopes' : undefined}>Scopes</NavItem> : null}
      {project.capabilities.members ? (
        <>
          <NavItem active={view.view === 'people'}
                   target="people"
                   href={pathTo('people')}
                   testId="workbench-nav-people"
                   icon={PeopleIcon}
                   nav={nav}
                   tooltip={compact ? 'People' : undefined}>People</NavItem>
          <NavItem active={view.view === 'roles'}
                   target="roles"
                   href={pathTo('roles')}
                   testId="workbench-nav-roles"
                   icon={RolesIcon}
                   nav={nav}
                   tooltip={compact ? 'Roles' : undefined}>Roles</NavItem>
        </>
      ) : null}
      {assistant ? (
        <NavItem active={view.view === 'studio'}
                 target="studio"
                 href={pathTo('studio')}
                 testId="workbench-nav-assistant"
                 icon={AssistantIcon}
                 nav={nav}
                 tooltip={compact ? 'Assistant' : undefined}>Assistant</NavItem>
      ) : null}
      {/* Extensions render last so late-arriving slots never shift core navigation items vertically. */}
      <ExtensionSlot name={WORKBENCH_SIDEBAR_LINKS}
                     context={{ base, scopeId, compact, host: project.host, signedIn: Boolean(project.signedIn), pages: project.pages }} />
    </>
  );
}

function SidebarNavLinks(props: TNavProps): ReactElement {
  const { view, project, projectLoading, compact, pathTo, nav } = props;
  const listShown = (kind: TContentKind): boolean => (view.view === 'list' && view.kind === kind) || (view.view === 'editor' && view.kind === kind);
  return (
    <div className="workbench__nav">
      {!compact && (project.capabilities.scopes || projectLoading) ? <ScopePicker /> : null}
      <NavItem active={view.view === 'home'}
               target="home"
               href={pathTo('home')}
               testId="workbench-nav-home"
               icon={HomeIcon}
               nav={nav}
               tooltip={compact ? 'Home' : undefined}>Home</NavItem>
      <NavItem active={listShown('pages')}
               target="pages"
               href={pathTo('pages')}
               testId="workbench-nav-pages"
               icon={PagesIcon}
               nav={nav}
               tooltip={compact ? 'Pages' : undefined}>Pages</NavItem>
      <NavItem active={listShown('prefabs')}
               target="prefabs"
               href={pathTo('prefabs')}
               testId="workbench-nav-prefabs"
               icon={PrefabsIcon}
               nav={nav}
               tooltip={compact ? 'Prefabs' : undefined}>Prefabs</NavItem>
      <NavItem active={view.view === 'memory'}
               target="memory"
               href={pathTo('memory')}
               testId="workbench-nav-memory"
               icon={MemoryIcon}
               nav={nav}
               tooltip={compact ? 'Memory' : undefined}>Memory</NavItem>
      <NavItem active={view.view === 'api'}
               target="api"
               href={pathTo('api')}
               testId="workbench-nav-api"
               icon={ApiIcon}
               nav={nav}
               tooltip={compact ? 'API — custom site routes for webhooks and feeds' : 'Custom routes for webhooks, feeds, and handlers'}>API</NavItem>
      <NavItem active={view.view === 'mcp'}
               target="mcp"
               href={pathTo('mcp')}
               testId="workbench-nav-mcp"
               icon={McpIcon}
               nav={nav}
               tooltip={compact ? 'MCP — built-in /mcp endpoint and tool toggles' : 'Built-in /mcp server and tool access per palette'}>MCP</NavItem>
      <NavItem active={view.view === 'actions'}
               target="actions"
               href={pathTo('actions')}
               testId="workbench-nav-actions"
               icon={ServerActionsIcon}
               nav={nav}
               tooltip={compact ? 'Server actions — every action across connected palettes' : undefined}>Server actions</NavItem>
      <NavItem active={view.view === 'database'}
               target="database"
               href={pathTo('database')}
               testId="workbench-nav-database"
               icon={DatabaseIcon}
               nav={nav}
               tooltip={compact ? 'Database — inspect project tables, migrations, and run read-only SQL' : undefined}>Database</NavItem>
      <NavItem active={view.view === 'distributions'}
               target="distributions"
               href={pathTo('distributions')}
               testId="workbench-nav-distributions"
               icon={DistributionsIcon}
               nav={nav}
               tooltip={compact ? 'Tile palettes' : undefined}>Tile palettes</NavItem>
      {([['domains', 'Domains', DomainsIcon], ['secrets', 'Secrets', SecretsIcon]] as const).map(([target, title, icon]) => (
        <NavItem key={target}
                 active={view.view === target}
                 target={target}
                 href={pathTo(target)}
                 testId={`workbench-nav-${target}`}
                 icon={icon}
                 nav={nav}
                 tooltip={compact ? title : undefined}>{title}</NavItem>
      ))}
      <SidebarCapabilityLinks {...props} />
    </div>
  );
}

export function Sidebar({ view, base, compact, pinned, recent, project, projectLoading = false, assistant, scopeClassName, nav, onCompact, onPinned }: ISidebarProps): ReactElement {
  const selectedScope = useSelectedScope();
  const [recentOpen, setRecentOpen] = useState(false);
  const name = WorkbenchFlags.projectNameOf(project.host);
  const pathTo = (target: TNavTarget): string => WorkbenchAddress.scopeHref(
    WorkbenchAddress.pathOfView(base, viewOfNavTarget(target)).pathname,
    selectedScope,
  );
  return (
    <nav className={`workbench__sidebar${compact ? ' workbench__sidebar--compact' : ''}`}
         data-test-id="workbench-sidebar"
         data-compact={compact || undefined}
         data-pinned={pinned || undefined}>
      {project.platformOrigin ? (
        <a className="workbench__back"
           href={project.platformOrigin}
           data-test-id="workbench-all-projects"
           data-tooltip={compact ? 'All projects' : undefined}
           aria-label="All projects">
          {BackIcon}
          <span className="workbench__nav-label">All projects</span>
        </a>
      ) : projectLoading ? (
        <span className="workbench__back workbench__back--placeholder"
              data-test-id="workbench-all-projects-placeholder"
              aria-hidden="true">
          {BackIcon}
          <span className="workbench__nav-label">All projects</span>
        </span>
      ) : null}
      <div className="workbench__sidebar-head">
        <Link className="workbench__project"
              href={pathTo('home')}
              data-test-id="workbench-project"
              aria-label={`${name} — Home`}
              data-tooltip={compact ? `${name} — Home` : undefined}>
          {project.icon ? <img className="workbench__project-icon"
                               src={project.icon}
                               width={24}
                               height={24}
                               alt="" /> : <Mosaic seed={name}
                                                   size={24} />}
          <span className="workbench__project-name">{name}</span>
        </Link>
        {compact ? null : (
          <>
            <button type="button"
                    className={`workbench__sidebar-button${pinned ? ' workbench__sidebar-button--on' : ''}`}
                    data-test-id="workbench-sidebar-pin"
                    aria-pressed={pinned}
                    aria-label={pinned ? 'Unpin the sidebar' : 'Pin the sidebar open'}
                    data-tooltip={pinned ? 'Unpin: the sidebar folds again when the editor opens' : 'Pin the sidebar open — it never folds on its own'}
                    onClick={() => onPinned(!pinned)}>{PinIcon}</button>
            <button type="button"
                    className="workbench__sidebar-button"
                    data-test-id="workbench-sidebar-fold"
                    aria-label="Fold the sidebar"
                    data-tooltip="Fold the sidebar to its icons"
                    onClick={() => onCompact(true)}>{FoldIcon}</button>
          </>
        )}
      </div>
      {compact ? (
        <button type="button"
                className="workbench__sidebar-button workbench__sidebar-button--unfold"
                data-test-id="workbench-sidebar-unfold"
                aria-label="Unfold the sidebar"
                data-tooltip="Unfold the sidebar"
                onClick={() => onCompact(false)}>{UnfoldIcon}</button>
      ) : null}
      <SidebarNavLinks view={view}
                       base={base}
                       project={project}
                       projectLoading={projectLoading}
                       compact={compact}
                       assistant={assistant}
                       pathTo={pathTo}
                       nav={nav} />
      <div className="workbench__recent-bar">
        <button type="button"
                className="workbench__nav-item workbench__recent-trigger"
                data-test-id="workbench-recent-trigger"
                aria-label="Recent pages and prefabs"
                aria-haspopup="dialog"
                data-tooltip={compact ? 'Recent' : 'Open recently visited pages and prefabs'}
                onClick={() => setRecentOpen(true)}>
          <span className="workbench__nav-icon">{ClockIcon}</span>
          <span className="workbench__nav-label">Recent</span>
          {!compact && recent.length > 0 ? (
            <span className="workbench__recent-count"
                  data-test-id="workbench-recent-count">{recent.length}</span>
          ) : null}
        </button>
      </div>
      <WorkbenchRecentModal open={recentOpen}
                            recent={recent}
                            base={base}
                            selectedScope={selectedScope}
                            scopeClassName={scopeClassName}
                            nav={nav}
                            onClose={() => setRecentOpen(false)} />
      <SidebarAccount project={project}
                      compact={compact} />
    </nav>
  );
}
