import { useEffect, useState } from 'react';
import { Errors } from '@mosetta/core';
import { useRoute } from '@mosetta/react';
import { useSelectedScope } from '../workbench/selectedScope';
import { WorkbenchAddress } from '../workbench/workbenchAddress';
import type { IMediaItem, IMediaUsage } from './mediaModel';
import { MediaLibraryClient } from './mediaModel';

type TMediaState = { state: 'loading' } | { state: 'failed'; message: string } | { state: 'ready'; items: readonly IMediaItem[] };

export function useMediaList() {
  const [load, setLoad] = useState<TMediaState>({ state: 'loading' });
  const [request, setRequest] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad({ state: 'loading' });
    void MediaLibraryClient.list(controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) setLoad({ state: 'ready', items });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setLoad({ state: 'failed', message: Errors.toError(error).message });
      },
    );
    return () => controller.abort();
  }, [request]);
  return { load, refresh: () => setRequest((value) => value + 1) };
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
