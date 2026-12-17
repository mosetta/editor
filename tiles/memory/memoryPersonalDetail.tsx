// Detail transcript view for a selected personal assistant conversation.
import type { ReactElement } from 'react';
import { Link } from '@mosetta/react';
import { SafeMarkdownView } from '@mosetta/app-kit/markdown';
import '@mosetta/app-kit/markdown.css';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import type { IConversationHead, IKeptConversation } from './memoryCommon';
import { MemoryModel } from './memoryModel';

export type TConversationDetailState
  = | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly id: string }
  | { readonly status: 'ready'; readonly conversation: IKeptConversation | null }
  | { readonly status: 'error'; readonly message: string };

export interface IPersonalDetailProps {
  readonly selectedHead: IConversationHead | null;
  readonly detail: TConversationDetailState;
  readonly removing: boolean;
  readonly confirmRemove: boolean;
  readonly base: string;
  readonly onAskRemove: () => void;
  readonly onCancelRemove: () => void;
  readonly onConfirmRemove: () => void;
  readonly onRetryDetail: () => void;
}

export function PersonalDetail(props: IPersonalDetailProps): ReactElement {
  const {
    selectedHead, detail, removing, confirmRemove, base,
    onAskRemove, onCancelRemove, onConfirmRemove, onRetryDetail,
  } = props;
  if (!selectedHead) {
    return (
      <div className="wb-panel wb-memory__detail-card"
           data-test-id="wb-memory-personal-placeholder">
        <h2 className="wb-panel__title">Select a personal conversation</h2>
        <p className="wb-panel__lead">
          Choose one of your saved conversations on the left to inspect its messages safely in Markdown.
        </p>
      </div>
    );
  }
  if (detail.status === 'loading') {
    return <WorkbenchSkeleton variant="form"
                              label="Loading conversation"
                              testId="wb-memory-personal-detail-loading" />;
  }
  if (detail.status === 'error') {
    return (
      <div className="wb-panel wb-memory__detail-card"
           data-test-id="wb-memory-personal-detail-error"
           role="alert">
        <p className="wb-problem">{detail.message}</p>
        <div className="wb-actions">
          <button type="button"
                  className="wb-button"
                  onClick={onRetryDetail}>Retry</button>
        </div>
      </div>
    );
  }
  const conversation = detail.status === 'ready' ? detail.conversation : null;
  const messages = conversation ? MemoryModel.extractConversationMessages(conversation) : [];
  return (
    <article className="wb-panel wb-memory__detail-card"
             data-test-id="wb-memory-personal-detail">
      <div className="wb-memory__detail-head">
        <div>
          <span className="wb-pill wb-chip--role">Personal · Only you</span>
          <h2 className="wb-memory__detail-title">{selectedHead.title}</h2>
        </div>
        <div className="wb-actions">
          <Link className="wb-button"
                href={`${base}/assistant`}>
            Open Assistant
          </Link>
          {confirmRemove ? (
            <>
              <button type="button"
                      className="wb-button wb-button--danger"
                      data-test-id="wb-memory-personal-remove-confirm"
                      disabled={removing}
                      onClick={onConfirmRemove}>
                {removing ? 'Removing…' : 'Confirm remove'}
              </button>
              <button type="button"
                      className="wb-button"
                      disabled={removing}
                      onClick={onCancelRemove}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button"
                    className="wb-button wb-button--danger-muted"
                    data-test-id="wb-memory-personal-remove"
                    onClick={onAskRemove}>
              Remove
            </button>
          )}
        </div>
      </div>
      <dl className="wb-memory__meta-grid">
        <div>
          <dt>Source</dt>
          <dd>Personal assistant history</dd>
        </div>
        <div>
          <dt>Scope</dt>
          <dd><span className="wb-chip">Only you</span></dd>
        </div>
        <div>
          <dt>Updated</dt>
          <dd>{MemoryModel.formatExactTimestamp(selectedHead.updatedAt)}</dd>
        </div>
        <div>
          <dt>Format</dt>
          <dd>Conversation ({messages.length} {messages.length === 1 ? 'item' : 'items'})</dd>
        </div>
      </dl>
      {messages.length > 0 ? (
        <ol className="wb-memory__transcript"
            data-test-id="wb-memory-personal-transcript">
          {messages.map((item, idx) => (
            <li key={`${selectedHead.id}-${idx}`}
                className={`wb-memory__turn wb-memory__turn--${item.kind}`}>
              <span className="wb-memory__turn-role">{item.label ?? item.kind}</span>
              <SafeMarkdownView source={item.text} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="wb-note">This conversation has no stored messages.</p>
      )}
    </article>
  );
}
