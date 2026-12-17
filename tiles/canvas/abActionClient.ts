// Typed async client over ServerDataManager for A/B draft rollouts and @mosetta/experiments actions.
import type { DiContainer } from '@mosetta/di';
import type { IContentMutationTarget, ILoadedDraft, IPageDoc, TContentKind } from '@mosetta/content';
import type { ITileReference } from '@mosetta/core';
import { fullServerTileId } from '@mosetta/server-action/core';
import { ensureServerActionClient, SERVER_DATA_MANAGER } from '@mosetta/server-action/client';
import type { TContentActionResult } from '../content/contentCommon';
import { createPageDraftToken, loadPageDraftToken, savePageDraftToken } from '../content/contentCommon';
import { EXPERIMENTS_PALETTE } from './abTestingModel';

export type TActionCallResult<T>
  = | { readonly ok: true; readonly data: T }
    | { readonly ok: false; readonly code: string; readonly message: string };

export interface INewExperimentInput {
  readonly key: string;
  readonly status: 'draft' | 'running';
  readonly weights: { readonly A: number; readonly B: number; readonly C: number };
}

function invokeManual<TIn, TOut>(
  di: DiContainer,
  options: { readonly fullId: string; readonly actionName: string; readonly invalidates?: readonly string[] },
  input: TIn,
): Promise<TActionCallResult<TOut>> {
  ensureServerActionClient(di);
  const manager = di.getByToken(SERVER_DATA_MANAGER);
  const handle = manager.createManual<TIn, TOut>({
    fullId: options.fullId,
    actionName: options.actionName,
    invalidates: options.invalidates ?? [],
  });
  return new Promise((resolve) => {
    const unsubscribe = handle.subscribe(() => {
      const snap = handle.snapshot();
      if (snap.isLoading()) return;
      unsubscribe();
      if (snap.isSuccess()) {
        resolve({ ok: true, data: snap.serverData });
        return;
      }
      if (snap.isError()) {
        resolve({ ok: false, code: snap.serverError.code, message: snap.serverError.message || snap.serverError.code });
        return;
      }
      resolve({ ok: false, code: 'UNKNOWN', message: 'The action did not return a result.' });
    });
    handle.snapshot().start!(input);
  });
}

function randomSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  }
  return `ab${Date.now().toString(36)}`;
}

function unwrapContentResult<T>(res: TActionCallResult<TContentActionResult<T>>): TActionCallResult<T> {
  if (!res.ok) return res;
  if (!res.data.ok) return { ok: false, code: res.data.code, message: res.data.message || res.data.code };
  return { ok: true, data: res.data };
}

/** Runs editor content mutations and optional @mosetta/experiments actions through ServerDataManager. */
export class AbActionClient {
  static contentModuleId(self: ITileReference): string {
    return fullServerTileId({ namespace: self.namespace, version: self.version, name: 'content' });
  }

  static experimentsModuleId(version: string): string {
    return fullServerTileId({ namespace: EXPERIMENTS_PALETTE, version, name: 'experiments' });
  }

  static async saveDraft(
    di: DiContainer,
    self: ITileReference,
    input: { readonly name: string; readonly target: IContentMutationTarget; readonly draftId: string; readonly page: IPageDoc; readonly kind: TContentKind },
  ): Promise<TActionCallResult<{ warnings: string[] }>> {
    const res = await invokeManual<typeof input, TContentActionResult<{ warnings: string[] }>>(
      di,
      { fullId: AbActionClient.contentModuleId(self), actionName: savePageDraftToken.actionName, invalidates: savePageDraftToken.invalidates },
      input,
    );
    return unwrapContentResult(res);
  }

  static async createDraft(
    di: DiContainer,
    self: ITileReference,
    input: { readonly name: string; readonly target: IContentMutationTarget; readonly fromRev: number; readonly kind: TContentKind },
  ): Promise<TActionCallResult<{ draftId: string; target: IContentMutationTarget }>> {
    const res = await invokeManual<typeof input, TContentActionResult<{ draftId: string; target: IContentMutationTarget }>>(
      di,
      { fullId: AbActionClient.contentModuleId(self), actionName: createPageDraftToken.actionName, invalidates: createPageDraftToken.invalidates },
      input,
    );
    return unwrapContentResult(res);
  }

  static async loadDraft(
    di: DiContainer,
    self: ITileReference,
    input: { readonly name: string; readonly draftId: string; readonly kind: TContentKind },
  ): Promise<TActionCallResult<{ draft: ILoadedDraft<IPageDoc>; target: IContentMutationTarget }>> {
    const res = await invokeManual<typeof input, TContentActionResult<{ draft: ILoadedDraft<IPageDoc>; target: IContentMutationTarget }>>(
      di,
      { fullId: AbActionClient.contentModuleId(self), actionName: loadPageDraftToken.actionName },
      input,
    );
    return unwrapContentResult(res);
  }

  static listExperimentKeys(di: DiContainer, experimentsVersion: string): Promise<TActionCallResult<string[]>> {
    return invokeManual<Record<string, never>, string[]>(
      di,
      { fullId: AbActionClient.experimentsModuleId(experimentsVersion), actionName: 'experimentKeys' },
      {},
    );
  }

  static createExperiment(
    di: DiContainer,
    experimentsVersion: string,
    input: INewExperimentInput,
  ): Promise<TActionCallResult<{ readonly key: string }>> {
    const payload = {
      key: input.key,
      revision: 0,
      status: input.status,
      weights: input.weights,
      salt: randomSalt(),
      ttlSec: 86400,
      countries: [] as string[],
      languages: [] as string[],
      device: 'any' as const,
      audience: 'any' as const,
      utmKey: 'utm_source' as const,
      utmValue: '',
    };
    return invokeManual<typeof payload, { readonly key: string }>(
      di,
      { fullId: AbActionClient.experimentsModuleId(experimentsVersion), actionName: 'saveExperiment', invalidates: [EXPERIMENTS_PALETTE] },
      payload,
    );
  }
}
