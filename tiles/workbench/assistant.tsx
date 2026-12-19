/**
 * @ui-surface workbench.assistant — Fullscreen conversational AI assistant in Workbench (/workbench/assistant)
 * @ui-case workbench.assistant.feed-and-playground — Fullscreen /workbench/assistant defaults to Feed with pinned inline preview cards, switches to Playground with shared history, supports error retry, and removes compact floating drawer and Cmd/Ctrl+J
 * @ui-case workbench.assistant.pending-capabilities-notice — Assistant workspace surfaces palettes awaiting capability approval with a direct Tile palettes link and passes them in turn context
 * @ui-case workbench.assistant.onboarding-build [browser] — Live onboarding assistant builds and publishes initial site from /workbench/assistant
 */
// Fullscreen Assistant room at `/workbench/assistant`: defaults to Feed mode with step-pinned
// inline preview cards, and switches in 1 click to Playground (chat + live stage) sharing one thread.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useComponent, useDi, useDiOptional, useRoute } from '@mosetta/react';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { fullServerTileId } from '@mosetta/server-action/core';
import { useServerAction, useServerActionCall } from '@mosetta/react/server-action';
import { ROUTER_TOKEN } from '@mosetta/runtime/client';
import type { IRouter } from '@mosetta/runtime/client';
import type { IComposerHandle } from '@mosetta/ui';
import '@mosetta/ui/composer.css';
import { listComponentsToken } from '../content/contentCommon';
import { pendingCapabilitiesContextOf, useCatalogPendingCapabilities } from '../content/palettePendingCapabilities';
import type { IPendingPaletteCapability } from '../content/palettePendingCapabilities';
import { keepConversationToken } from '../memory/memoryCommon';
import { PaletteRoleActions } from './paletteRoles';
import { WorkbenchAddress } from './workbenchAddress';
import { WORKSPACE_TOKEN } from './workspace';
import { AssistantChatModel, AssistantChatPresenter, EMPTY_CHAT } from './assistantChat';
import type { IChatState } from './assistantChat';
import { AssistantFeedModel } from './assistantFeedModel';
import type { TAssistantMode } from './assistantFeedModel';
import { AssistantStage } from './assistantStageView';
import { AssistantHistory, OnboardingLine } from './assistantMessages';
import type { IOnboardingLine } from './assistantMessages';
import { AssistantComposerForm, AssistantHeader, AssistantMessageList } from './assistantPanelParts';
import type { IAssistantHost, IAssistantPanelProps } from './assistantPanelParts';
import { AssistantTabStorage, AssistantTurnRunner } from './assistantTurnRunner';
import './assistant.css';

export type { IAssistantHost, IAssistantPanelProps, IOnboardingLine, TAssistantMode };

function PendingCapabilitiesBanner({ pending, router, basePath }: {
  readonly pending: readonly IPendingPaletteCapability[];
  readonly router: IRouter | null;
  readonly basePath: string;
}): ReactElement | null {
  if (!pending.length) return null;
  const target = pending[0];
  const palettesPath = WorkbenchAddress.pathOfView(basePath, { view: 'distributions' }).pathname;
  const href = `${palettesPath}?${new URLSearchParams({ palette: target.palette }).toString()}`;
  const label = pending.length === 1
    ? `${target.title} needs approval for ${target.capabilities.join(', ')}${target.actions.length ? ` (blocks ${target.actions.join(', ')})` : ''}.`
    : `${pending.length} palettes need capability approval (${pending.map((item) => item.title).join(', ')}).`;
  return (
    <div className="assistant__consent-banner"
         role="status"
         data-test-id="assistant-pending-capabilities">
      <span className="wb-pill wb-pill--warn">Approval required</span>
      <span className="assistant__consent-text">{label}</span>
      <a className="assistant__consent-link"
         href={href}
         data-test-id="assistant-pending-capabilities-link"
         onClick={(event) => {
           if (router?.active && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
             event.preventDefault();
             void router.navigate(href);
           }
         }}>Review in Tile palettes →</a>
    </div>
  );
}

