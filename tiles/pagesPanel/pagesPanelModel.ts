// Pure domain types and view-model helpers for PagesPanel.
import type { TContentKind } from '@mosetta/content';
import { previewOpenHref } from '@mosetta/content/preview';
import type { IPageDraftListItem, IPageListEntry } from '../content/contentCommon';
import {
  API_SEGMENT,
  DISTRIBUTIONS_SEGMENT,
  DOMAINS_SEGMENT,
  MEDIA_SEGMENT,
  MEMORY_SEGMENT,
  PEOPLE_SEGMENT,
  ROLES_SEGMENT,
  SCOPES_SEGMENT,
  SECRETS_SEGMENT,
} from '../workbench/workbenchAddress';
import type { TWorkbenchView } from '../workbench/workbenchAddress';
import { PagesSearch } from './pagesSearch';
import type { IPathMatch } from './pagesSearch';
import type { IRouteTreeNode } from './routeTree';

export const PAGES_SEARCH_PARAM = 'pagesSearch';
export const PAGES_VIEW_MODE_KEY = 'mosetta.workbench.pagesViewMode';
export const LISTING_WAIT_MS = 5000;
export const TAG_GAP = 4;
export const LOCKED_TOOLTIP = 'The platform\'s page: it updates with the platform, so it cannot be edited, republished or deleted here';

export type TPagesViewMode = 'tree' | 'flat';

export interface IEntityWords {
  readonly kind: TContentKind;
  readonly noun: string;
  readonly title: string;
  readonly searchParam: string;
}

export const PAGE_WORDS: IEntityWords = { kind: 'pages', noun: 'page', title: 'Pages', searchParam: PAGES_SEARCH_PARAM };
export const PREFAB_WORDS: IEntityWords = { kind: 'prefabs', noun: 'prefab', title: 'Prefabs', searchParam: 'prefabsSearch' };

export interface IPagesPanelSettings {
  readonly kind?: TContentKind;
  readonly compact?: boolean;
  readonly kindParam?: string;
}

export interface IRouteVm {
  readonly entity: IPageListEntry;
  readonly pattern: string;
}

export interface IPanelBusy {
  begin(): void;
  end(changed: boolean): void;
}

export interface IRevisionEntry {
  readonly rev: number;
  readonly status: string;
}

/** Pure view-model transformations for the pages/prefabs panel. */
export class PagesPanelModel {
  static routeVmOf(entity: IPageListEntry, kind: TContentKind): IRouteVm {
    if (kind === 'prefabs') return { entity, pattern: entity.name };
    const draftPattern = entity.drafts.find((draft) => draft.pattern !== null)?.pattern ?? null;
    return { entity, pattern: entity.livePattern ?? draftPattern ?? `/${entity.name}` };
  }

  static versionsOf(entity: IPageListEntry): { revisions: IRevisionEntry[]; drafts: IPageDraftListItem[] } {
    const revisions = Object.entries(entity.meta.versions)
      .map(([rev, status]) => ({ rev: Number(rev), status }))
      .sort((a, b) => a.rev - b.rev);
    const drafts = [...entity.drafts].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { revisions, drafts };
  }

  static draftLabel(draft: IPageDraftListItem): string {
    return draft.title ?? draft.id.slice(0, 8);
  }

  static previewHrefOf(options: {
    readonly kind: TContentKind;
    readonly pattern: string;
    readonly name: string;
    readonly token: string;
  }): string {
    const { kind, pattern, name, token } = options;
    const safePath = kind === 'prefabs' ? pattern : PagesPanelModel.safeLiveHref(pattern);
    return previewOpenHref(`${kind === 'prefabs' ? `prefab.${name}` : name}.${token}`, safePath);
  }

  static isConcreteRoute(pattern: string): boolean {
    return !pattern.includes('{');
  }

  /** True when `pattern` is a valid site-relative page route without leading or repeated slashes (`//`). */
  static isValidPageRoute(pattern: string): boolean {
    if (!pattern || pattern.length > 2000 || /[\s\\#]/.test(pattern)) return false;
    const queryAt = pattern.indexOf('?');
    const pathPart = queryAt === -1 ? pattern : pattern.slice(0, queryAt);
    return pathPart.startsWith('/') && !pathPart.includes('//');
  }

  /** Returns a safe same-origin single-leading-slash href, never a protocol-relative `//host` URL. */
  static safeLiveHref(pattern: string): string {
    const queryAt = pattern.indexOf('?');
    const rawPath = queryAt === -1 ? pattern : pattern.slice(0, queryAt);
    const query = queryAt === -1 ? '' : pattern.slice(queryAt);
    const cleanPath = '/' + rawPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/');
    return `${cleanPath}${query}`;
  }

  static groupRankedRoutes(
    ranked: readonly { item: IRouteVm; match: IPathMatch }[],
    kind: TContentKind,
  ): Array<[string, Array<{ item: IRouteVm; match: IPathMatch }>]> {
    const byKey = new Map<string, Array<{ item: IRouteVm; match: IPathMatch }>>();
    for (const entry of ranked) {
      const key = kind === 'prefabs' ? '' : PagesSearch.groupKeyOf(entry.item.pattern);
      const bucket = byKey.get(key);
      if (bucket) bucket.push(entry);
      else byKey.set(key, [entry]);
    }
    return [...byKey.entries()];
  }

  static flattenTreeRows(
    tree: readonly IRouteTreeNode<IRouteVm>[],
    folded: ReadonlySet<string>,
    searching: boolean,
  ): Array<{ node: IRouteTreeNode<IRouteVm>; depth: number }> {
    const rows: Array<{ node: IRouteTreeNode<IRouteVm>; depth: number }> = [];
    const walk = (nodes: readonly IRouteTreeNode<IRouteVm>[], depth: number): void => {
      for (const node of nodes) {
        rows.push({ node, depth });
        if (searching || !folded.has(node.path)) walk(node.children, depth + 1);
      }
    };
    walk(tree, 0);
    return rows;
  }

  /** Flattens a route tree into concrete route items in depth-first hierarchical order (no folder rows). */
  static flattenHierarchicalRoutes(
    tree: readonly IRouteTreeNode<IRouteVm>[],
    matches: ReadonlyMap<IRouteVm, IPathMatch | null>,
  ): Array<{ readonly route: IRouteVm; readonly lit: readonly number[] }> {
    const rows: Array<{ readonly route: IRouteVm; readonly lit: readonly number[] }> = [];
    const walk = (nodes: readonly IRouteTreeNode<IRouteVm>[]): void => {
      for (const node of nodes) {
        if (node.route) rows.push({ route: node.route, lit: matches.get(node.route)?.indices ?? [] });
        walk(node.children);
      }
    };
    walk(tree);
    return rows;
  }

  static segmentOfView(view: TWorkbenchView | null): string | undefined {
    if (!view) return undefined;
    switch (view.view) {
      case 'list':
      case 'editor':
        return view.kind;
      case 'distributions':
        return DISTRIBUTIONS_SEGMENT;
      case 'api':
        return API_SEGMENT;
      case 'scopes':
        return SCOPES_SEGMENT;
      case 'people':
        return PEOPLE_SEGMENT;
      case 'roles':
        return ROLES_SEGMENT;
      case 'secrets':
        return SECRETS_SEGMENT;
      case 'media':
        return MEDIA_SEGMENT;
      case 'domains':
        return DOMAINS_SEGMENT;
      case 'memory':
        return MEMORY_SEGMENT;
      case 'home':
      case 'studio':
      case 'extension':
        return undefined;
    }
  }
}
