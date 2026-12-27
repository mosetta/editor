// Lightweight sidebar scope picker and shared scopes list hook (kept separate from ScopesView/ScopePage).
import { startTransition, useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useDi } from '@mosetta/react';
import { useRouter } from '@mosetta/react/internal';
import { windowEvents } from '@mosetta/runtime/dom';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import { useHostDescription } from '../workbench/projectInfo';
import { useSelectedScope } from '../workbench/selectedScope';
import { SidebarCache } from '../workbench/sidebarCache';
import { WorkbenchAddress } from '../workbench/workbenchAddress';
import { ensureScopesRepository } from './scopesRepository';
import type { IScopesShown, ScopesRepository } from './scopesRepository';

export const SCOPES_CHANGED = 'mosetta:scopes-changed';

export interface IScopesHookState {
  readonly path: string | null;
  readonly data: IScopesShown | null;
  readonly repository: ScopesRepository;
  readonly problem: string | null;
  readonly reload: () => Promise<IScopesShown | null>;
}

export function useScopes(): IScopesHookState {
  const { info, known } = useHostDescription();
  const repository = ensureScopesRepository(useDi(DI_CONTAINER_TOKEN));
  const path = info?.capabilities.scopes ?? null;
  const [data, setData] = useState<IScopesShown | null>(() => SidebarCache.read()?.scopes ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!path) return null;
    const next = await repository.list(path);
    SidebarCache.write({ scopes: next });
    startTransition(() => {
      setData(next);
      setProblem(null);
    });
    return next;
  }, [path, repository]);
  useEffect(() => {
    let alive = true;
    const load = (): void => {
      if (path) {
        void repository.list(path).then((next) => {
          if (alive) {
            SidebarCache.write({ scopes: next });
            startTransition(() => {
              setData(next);
              setProblem(null);
            });
          }
        }).catch((error: unknown) => {
          if (alive) setProblem(Errors.toError(error).message);
        });
      }
    };
    load();
    const stop = windowEvents.on(SCOPES_CHANGED, load);
    return () => {
      alive = false;
      stop();
    };
  }, [path, repository]);
  return { path, data, repository, problem: known && !path ? 'This host does not provide scope management.' : problem, reload };
}

export function ScopePicker(): ReactElement | null {
  const { path, data, problem } = useScopes();
  const selected = useSelectedScope();
  const router = useRouter();
  if (!data) {
    if (problem) {
      if (!path) return null;
      return (
        <p className="wb-note"
           role="status">Scopes unavailable</p>
      );
    }
    return (
      <div className="workbench__scope workbench__scope--loading"
           aria-hidden="true"
           data-test-id="workbench-scope-placeholder">
        <span>Scope</span>
        <span className="workbench__scope-skel" />
      </div>
    );
  }
  const options = [
    ...(!data.scopes.some((scope) => scope.id === selected) ? [{ value: selected, label: 'Unavailable scope' }] : []),
    ...data.scopes.map((scope) => ({ value: scope.id, label: scope.title })),
  ];
  return (
    <label className="workbench__scope"
           data-test-id="workbench-scope-picker">
      <span>Scope</span>
      <Select className="wb-input"
              ariaLabel="Selected resource scope"
              searchable
              value={selected}
              options={options}
              onChange={(nextScope) => {
                const href = WorkbenchAddress.scopeHref(`${window.location.pathname}${window.location.search}`, nextScope);
                void router.navigate(href).then((moved) => {
                  if (!moved) window.location.assign(href);
                });
              }} />
    </label>
  );
}
