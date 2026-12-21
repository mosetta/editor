// Toolbar, empty state, and virtualized tree/flat list body for PagesPanel.
import { useEffect, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import { SearchField } from '../content/searchField';
import type { IPathMatch } from './pagesSearch';
import type { IRouteTreeNode } from './routeTree';
import type { IEntityWords, IPanelBusy, IRouteVm, TPagesViewMode } from './pagesPanelModel';
import type { IDocOpener } from './pagesPanelOpener';
import { EmptyPagesIcon, EmptyPrefabsIcon, FlatViewIcon, PlusIcon, TreeViewIcon } from './pagesPanelIcons';
import { FolderRow, RefreshSiteButton } from './pagesPanelPrimitives';
import { RouteItem } from './pagesPanelRow';
import { HelpPoint } from '../content/helpPoint';

export const VIRTUALIZE_THRESHOLD = 60;
export const VIRTUAL_ROW_HEIGHT = 46;
const VIRTUAL_OVERSCAN = 12;
const DEFAULT_VIEWPORT_HEIGHT = 760;

function ViewModeToggle({ viewMode, onChange }: {
  readonly viewMode: TPagesViewMode;
  readonly onChange: (next: TPagesViewMode) => void;
}): ReactElement {
  return (
    <div className="pages-panel__view-toggle"
         role="group"
         aria-label="Pages layout mode"
         data-test-id="pages-view-toggle">
      <button type="button"
              className={`pages-panel__view-btn${viewMode === 'tree' ? ' pages-panel__view-btn--active' : ''}`}
              aria-pressed={viewMode === 'tree'}
              data-test-id="pages-view-tree"
              data-tooltip="Hierarchical tree view"
              onClick={() => onChange('tree')}>
        {TreeViewIcon}
        <span>Tree</span>
      </button>
      <button type="button"
              className={`pages-panel__view-btn${viewMode === 'flat' ? ' pages-panel__view-btn--active' : ''}`}
              aria-pressed={viewMode === 'flat'}
              data-test-id="pages-view-flat"
              data-tooltip="Flat list with full paths in hierarchical order"
              onClick={() => onChange('flat')}>
        {FlatViewIcon}
        <span>Flat</span>
      </button>
    </div>
  );
}

export function PanelToolbar({ words, compact = false, viewMode = 'tree', onViewModeChange, term, frozen, onTermChange, onCreate }: {
  readonly words: IEntityWords;
  readonly compact?: boolean;
  readonly viewMode?: TPagesViewMode;
  readonly onViewModeChange?: (next: TPagesViewMode) => void;
  readonly term: string;
  readonly frozen: boolean;
  readonly onTermChange: (next: string) => void;
  readonly onCreate: () => void;
}): ReactElement {
  const createLabel = words.kind === 'prefabs' ? 'New prefab' : 'New page';
  return (
    <div className="pages-panel__bar"
         data-test-id="pages-panel-toolbar">
      <div className={compact ? 'pages-panel__search-wrap pages-panel__search-wrap--compact' : 'pages-panel__search-wrap'}>
        <SearchField>
          <input className="pages-panel__search"
                 data-test-id="pages-search-bar"
                 type="search"
                 placeholder={words.kind === 'prefabs' ? 'Search prefabs by name' : 'Search routes — /path, initials (ags), anything'}
                 value={term}
                 spellCheck={false}
                 onChange={(e) => onTermChange(e.target.value)} />
        </SearchField>
      </div>
      {frozen ? (
        <span className="pages-panel__working"
              data-test-id="pages-panel-working">Working…</span>
      ) : null}
      <div className="pages-panel__toolbar-actions">
        {!compact && words.kind === 'pages' && onViewModeChange ? (
          <ViewModeToggle viewMode={viewMode}
                          onChange={onViewModeChange} />
        ) : null}
        {words.kind === 'pages' ? <RefreshSiteButton compact={compact} /> : null}
        <button type="button"
                className={compact ? 'pages-panel__create' : 'pages-panel__toolbar-btn pages-panel__toolbar-btn--primary'}
                data-test-id="pages-panel-create"
                disabled={frozen}
                data-tooltip={words.kind === 'prefabs' ? 'Create a prefab: blocks to place on many pages, kept in one place' : 'Create a page at a new path'}
                aria-label={createLabel}
                onClick={onCreate}>
          {PlusIcon}
          {compact ? null : <span>{createLabel}</span>}
        </button>
        <HelpPoint topic={words.kind} />
      </div>
    </div>
  );
}

function PagesEmptyView({ words, searching, compact, onCreate }: {
  readonly words: IEntityWords;
  readonly searching: boolean;
  readonly compact: boolean;
  readonly onCreate: () => void;
}): ReactElement {
  if (compact) {
    return <div className="pages-panel__empty">{searching ? 'Nothing matches' : `No ${words.title.toLowerCase()} yet`}</div>;
  }
  const createLabel = words.kind === 'prefabs' ? 'Create prefab' : 'Create page';
  return (
    <div className="pages-panel__empty-state"
         data-test-id="pages-empty-state">
      <div className="pages-panel__empty-icon"
           aria-hidden="true">
        {words.kind === 'prefabs' ? EmptyPrefabsIcon : EmptyPagesIcon}
      </div>
      <h2 className="pages-panel__empty-title">
        {searching ? `No matching ${words.title.toLowerCase()}` : `No ${words.title.toLowerCase()} yet`}
      </h2>
      <p className="pages-panel__empty-desc">
        {searching
          ? 'Try clearing or shortening your search query.'
          : words.kind === 'prefabs'
            ? 'Create a reusable prefab to share blocks across multiple pages.'
            : 'Create your first page in this scope to start building.'}
      </p>
      {!searching ? (
        <button type="button"
                className="pages-panel__toolbar-btn pages-panel__toolbar-btn--primary"
                data-test-id="pages-empty-create"
                onClick={onCreate}>
          {PlusIcon}
          <span>{createLabel}</span>
        </button>
      ) : null}
    </div>
  );
}

function useVirtualWindow(scrollRef: RefObject<HTMLDivElement | null>, total: number): {
  readonly start: number;
  readonly end: number;
  readonly topPad: number;
  readonly bottomPad: number;
} {
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const measure = (): void => {
      setViewportHeight(el.clientHeight > 0 ? el.clientHeight : DEFAULT_VIEWPORT_HEIGHT);
      setScrollTop(el.scrollTop);
    };
    measure();
    const onScroll = (): void => setScrollTop(el.scrollTop);
    el.addEventListener('scroll', onScroll, { passive: true });
    const Observer = el.ownerDocument.defaultView?.ResizeObserver;
    const observer = Observer ? new Observer(measure) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer?.disconnect();
    };
  }, [scrollRef]);

  if (total <= VIRTUALIZE_THRESHOLD) {
    return { start: 0, end: total, topPad: 0, bottomPad: 0 };
  }
  const visibleCount = Math.ceil(viewportHeight / VIRTUAL_ROW_HEIGHT);
  const start = Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN);
  const end = Math.min(total, start + visibleCount + VIRTUAL_OVERSCAN * 2);
  return {
    start,
    end,
    topPad: start * VIRTUAL_ROW_HEIGHT,
    bottomPad: Math.max(0, (total - end) * VIRTUAL_ROW_HEIGHT),
  };
}

