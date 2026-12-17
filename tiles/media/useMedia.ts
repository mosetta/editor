import { useCallback, useEffect, useRef, useState } from 'react';
import { Errors } from '@mosetta/core';
import { useRoute } from '@mosetta/react';
import { useSelectedScope } from '../workbench/selectedScope';
import { WorkbenchAddress } from '../workbench/workbenchAddress';
import { DEFAULT_MEDIA_PAGE_SIZE, MediaLibraryClient } from './mediaModel';
import type { IMediaFilter, IMediaItem, IMediaUsage } from './mediaModel';

export interface IMediaPagesState {
  readonly status: 'loading' | 'ready' | 'failed';
  readonly items: readonly IMediaItem[];
  readonly totalCount: number;
  readonly nextCursor: string | null;
  readonly loadingMore: boolean;
  readonly message: string;
}

const INITIAL_STATE: IMediaPagesState = {
  status: 'loading',
  items: [],
  totalCount: 0,
  nextCursor: null,
  loadingMore: false,
  message: '',
};

/** Cursor-paginated media list hook coordinated with server-side filters and fuzzy search. */
export function useMediaPages(filter: IMediaFilter) {
  const [state, setState] = useState<IMediaPagesState>(INITIAL_STATE);
  const [reloadTick, setReloadTick] = useState(0);
  const nextCursorRef = useRef<string | null>(null);
  const loadingMoreRef = useRef(false);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  useEffect(() => {
    const controller = new AbortController();
    nextCursorRef.current = null;
    loadingMoreRef.current = false;
    setState((prev) => ({
      ...prev,
      status: 'loading',
      loadingMore: false,
      message: '',
    }));
    const run = (): void => {
      void MediaLibraryClient.listPage({
        limit: DEFAULT_MEDIA_PAGE_SIZE,
        query: filter.query,
        kind: filter.kind,
        publication: filter.publication,
        unused: filter.unused,
      }, controller.signal).then(
        (page) => {
          if (controller.signal.aborted) return;
          nextCursorRef.current = page.nextCursor;
          setState({
            status: 'ready',
            items: page.items,
            totalCount: page.totalCount,
            nextCursor: page.nextCursor,
            loadingMore: false,
            message: '',
          });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setState((prev) => ({
            ...prev,
            status: 'failed',
            loadingMore: false,
            message: Errors.toError(error).message,
          }));
        },
      );
    };
    // Debounce typed search queries gently while keeping filter toggles immediate.
    const delay = filter.query.trim().length > 0 ? 150 : 0;
    const timer = delay > 0 ? window.setTimeout(run, delay) : null;
    if (delay === 0) run();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      controller.abort();
    };
  }, [filter.query, filter.kind, filter.publication, filter.unused, reloadTick]);

  const loadMore = useCallback((): void => {
    const cursor = nextCursorRef.current;
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setState((prev) => ({ ...prev, loadingMore: true }));
    const active = filterRef.current;
    void MediaLibraryClient.listPage({
      limit: DEFAULT_MEDIA_PAGE_SIZE,
      cursor,
      query: active.query,
      kind: active.kind,
      publication: active.publication,
      unused: active.unused,
    }).then(
      (page) => {
        loadingMoreRef.current = false;
        nextCursorRef.current = page.nextCursor;
        setState((prev) => {
          const seen = new Set(prev.items.map((x) => x.resourceId));
          const appended = page.items.filter((x) => !seen.has(x.resourceId));
          return {
            status: 'ready',
            items: [...prev.items, ...appended],
            totalCount: page.totalCount,
            nextCursor: page.nextCursor,
            loadingMore: false,
            message: '',
          };
        });
      },
      () => {
        loadingMoreRef.current = false;
        setState((prev) => ({ ...prev, loadingMore: false }));
      },
    );
  }, []);

  const refresh = useCallback((): void => {
    setReloadTick((value) => value + 1);
  }, []);

  const patchItem = useCallback((updated: IMediaItem): void => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.resourceId === updated.resourceId ? updated : item)),
    }));
  }, []);

  const removeItem = useCallback((resourceId: string): void => {
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.resourceId !== resourceId),
      totalCount: Math.max(0, prev.totalCount - 1),
    }));
  }, []);

  return { state, loadMore, refresh, patchItem, removeItem };
}

type TMediaItemLoad = { state: 'loading' } | { state: 'failed'; message: string } | { state: 'ready'; item: IMediaItem | null };

/** Loads a single media asset by resourceId via action:'get' without scanning the library. */
export function useMediaItem(resourceId: string | null) {
  const [load, setLoad] = useState<TMediaItemLoad>({ state: 'loading' });
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (!resourceId) {
      setLoad({ state: 'ready', item: null });
      return undefined;
    }
    const controller = new AbortController();
    setLoad({ state: 'loading' });
    void MediaLibraryClient.get(resourceId, controller.signal).then(
      (item) => {
        if (!controller.signal.aborted) setLoad({ state: 'ready', item });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setLoad({ state: 'failed', message: Errors.toError(error).message });
      },
    );
    return () => controller.abort();
  }, [resourceId, request]);
  return { load, refresh: () => setRequest((value) => value + 1) };
}

export function readItemQueryParam(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('item');
  return value && value.trim() ? value.trim() : null;
}

export function syncItemQueryParam(resourceId: string | null): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const url = new URL(window.location.href);
  if (resourceId) url.searchParams.set('item', resourceId);
  else url.searchParams.delete('item');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

export function useMediaLinks() {
  const route = useRoute();
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, route?.path ?? '/workbench');
  const scope = useSelectedScope();
  return {
    media: (resourceId?: string) => WorkbenchAddress.scopeHref(WorkbenchAddress.pathOfView(base, { view: 'media', resourceId }).pathname, scope),
    usage: ({ kind, key, draftId, scopeId }: IMediaUsage) => {
      const { pathname, version } = WorkbenchAddress.pathOfView(base, { view: 'editor', kind, page: key, draftId });
      return WorkbenchAddress.scopeHref(`${pathname}?${new URLSearchParams(version)}`, scopeId);
    },
  };
}
