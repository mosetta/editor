// Compact Project Memory summary card for Workbench Home: latest 3 entries + link to /workbench/memory.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { NOTES_MAX } from '@mosetta/content';
import type { IManagedProjectNotes, IProjectHomeMemory } from '@mosetta/content';
import { Link } from '@mosetta/react';
import { useServerActionCall } from '@mosetta/react/server-action';
import { SafeMarkdown } from '@mosetta/app-kit/markdown/parser';
import { readNotesToken, writeNotesToken } from '../memory/memoryCommon';
import { MemoryModel } from '../memory/memoryModel';
import type { IHomeMemorySummaryItem } from '../memory/memoryModel';
import { useSelectedScope } from '../workbench/selectedScope';

const KIND_BADGE: Readonly<Record<IHomeMemorySummaryItem['kind'], string>> = {
  notes: 'Notes',
  resources: 'Resource',
  journal: 'Journal',
};

function summaryCountsOf(hasNotes: boolean, resourceCount: number, journalCount: number): string {
  const parts: string[] = [];
  if (hasNotes) parts.push('Notes');
  if (resourceCount > 0) parts.push(`${resourceCount}\u00A0${resourceCount === 1 ? 'resource' : 'resources'}`);
  if (journalCount > 0) parts.push(`${journalCount}\u00A0${journalCount === 1 ? 'journal entry' : 'journal entries'}`);
  return parts.length > 0 ? parts.join(' · ') : 'No entries yet';
}