export function EntityListBody({
  words,
  compact,
  viewMode,
  searching,
  rankedCount,
  groups,
  treeRows,
  flatRows,
  expanded,
  folded,
  flashName,
  busyPanel,
  opener,
  scrollRef,
  registerEl,
  onCreate,
  onToggleExpanded,
  onExpandName,
  onToggleFold,
}: {
  readonly words: IEntityWords;
  readonly compact: boolean;
  readonly viewMode: TPagesViewMode;
  readonly searching: boolean;
  readonly rankedCount: number;
  readonly groups: readonly [string, readonly { item: IRouteVm; match: IPathMatch }[]][];
  readonly treeRows: readonly { node: IRouteTreeNode<IRouteVm>; depth: number }[];
  readonly flatRows: readonly { readonly route: IRouteVm; readonly lit: readonly number[] }[];
  readonly expanded: ReadonlySet<string>;
  readonly folded: ReadonlySet<string>;
  readonly flashName: string | null;
  readonly busyPanel: IPanelBusy;
  readonly opener: IDocOpener;
  readonly scrollRef: RefObject<HTMLDivElement | null>;
  readonly registerEl: (name: string, el: HTMLLIElement | null) => void;
  readonly onCreate: () => void;
  readonly onToggleExpanded: (name: string) => void;
  readonly onExpandName: (name: string) => void;
  readonly onToggleFold: (path: string) => void;
}): ReactElement {
  const useFlatMode = words.kind === 'prefabs' || viewMode === 'flat';
  const totalVirtualRows = useFlatMode ? flatRows.length : treeRows.length;
  const win = useVirtualWindow(scrollRef, compact ? 0 : totalVirtualRows);

  if (rankedCount === 0) {
    return (
      <PagesEmptyView words={words}
                      searching={searching}
                      compact={compact}
                      onCreate={onCreate} />
    );
  }
  if (compact) {
    return (
      <div className="pages-panel__groups"
           ref={scrollRef}>
        {groups.map(([key, entries]) => (
          <ul key={key}
              className="pages-panel__group"
              data-group={key}>
            {entries.map(({ item, match }) => (
              <RouteItem key={item.entity.name}
                         words={words}
                         busyPanel={busyPanel}
                         route={item}
                         text={item.pattern}
                         lit={searching ? match.indices : []}
                         tree={false}
                         depth={0}
                         expanded={expanded.has(item.entity.name)}
                         highlighted={flashName === item.entity.name}
                         onToggle={() => onToggleExpanded(item.entity.name)}
                         onExpand={() => onExpandName(item.entity.name)}
                         opener={opener}
                         registerEl={registerEl} />
            ))}
          </ul>
        ))}
      </div>
    );
  }
  if (useFlatMode) {
    const slice = flatRows.slice(win.start, win.end);
    return (
      <div className="pages-panel__groups"
           ref={scrollRef}>
        <ul className="pages-panel__group pages-panel__flat"
            data-test-id="pages-tree"
            data-view-mode={words.kind === 'prefabs' ? 'prefabs' : 'flat'}
            data-total-rows={flatRows.length}>
          {win.topPad > 0 ? <li className="pages-panel__virtual-spacer"
                                style={{ height: `${win.topPad}px` }}
                                aria-hidden="true" /> : null}
          {slice.map(({ route, lit }) => (
            <RouteItem key={route.entity.name}
                       words={words}
                       busyPanel={busyPanel}
                       route={route}
                       text={route.pattern}
                       lit={lit}
                       tree
                       showChevronColumn={false}
                       depth={0}
                       expanded={false}
                       highlighted={flashName === route.entity.name}
                       onToggle={() => undefined}
                       onExpand={() => undefined}
                       opener={opener}
                       registerEl={registerEl} />
          ))}
          {win.bottomPad > 0 ? <li className="pages-panel__virtual-spacer"
                                   style={{ height: `${win.bottomPad}px` }}
                                   aria-hidden="true" /> : null}
        </ul>
      </div>
    );
  }

  const slice = treeRows.slice(win.start, win.end);
  return (
    <div className="pages-panel__groups"
         ref={scrollRef}>
      <ul className="pages-panel__group pages-panel__tree"
          data-test-id="pages-tree"
          data-view-mode="tree"
          data-total-rows={treeRows.length}>
        {win.topPad > 0 ? <li className="pages-panel__virtual-spacer"
                              style={{ height: `${win.topPad}px` }}
                              aria-hidden="true" /> : null}
        {slice.map(({ node, depth }) => (node.route ? (
          <RouteItem key={node.path}
                     words={words}
                     busyPanel={busyPanel}
                     route={node.route}
                     text={node.segment}
                     lit={node.lit}
                     tree
                     showChevronColumn
                     hasChildren={node.children.length > 0}
                     branchFolded={!searching && folded.has(node.path)}
                     onToggleBranch={() => onToggleFold(node.path)}
                     depth={depth}
                     expanded={false}
                     highlighted={flashName === node.route.entity.name}
                     onToggle={() => undefined}
                     onExpand={() => undefined}
                     opener={opener}
                     registerEl={registerEl} />
        ) : (
          <FolderRow key={node.path}
                     node={node}
                     depth={depth}
                     folded={!searching && folded.has(node.path)}
                     onFold={() => onToggleFold(node.path)} />
        )))}
        {win.bottomPad > 0 ? <li className="pages-panel__virtual-spacer"
                                 style={{ height: `${win.bottomPad}px` }}
                                 aria-hidden="true" /> : null}
      </ul>
    </div>
  );
}
