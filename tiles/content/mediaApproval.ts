import { useEffect, useRef, useState } from 'react';
import type { IContentMutationTarget, TContentKind } from '@mosetta/content';
import { parseMediaReference } from '@mosetta/content/media';
import { EditorRequestError } from '../../src/errors';
import { useHostDescription } from '../workbench/projectInfo';

export interface IPublicationDraft {
  readonly name: string;
  readonly kind: TContentKind;
  readonly draftId: string;
  readonly target: IContentMutationTarget;
}

interface IMediaFile {
  readonly reference: string;
  readonly title: string;
  readonly type: string;
}

interface IMediaStatus {
  readonly reference: string;
  readonly title: string;
  readonly published: boolean;
}

interface IMediaPlan {
  readonly revision: string;
  readonly files: readonly IMediaFile[];
  readonly statuses?: readonly IMediaStatus[];
  readonly error?: 'changed' | 'failed';
}

interface IMediaApproval {
  readonly files: readonly IMediaFile[];
  readonly statuses: readonly IMediaStatus[];
  readonly error: string | null;
  readonly checking: boolean;
  readonly publishing: boolean;
  readonly retry: boolean;
  confirm(publish: (seq?: number) => void): void;
}

const changed = 'The draft or its files changed. Review the current list before publishing.';

/** Only the server determines which saved files need consent. Echo precisely the reviewed set. */
async function requestPlan(draft: IPublicationDraft, signal: AbortSignal, reviewed?: IMediaPlan): Promise<IMediaPlan> {
  const approval = reviewed && { revision: reviewed.revision, references: reviewed.files.map(file => file.reference) };
  const response = await fetch('/__mosetta__/media/approval', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...draft, approval }), signal,
  });
  if (!response.ok) throw new EditorRequestError('Cannot check draft files', response.status);
  const plan = await response.json() as IMediaPlan;
  if (!/^[1-9]\d*$/.test(plan.revision) || !Number.isSafeInteger(Number(plan.revision))
    || !Array.isArray(plan.files) || plan.files.some(file => !parseMediaReference(file.reference) || typeof file.type !== 'string')) {
    throw new EditorRequestError('Invalid draft media response');
  }
  return { ...plan, files: [...new Map(plan.files.map(file => [file.reference, file])).values()] };
}

function requestError(error: unknown): string {
  if (error instanceof EditorRequestError && error.status === 403) return 'You do not have permission to publish these files.';
  return 'Could not verify the files. Check their current status before trying again.';
}

export function useMediaApproval(draft: IPublicationDraft, pageError: string | null): IMediaApproval {
  const host = useHostDescription();
  const enabled = Boolean(host.info?.capabilities.media);
  const [plan, setPlan] = useState<IMediaPlan>();
  const [problem, setProblem] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [statuses, setStatuses] = useState<readonly IMediaStatus[]>([]);
  const request = useRef<AbortController | null>(null);
  const { name, kind, draftId, target } = draft;
  const { resourceId, incarnation, accessVersion } = target;

  useEffect(() => {
    if (pageError === 'CONFLICT') setRetry(value => value + 1);
  }, [pageError]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    request.current = controller;
    setPublishing(false);
    setPlan(undefined);
    setProblem(null);
    const current = { name, kind, draftId, target: { resourceId, incarnation, accessVersion } };
    void requestPlan(current, controller.signal).then(result => {
      if (!controller.signal.aborted) setPlan(result);
    }).catch(error => {
      if (!controller.signal.aborted) setProblem(requestError(error));
    });
    return () => controller.abort();
  }, [enabled, name, kind, draftId, resourceId, incarnation, accessVersion, retry]);

  const checking = !host.known || (enabled && !plan && !problem);
  return {
    files: plan?.files ?? [],
    statuses,
    error: problem ?? (plan?.error === 'changed' || pageError === 'CONFLICT' ? changed
      : plan?.error ? 'Some files could not be published. Your draft is saved.' : null),
    checking, publishing, retry: Boolean(problem),
    confirm(publish) {
      if (checking || publishing) return;
      if (problem) return setRetry(value => value + 1);
      if (!enabled) return publish();
      const signal = request.current?.signal;
      if (!signal || signal.aborted || !plan) return;
      if (!plan.files.length) return publish(Number(plan.revision));
      setPublishing(true);
      void requestPlan(draft, signal, plan).then(result => {
        if (signal.aborted) return;
        setPlan(result);
        setStatuses(result.statuses ?? []);
        if (!result.error && result.revision === plan.revision && !result.files.length) publish(Number(plan.revision));
      }).catch(error => {
        if (!signal.aborted) setProblem(requestError(error));
      }).finally(() => {
        if (!signal.aborted) setPublishing(false);
      });
    },
  };
}