function useAssistantController({ host, starter, onboarding }: {
  readonly host: IAssistantHost;
  readonly starter?: string | null;
  readonly onboarding?: IOnboardingLine | null;
}) {
  const keep = useServerActionCall(keepConversationToken);
  const catalog = useServerAction({ token: listComponentsToken, input: {} });
  const di = useDi(DI_CONTAINER_TOKEN);
  const workspace = useDiOptional(WORKSPACE_TOKEN) ?? null;
  const router = useDiOptional(ROUTER_TOKEN) ?? null;
  const route = useRoute() ?? null;
  const reference = useComponent().reference;
  const contentId = fullServerTileId({ namespace: reference.namespace, version: reference.version, name: 'content' });
  const distributions = catalog.isSuccess() && catalog.serverData.ok ? (catalog.serverData.distributions ?? null) : null;
  const pendingCapabilities = useCatalogPendingCapabilities(distributions);
  const pendingContext = useMemo(() => pendingCapabilitiesContextOf(pendingCapabilities), [pendingCapabilities]);
  const liveCtx = useRef({ workspace, route, router, pendingCapabilities: pendingContext });
  liveCtx.current = { workspace, route, router, pendingCapabilities: pendingContext };
  const runner = useMemo(() => new AssistantTurnRunner(di, contentId, () => liveCtx.current), [di, contentId]);
  useEffect(() => () => runner.dispose(), [runner]);

  const [mode, setModeState] = useState<TAssistantMode>(() => (
    typeof window === 'undefined' ? 'feed' : AssistantFeedModel.readMode(window.location.search, window.localStorage)
  ));
  const [chat, setChat] = useState<IChatState>(AssistantTabStorage.read);
  const [draft, setDraft] = useState('');
  const [dictating, setDictating] = useState(false);
  const [working, setWorking] = useState(false);
  const [history, setHistory] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const composer = useRef<IComposerHandle>(null);
  const transcribe = useMemo(() => (host.transcribeAction ? PaletteRoleActions.transcribe(host.transcribeAction) : null), [host.transcribeAction]);

  const setMode = useCallback((next: TAssistantMode): void => {
    setModeState(next);
    if (typeof window !== 'undefined') AssistantFeedModel.writeMode(next, window);
  }, []);

  useEffect(() => AssistantTabStorage.write(chat), [chat]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.items, chat.live, mode]);

  const send = useCallback(async (typed: string, options?: { readonly task?: string; readonly fromComposer?: boolean }): Promise<void> => {
    if (working) return;
    const message = (options?.fromComposer && composer.current ? await composer.current.finish() : typed).trim();
    if (!message) return;
    if (options?.fromComposer) setDraft('');
    setWorking(true);
    const controller = new AbortController();
    abort.current = controller;
    const baseState = AssistantChatModel.withUserMessage(chat.id ? chat : { ...chat, id: AssistantTabStorage.newConversationId() }, message, options?.task);
    setChat(baseState);
    const { state } = await runner.runTurn({
      endpoint: host.assistant,
      initialState: baseState,
      message,
      onboarding: Boolean(onboarding),
      signal: controller.signal,
      onState: setChat,
    });
    abort.current = null;
    setWorking(false);
    if (host.conversations && state.id && state.items.length) {
      void keep({ id: state.id, title: AssistantChatPresenter.conversationTitleOf(state), state }).catch(() => undefined);
    }
  }, [chat, host, keep, onboarding, runner, working]);

  const started = useRef(false);
  useEffect(() => {
    if (!starter || started.current || working) return;
    started.current = true;
    void send(starter, { task: AssistantTabStorage.taskTitleOf(onboarding?.from ?? null) });
  }, [starter, send, working, onboarding]);

  const retryLast = useCallback((): void => {
    const prompt = AssistantFeedModel.lastUserPrompt(chat);
    if (prompt) void send(prompt);
  }, [chat, send]);

  const basePath = WorkbenchAddress.basePathOf(route?.pattern ?? null, route?.path ?? '/workbench');

  return {
    contentId, runner, router, basePath, pendingCapabilities, mode, setMode, chat, setChat, draft, setDraft, dictating, setDictating,
    working, history, setHistory, abort, list, composer, transcribe, send, retryLast,
  };
}

export function AssistantPanel({ host, starter, onboarding, nav }: IAssistantPanelProps): ReactElement {
  const s = useAssistantController({ host, starter, onboarding });
  const live = AssistantChatPresenter.liveLine(s.chat, s.working);
  const conversation = (
    <>
      <AssistantHeader mode={s.mode}
                       cost={s.chat.cost}
                       hasItems={s.chat.items.length > 0}
                       conversations={host.conversations}
                       working={s.working}
                       history={s.history}
                       onModeChange={s.setMode}
                       onStartOver={() => {
                         if (s.working) return;
                         s.setChat(EMPTY_CHAT);
                         s.setHistory(false);
                       }}
                       onToggleHistory={() => s.setHistory(!s.history)} />
      <PendingCapabilitiesBanner pending={s.pendingCapabilities}
                                 router={s.router}
                                 basePath={s.basePath} />
      {onboarding ? <OnboardingLine line={onboarding}
                                    items={s.chat.items}
                                    working={s.working} /> : null}
      {s.history && host.conversations ? (
        <AssistantHistory current={s.chat.id ?? null}
                          onClose={() => s.setHistory(false)}
                          onOpen={(state) => {
                            s.setChat(state);
                            s.setHistory(false);
                          }} />
      ) : (
        <AssistantMessageList listRef={s.list}
                              mode={s.mode}
                              chat={s.chat}
                              working={s.working}
                              contentId={s.contentId}
                              live={live}
                              onOpenDoc={(doc) => s.runner.openDraft(doc)}
                              onPickOption={(text) => void s.send(text)}
                              onRetry={s.retryLast}
                              onPickSuggestion={(suggestion) => {
                                s.setDraft(suggestion);
                                s.composer.current?.focus();
                              }} />
      )}
      <AssistantComposerForm composerRef={s.composer}
                             draft={s.draft}
                             working={s.working}
                             dictating={s.dictating}
                             transcribe={s.transcribe}
                             onDraft={s.setDraft}
                             onDictating={s.setDictating}
                             onSubmit={() => void s.send(s.draft, { fromComposer: true })}
                             onStop={() => s.abort.current?.abort()} />
    </>
  );

  return (
    <section className={`assistant assistant--studio assistant--${s.mode}`}
             data-test-id="assistant-panel"
             data-mode={s.mode}
             data-working={s.working || undefined}>
      <div className="assistant__chat"
           data-test-id="assistant-chat">
        {nav}
        {conversation}
      </div>
      {s.mode === 'playground' ? (
        <AssistantStage chat={s.chat}
                        working={s.working}
                        contentId={s.contentId}
                        onOpen={(doc) => s.runner.openDraft(doc)}
                        onPick={(text) => void s.send(text)} />
      ) : null}
    </section>
  );
}
