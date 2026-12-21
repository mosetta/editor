// Header with Feed/Playground switch, scrollable transcript with Telegram day dividers & welcome, and Composer island.
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import {
  ASSISTANT_FILE_ACCEPT,
  formatAttachmentSize,
} from './assistantAttachments';
import type { TComposerAttachment } from './assistantAttachments';
import { AssistantChatPresenter } from './assistantChat';
import type { IChatState } from './assistantChat';
import { AssistantDates } from './assistantDates';
import type { IAssistantWelcomeData } from './assistantDates';
import { AssistantFeedModel } from './assistantFeedModel';
import type { TAssistantMode } from './assistantFeedModel';
import { AssistantFeedStepCards } from './assistantFeedCards';
import { AssistantItem, AssistantSteps } from './assistantMessages';
import type { IOnboardingLine } from './assistantMessages';
import type { IOpenDoc } from './workbenchAddress';
import type { TResolvedLanguage } from './workbenchLanguage';

/** where the panel's parts are played: each a palette's action, at this site's own address (paletteRoles.ts) */
export interface IAssistantHost {
  readonly assistant: string;
  readonly conversations: boolean;
  readonly transcribeAction?: string | null;
}

export interface IAssistantPanelProps {
  readonly host: IAssistantHost;
  readonly starter?: string | null;
  readonly onboarding?: IOnboardingLine | null;
  readonly nav?: ReactNode;
}

const SendIcon = (
  <svg viewBox="0 0 16 16"
       aria-hidden="true">
    <path d="M8 13V3.5M3.8 7.4L8 3.2l4.2 4.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round" />
  </svg>
);

const StopIcon = (
  <svg viewBox="0 0 16 16"
       aria-hidden="true">
    <rect x="4.5"
          y="4.5"
          width="7"
          height="7"
          rx="1.2"
          fill="currentColor" />
  </svg>
);

const NewChatIcon = (
  <svg viewBox="0 0 16 16"
       width={14}
       height={14}
       aria-hidden="true">
    <path d="M8 3.25v9.5M3.25 8h9.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round" />
  </svg>
);

const HistoryClockIcon = (
  <svg viewBox="0 0 16 16"
       width={14}
       height={14}
       aria-hidden="true">
    <circle cx="8"
            cy="8"
            r="5.75"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4" />
    <path d="M8 4.75V8l2.25 1.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round" />
  </svg>
);

const AttachPlusIcon = (
  <svg viewBox="0 0 16 16"
       width={16}
       height={16}
       aria-hidden="true">
    <path d="M8 3v10M3 8h10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round" />
  </svg>
);

const FileDocIcon = (
  <svg viewBox="0 0 16 16"
       width={14}
       height={14}
       aria-hidden="true">
    <path d="M4 2.5h5.25L12.5 5.75V13.5H4V2.5zM9 2.5v3.5h3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinejoin="round" />
  </svg>
);

export function AssistantHeader({ mode, cost, hasItems, conversations, working, history, onModeChange, onStartOver, onToggleHistory }: {
  readonly mode: TAssistantMode;
  readonly cost: number;
  readonly hasItems: boolean;
  readonly conversations: boolean;
  readonly working: boolean;
  readonly history: boolean;
  readonly onModeChange: (mode: TAssistantMode) => void;
  readonly onStartOver: () => void;
  readonly onToggleHistory: () => void;
}): ReactElement {
  return (
    <div className="assistant__head">
      <span className="assistant__title">Assistant</span>
      <div className="assistant__mode-switch"
           role="group"
           aria-label="Assistant view mode"
           data-test-id="assistant-mode-switch">
        <button type="button"
                className={`assistant__mode-btn${mode === 'feed' ? ' assistant__mode-btn--on' : ''}`}
                data-test-id="assistant-mode-feed"
                aria-pressed={mode === 'feed'}
                onClick={() => onModeChange('feed')}>Feed</button>
        <button type="button"
                className={`assistant__mode-btn${mode === 'playground' ? ' assistant__mode-btn--on' : ''}`}
                data-test-id="assistant-mode-playground"
                aria-pressed={mode === 'playground'}
                onClick={() => onModeChange('playground')}>Playground</button>
      </div>
      {cost > 0 ? <span className="assistant__cost"
                        data-tooltip="What this conversation has cost">${cost.toFixed(3)}</span> : null}
      <button type="button"
              className="assistant__head-button"
              data-test-id="assistant-new"
              disabled={working || !hasItems}
              onClick={onStartOver}>
        {NewChatIcon}
        <span>New chat</span>
      </button>
      {conversations ? (
        <button type="button"
                className="assistant__head-button"
                data-test-id="assistant-history-open"
                aria-pressed={history}
                disabled={working}
                data-tooltip="Your earlier conversations on this site"
                onClick={onToggleHistory}>
          {HistoryClockIcon}
          <span>History</span>
        </button>
      ) : null}
    </div>
  );
}