function QuickNotesEditor({ draft, shownText, conflicted, saving, error, onChange, onCancel, onReload, onSave }: {
  readonly draft: string;
  readonly shownText: string;
  readonly conflicted: boolean;
  readonly saving: boolean;
  readonly error: string | null;
  readonly onChange: (value: string) => void;
  readonly onCancel: () => void;
  readonly onReload: () => void;
  readonly onSave: () => void;
}): ReactElement {
  return (
    <div className="workbench__home-memory-editor"
         data-test-id="workbench-home-notes-editor">
      <textarea className="workbench__home-notes-input"
                data-test-id="workbench-home-notes-input"
                value={draft}
                rows={6}
                maxLength={NOTES_MAX}
                aria-label="Project notes"
                onChange={(event) => onChange(event.target.value)} />
      {error ? <span className="workbench__home-resource-failure">{error}</span> : null}
      <div className="workbench__home-notes-actions">
        <span className="workbench__home-notes-count">{draft.length} / {NOTES_MAX}</span>
        <button type="button"
                className="workbench__home-resource-action"
                onClick={onCancel}>
          Cancel
        </button>
        {conflicted ? (
          <button type="button"
                  className="workbench__button"
                  onClick={onReload}>
            Reload revision
          </button>
        ) : null}
        <button type="button"
                className="workbench__button"
                data-test-id="workbench-home-notes-save"
                disabled={saving || conflicted || draft.trim() === shownText.trim()}
                onClick={onSave}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

function SummaryEntryRow({ item, memoryHref }: {
  readonly item: IHomeMemorySummaryItem;
  readonly memoryHref: string;
}): ReactElement {
  const preview = item.isNotes ? SafeMarkdown.toPlainExcerpt(item.excerpt, 220) : item.excerpt;
  return (
    <li className="workbench__home-memory-item"
        data-test-id="workbench-home-memory-item"
        data-memory-kind={item.kind}>
      <Link className="workbench__home-memory-link"
            href={memoryHref}>
        <span className={`workbench__home-memory-badge workbench__home-memory-badge--${item.kind}`}>
          {KIND_BADGE[item.kind]}
        </span>
        <span className="workbench__home-memory-copy">
          <span className="workbench__home-memory-title">{item.title}</span>
          <span className="workbench__home-memory-excerpt"
                data-test-id={item.isNotes ? 'workbench-home-notes-text' : undefined}>
            {preview}
          </span>
        </span>
        <span className="workbench__home-memory-age">{MemoryModel.formatFreshness(item.updatedAt)}</span>
      </Link>
    </li>
  );
}

export interface IHomeMemorySummaryProps {
  readonly base: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly memory: IProjectHomeMemory | null;
  readonly canEditNotes: boolean;
}

/** Compact Home summary card showing the latest 3 project memory records and a link to `/workbench/memory`. */
export function HomeMemorySummary(props: IHomeMemorySummaryProps): ReactElement {
  const { base, loading, error, memory, canEditNotes } = props;
  const selectedScope = useSelectedScope();
  const readNotes = useServerActionCall(readNotesToken);
  const writeNotes = useServerActionCall(writeNotesToken);

  const [overrideNotes, setOverrideNotes] = useState<IManagedProjectNotes | null | undefined>(undefined);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setOverrideNotes(undefined);
  }, [memory?.notes]);

  const effectiveNotes = overrideNotes !== undefined ? overrideNotes : (memory?.notes ?? null);
  const effectiveMemory: IProjectHomeMemory | null = memory
    ? { ...memory, notes: effectiveNotes }
    : null;
  const summary = effectiveMemory ? MemoryModel.buildHomeSummary(effectiveMemory, 3) : null;
  const memoryHref = `${base}/memory`;
  const editing = draft !== null;

  const saveQuickNotes = async (): Promise<void> => {
    if (draft === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await writeNotes({
        target: effectiveNotes?.target ?? null,
        ...(effectiveNotes ? {} : { scopeId: selectedScope }),
        text: draft,
        rev: effectiveNotes?.rev ?? 0,
      });
      if (result.ok && result.rev !== undefined) {
        setOverrideNotes({
          target: result.target,
          scopeId: effectiveNotes?.scopeId ?? selectedScope,
          text: draft.trim(),
          rev: result.rev,
          at: new Date().toISOString(),
          by: effectiveNotes?.by ?? null,
        });
        setDraft(null);
        setConflicted(false);
      } else if (result.ok) {
        setConflicted(true);
        setSaveError('Saved. Reload the revision before editing again.');
      } else if (result.code === 'CONFLICT') {
        setConflicted(true);
        setSaveError('Notes changed in another session. Reload the revision before saving.');
      } else {
        setSaveError(result.message);
      }
    } catch (caught: unknown) {
      if (MemoryModel.isConflictError(caught)) {
        setConflicted(true);
        setSaveError('Notes changed in another session. Reload the revision before saving.');
      } else {
        setSaveError(MemoryModel.classifyError(caught).message);
      }
    } finally {
      setSaving(false);
    }
  };

  const reloadNotes = (): void => {
    void readNotes({}).then(
      (res) => {
        setOverrideNotes(res.notes);
        setConflicted(false);
        setSaveError('Revision reloaded. Review your draft before saving.');
      },
      (caught: unknown) => {
        setSaveError(MemoryModel.classifyError(caught).message);
      },
    );
  };

  return (
    <section className={`workbench__home-fact workbench__home-memory${saving ? ' workbench__home-notes--frozen' : ''}`}
             data-test-id="workbench-home-memory"
             aria-busy={saving || undefined}>
      <div className="workbench__home-memory-head">
        <div className="workbench__home-memory-heading">
          <span className="workbench__home-fact-label">Project memory</span>
          {summary ? (
            <span className="workbench__home-memory-counts"
                  data-test-id="workbench-home-memory-counts">
              {summaryCountsOf(summary.hasNotes, summary.resourceCount, summary.journalCount)}
            </span>
          ) : null}
        </div>
        <div className="workbench__home-memory-actions">
          {!loading && !editing && canEditNotes ? (
            <button type="button"
                    className="workbench__home-notes-edit"
                    data-test-id="workbench-home-notes-edit"
                    onClick={() => {
                      setDraft(effectiveNotes?.text ?? '');
                      setConflicted(false);
                      setSaveError(null);
                    }}>
              {effectiveNotes?.text.trim() ? 'Edit notes' : 'Add notes'}
            </button>
          ) : null}
          <Link className="workbench__home-routes-all"
                data-test-id="workbench-home-memory-open-all"
                href={memoryHref}>
            Open all →
          </Link>
        </div>
      </div>

      {editing ? (
        <QuickNotesEditor draft={draft}
                          shownText={effectiveNotes?.text ?? ''}
                          conflicted={conflicted}
                          saving={saving}
                          error={saveError}
                          onChange={setDraft}
                          onCancel={() => {
                            setDraft(null);
                            setSaveError(null);
                            setConflicted(false);
                          }}
                          onReload={reloadNotes}
                          onSave={() => void saveQuickNotes()} />
      ) : loading ? (
        <div className="workbench__home-memory-loading"
             data-test-id="workbench-home-memory-loading">
          Loading latest memory records…
        </div>
      ) : error ? (
        <p className="workbench__home-resource-failure"
           data-test-id="workbench-home-memory-error">{error}</p>
      ) : summary && summary.items.length > 0 ? (
        <ul className="workbench__home-memory-list"
            data-test-id="workbench-home-memory-list">
          {summary.items.map((item) => (
            <SummaryEntryRow key={item.id}
                             item={item}
                             memoryHref={memoryHref} />
          ))}
        </ul>
      ) : (
        <p className="workbench__home-notes-empty"
           data-test-id="workbench-home-memory-empty">
          No project memory records yet. Add project notes or link a repository in{' '}
          <Link className="workbench__home-routes-all"
                href={memoryHref}>Memory</Link>.
        </p>
      )}
    </section>
  );
}
