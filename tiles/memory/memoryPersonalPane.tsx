// Personal memory tab for `/workbench/memory`: strictly current-user conversations, isolated from shared project memory.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Link } from '@mosetta/react';
import { useServerActionCall } from '@mosetta/react/server-action';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import {
  listConversationsToken,
  readConversationToken,
  removeConversationToken,
} from './memoryCommon';
import type { IConversationHead } from './memoryCommon';
import { MemoryModel } from './memoryModel';
import { PersonalDetail } from './memoryPersonalDetail';
import type { TConversationDetailState } from './memoryPersonalDetail';

type TPersonalListState
  = | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly conversations: readonly IConversationHead[] }
  | { readonly status: 'forbidden'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

/** Isolated personal memory view bound strictly to the signed-in user's session. */
export function MemoryPersonalPane({ base, signedIn, userLogin }: {
  readonly base: string;
  readonly signedIn: boolean;
  readonly userLogin: string | null;
}): ReactElement {
  const listConversations = useServerActionCall(listConversationsToken);
  const readConversation = useServerActionCall(readConversationToken);
  const removeConversation = useServerActionCall(removeConversationToken);

  const [listState, setListState] = useState<TPersonalListState>({ status: 'loading' });
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TConversationDetailState>({ status: 'idle' });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [detailNonce, setDetailNonce] = useState(0);

  useEffect(() => {
    if (!signedIn) {
      setListState({ status: 'forbidden', message: 'Sign in to view your private personal memory.' });
      return undefined;
    }
    let alive = true;
    setListState({ status: 'loading' });
    void listConversations({}).then(
      (res) => {
        if (!alive) return;
        setListState({ status: 'ready', conversations: res.conversations });
        setSelectedId((prev) => {
          if (prev && res.conversations.some((c) => c.id === prev)) return prev;
          return res.conversations[0]?.id ?? null;
        });
      },
      (caught: unknown) => {
        if (!alive) return;
        const classified = MemoryModel.classifyError(caught);
        setListState({ status: classified.kind, message: classified.message });
      },
    );
    return () => {
      alive = false;
    };
  }, [signedIn, listConversations, reloadNonce]);

  useEffect(() => {
    if (!selectedId || listState.status !== 'ready') {
      setDetail({ status: 'idle' });
      return undefined;
    }
    let alive = true;
    setDetail({ status: 'loading', id: selectedId });
    setConfirmRemove(false);
    void readConversation({ id: selectedId }).then(
      (res) => {
        if (alive) setDetail({ status: 'ready', conversation: res.conversation });
      },
      (caught: unknown) => {
        if (alive) setDetail({ status: 'error', message: MemoryModel.classifyError(caught).message });
      },
    );
    return () => {
      alive = false;
    };
  }, [selectedId, listState.status, readConversation, detailNonce]);

  const filtered = useMemo(() => (
    listState.status === 'ready'
      ? MemoryModel.filterPersonalConversations(listState.conversations, query)
      : []
  ), [listState, query]);

  const selectedHead = useMemo(() => (
    filtered.find((item) => item.id === selectedId)
    ?? (listState.status === 'ready' ? listState.conversations.find((item) => item.id === selectedId) : null)
    ?? null
  ), [filtered, listState, selectedId]);

  const handleRemove = useCallback(async (): Promise<void> => {
    if (!selectedId) return;
    setRemoving(true);
    setActionError(null);
    try {
      const updated = await removeConversation({ id: selectedId });
      setListState({ status: 'ready', conversations: updated.conversations });
      setSelectedId(updated.conversations[0]?.id ?? null);
      setConfirmRemove(false);
    } catch (caught: unknown) {
      setActionError(MemoryModel.classifyError(caught).message);
    } finally {
      setRemoving(false);
    }
  }, [removeConversation, selectedId]);

  if (listState.status === 'loading') {
    return <WorkbenchSkeleton variant="table"
                              label="Loading personal memory"
                              testId="wb-memory-personal-loading" />;
  }
  if (listState.status === 'forbidden') {
    return (
      <div className="wb-panel wb-memory__stub"
           data-test-id="wb-memory-personal-forbidden"
           role="status">
        <h2 className="wb-panel__title">Personal memory is unavailable</h2>
        <p className="wb-panel__lead">{listState.message}</p>
      </div>
    );
  }
  if (listState.status === 'error') {
    return (
      <div className="wb-panel wb-memory__stub"
           data-test-id="wb-memory-personal-error"
           role="alert">
        <p className="wb-problem">{listState.message}</p>
        <div className="wb-actions">
          <button type="button"
                  className="wb-button"
                  onClick={() => setReloadNonce((n) => n + 1)}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="wb-memory__personal"
             data-test-id="wb-memory-personal-pane">
      <div className="wb-memory__privacy-banner"
           data-test-id="wb-memory-personal-notice"
           role="note">
        <strong>Private to {userLogin ?? 'you'}</strong>
        <span>Personal assistant conversations stay strictly in your own account and are never mixed into shared project memory.</span>
      </div>
      {actionError ? <p className="wb-problem"
                        role="alert">{actionError}</p> : null}
      <div className="wb-memory__toolbar">
        <input type="search"
               className="wb-input wb-memory__search"
               data-test-id="wb-memory-personal-search"
               aria-label="Search personal conversations"
               placeholder="Search your conversations…"
               value={query}
               onChange={(event) => setQuery(event.target.value)} />
      </div>
      {listState.conversations.length === 0 ? (
        <div className="wb-empty"
             data-test-id="wb-memory-personal-empty">
          <p>No personal conversations saved on this project yet.</p>
          <Link className="wb-button wb-button--main"
                href={`${base}/assistant`}>
            Start a conversation with Assistant
          </Link>
        </div>
      ) : (
        <div className="wb-memory__split">
          <div className="wb-memory__list-col">
            {filtered.length === 0 ? (
              <div className="wb-empty"
                   data-test-id="wb-memory-personal-no-match">
                <p>No personal conversations match “{query.trim()}”.</p>
                <button type="button"
                        className="wb-button"
                        onClick={() => setQuery('')}>
                  Clear search
                </button>
              </div>
            ) : (
              <ul className="wb-memory__list"
                  data-test-id="wb-memory-personal-list">
                {filtered.map((item) => {
                  const active = item.id === selectedHead?.id;
                  return (
                    <li key={item.id}>
                      <button type="button"
                              className={`wb-memory__item${active ? ' wb-memory__item--active' : ''}`}
                              data-test-id="wb-memory-personal-item"
                              data-conversation-id={item.id}
                              aria-current={active ? 'true' : undefined}
                              onClick={() => setSelectedId(item.id)}>
                        <span className="wb-memory__item-top">
                          <span className="wb-pill wb-chip--role">Personal</span>
                          <span className="wb-memory__item-age">{MemoryModel.formatFreshness(item.updatedAt)}</span>
                        </span>
                        <span className="wb-memory__item-title">{item.title}</span>
                        <span className="wb-memory__item-meta">Only you · Conversation</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="wb-memory__detail-col">
            <PersonalDetail selectedHead={selectedHead}
                            detail={detail}
                            removing={removing}
                            confirmRemove={confirmRemove}
                            base={base}
                            onAskRemove={() => setConfirmRemove(true)}
                            onCancelRemove={() => setConfirmRemove(false)}
                            onConfirmRemove={() => void handleRemove()}
                            onRetryDetail={() => setDetailNonce((n) => n + 1)} />
          </div>
        </div>
      )}
    </section>
  );
}