export function AssistantMessageList({
  listRef,
  mode,
  chat,
  working,
  contentId,
  live,
  language,
  welcome,
  welcomeLoading,
  onOpenDoc,
  onPickOption,
  onRetry,
  onPickSuggestion,
}: {
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly mode: TAssistantMode;
  readonly chat: IChatState;
  readonly working: boolean;
  readonly contentId: string;
  readonly live: { readonly text: string; readonly key: string } | null;
  readonly language: TResolvedLanguage;
  readonly welcome: IAssistantWelcomeData | null;
  readonly welcomeLoading: boolean;
  readonly onOpenDoc: (doc: IOpenDoc) => void;
  readonly onPickOption: (text: string) => void;
  readonly onRetry: () => void;
  readonly onPickSuggestion: (suggestion: string) => void;
}): ReactElement {
  const canRetry = !working && AssistantFeedModel.lastUserPrompt(chat) !== null;
  const segments = chat.items.length ? AssistantChatPresenter.segments(chat.items) : [];
  let lastDayKey: string | null = null;

  return (
    <div className="assistant__list"
         ref={listRef}>
      {segments.length ? segments.map((segment) => {
        const ts = segment.kind === 'steps' ? segment.tools[0]?.createdAt : segment.item.createdAt;
        const dayKey = ts ? AssistantDates.dayKey(ts) : null;
        const showDivider = Boolean(dayKey && dayKey !== lastDayKey);
        if (dayKey) lastDayKey = dayKey;
        const divider = showDivider && ts ? (
          <div className="assistant__day-divider"
               data-test-id="assistant-day-divider">
            <span>{AssistantDates.formatDayLabel(ts, language)}</span>
          </div>
        ) : null;

        if (segment.kind === 'steps') {
          const card = mode === 'feed' ? AssistantFeedModel.cardOfSegment(segment.tools, chat.items, segment.key) : null;
          return (
            <Fragment key={segment.key}>
              {divider}
              <AssistantSteps tools={segment.tools} />
              {card ? (
                <AssistantFeedStepCards card={card}
                                        contentId={contentId}
                                        working={working}
                                        onOpen={onOpenDoc}
                                        onPick={onPickOption} />
              ) : null}
            </Fragment>
          );
        }
        if (segment.item.kind === 'error') {
          return (
            <Fragment key={segment.key}>
              {divider}
              <div className="assistant__error-row">
                <AssistantItem item={segment.item}
                               language={language} />
                {canRetry ? (
                  <button type="button"
                          className="assistant__retry"
                          data-test-id="assistant-retry"
                          onClick={onRetry}>Retry</button>
                ) : null}
              </div>
            </Fragment>
          );
        }
        return (
          <Fragment key={segment.key}>
            {divider}
            <AssistantItem item={segment.item}
                           language={language} />
          </Fragment>
        );
      }) : (
        <div className="assistant__empty"
             data-test-id="assistant-welcome"
             data-welcome-lang={welcome?.language ?? language}
             data-welcome-source={welcome?.source ?? 'loading'}>
          {welcomeLoading && !welcome ? (
            <div className="assistant__welcome-skeleton"
                 data-test-id="assistant-welcome-loading"
                 aria-busy="true">
              <span className="assistant__welcome-bar assistant__welcome-bar--wide" />
              <span className="assistant__welcome-bar assistant__welcome-bar--mid" />
              <div className="assistant__welcome-chips">
                <span className="assistant__welcome-chip-skel" />
                <span className="assistant__welcome-chip-skel" />
                <span className="assistant__welcome-chip-skel" />
              </div>
            </div>
          ) : welcome ? (
            <>
              <p className="assistant__welcome-greeting"
                 data-test-id="assistant-welcome-greeting">{welcome.greeting}</p>
              <div className="assistant__suggestions">
                {welcome.actions.map((suggestion) => (
                  <button key={suggestion}
                          type="button"
                          className="assistant__suggestion"
                          data-test-id="assistant-suggestion"
                          onClick={() => onPickSuggestion(suggestion)}>{suggestion}</button>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}
      {live ? (
        <div key={live.key}
             className="assistant__live"
             data-test-id="assistant-live"
             aria-live="polite">
          <span className="assistant__spinner" />
          <span className="assistant__live-text">{live.text}</span>
        </div>
      ) : null}
    </div>
  );
}

export function AssistantComposerForm({
  inputRef,
  draft,
  attachments,
  attachError,
  working,
  language,
  onDraft,
  onAddFiles,
  onRemoveAttachment,
  onSubmit,
  onStop,
}: {
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly draft: string;
  readonly attachments: readonly TComposerAttachment[];
  readonly attachError: string | null;
  readonly working: boolean;
  readonly language: TResolvedLanguage;
  readonly onDraft: (value: string) => void;
  readonly onAddFiles: (files: readonly File[]) => void;
  readonly onRemoveAttachment: (id: string) => void;
  readonly onSubmit: () => void;
  readonly onStop: () => void;
}): ReactElement {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  // Auto-grow the multi-line textarea smoothly up to 200px.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(200, Math.max(44, el.scrollHeight))}px`;
  }, [draft, inputRef]);

  const canSend = !working && (draft.trim().length > 0 || attachments.length > 0);
  const placeholder = working
    ? (language === 'ru' ? 'Ассистент работает…' : 'The assistant is working…')
    : (language === 'ru' ? 'Напишите, что изменить на сайте… (Ctrl+V для картинки)' : 'Ask anything about the site… (paste image or attach files)');

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) onSubmit();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files: File[] = [];
    for (const item of Array.from(event.clipboardData?.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      event.preventDefault();
      onAddFiles(files);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLFormElement>): void => {
    if (working) return;
    if (event.dataTransfer?.types?.includes('Files')) {
      event.preventDefault();
      if (!dragging) setDragging(true);
    }
  };

  const handleDrop = (event: DragEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setDragging(false);
    if (working) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) onAddFiles(files);
  };

  return (
    <form className="assistant__composer"
          onDragOver={handleDragOver}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onSubmit={(e) => {
            e.preventDefault();
            if (canSend) onSubmit();
          }}>
      {attachError ? (
        <p className="assistant__attach-error"
           role="alert"
           data-test-id="assistant-attach-error">{attachError}</p>
      ) : null}
      <div className={`assistant__island${dragging ? ' assistant__island--drop' : ''}`}
           data-test-id="assistant-composer-island">
        {attachments.length > 0 ? (
          <div className="assistant__attachments"
               data-test-id="assistant-attachments">
            {attachments.map((att) => (
              <div key={att.id}
                   className="assistant__attachment-chip"
                   data-test-id="assistant-attachment-chip"
                   data-attachment-kind={att.kind}>
                {att.kind === 'image' ? (
                  <img className="assistant__attachment-thumb"
                       src={att.dataUrl}
                       alt={att.name} />
                ) : (
                  <span className="assistant__attachment-icon"
                        aria-hidden="true">{FileDocIcon}</span>
                )}
                <span className="assistant__attachment-meta">
                  <span className="assistant__attachment-name"
                        title={att.name}>{att.name}</span>
                  <span className="assistant__attachment-size">{formatAttachmentSize(att.size)}</span>
                </span>
                <button type="button"
                        className="assistant__attachment-remove"
                        aria-label={`Remove ${att.name}`}
                        data-test-id="assistant-attachment-remove"
                        disabled={working}
                        onClick={() => onRemoveAttachment(att.id)}>×</button>
              </div>
            ))}
          </div>
        ) : null}
        <textarea ref={inputRef}
                  className="assistant__island-input"
                  data-test-id="assistant-input"
                  rows={2}
                  value={draft}
                  disabled={working}
                  placeholder={placeholder}
                  aria-label={language === 'ru' ? 'Сообщение ассистенту' : 'Message to assistant'}
                  onChange={(e) => onDraft(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste} />
        <div className="assistant__island-bar">
          <div className="assistant__island-left">
            <input ref={fileInputRef}
                   type="file"
                   multiple
                   accept={ASSISTANT_FILE_ACCEPT}
                   className="assistant__file-input"
                   data-test-id="assistant-file-input"
                   tabIndex={-1}
                   onChange={(e) => {
                     const files = Array.from(e.target.files ?? []);
                     e.target.value = '';
                     if (files.length > 0) onAddFiles(files);
                   }} />
            <button type="button"
                    className="assistant__icon assistant__icon--attach"
                    data-test-id="assistant-attach-btn"
                    aria-label={language === 'ru' ? 'Прикрепить картинку или текстовый файл' : 'Attach image or text file'}
                    data-tooltip={language === 'ru' ? 'Прикрепить картинку или файл' : 'Attach image or text file'}
                    disabled={working}
                    onClick={() => fileInputRef.current?.click()}>
              {AttachPlusIcon}
            </button>
          </div>
          <div className="assistant__island-right">
            {working ? (
              <button type="button"
                      className="assistant__icon assistant__icon--send"
                      data-test-id="assistant-stop"
                      aria-label="Stop"
                      data-tooltip="Stop"
                      onClick={onStop}>{StopIcon}</button>
            ) : (
              <button type="submit"
                      className="assistant__icon assistant__icon--send"
                      data-test-id="assistant-send"
                      aria-label="Send"
                      disabled={!canSend}>{SendIcon}</button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
