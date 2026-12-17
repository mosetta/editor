// Media 2.0 Detail Modal: inspect/edit/copy/delete a file right over the grid without losing scroll or filters.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Link, useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { Composer, ConfirmDialog, Modal } from '@mosetta/ui';
import '@mosetta/ui/composer.css';
import '@mosetta/ui/dialog.css';
import { EditorConflictError } from '../../src/errors';
import { MediaPreview } from './mediaPreview';
import { MediaCatalog, MediaLibraryClient } from './mediaModel';
import type { IMediaItem, IMediaUsage } from './mediaModel';
import { useMediaLinks } from './useMedia';

interface IMediaDetailModalProps {
  readonly item: IMediaItem;
  readonly onClose: () => void;
  readonly onUpdated: (next: IMediaItem) => void;
  readonly onDeleted: (resourceId: string) => void;
}

export function MediaDetailModal({
  item: initial,
  onClose,
  onUpdated,
  onDeleted,
}: IMediaDetailModalProps): ReactElement {
  const scope = tileScopeClass(useComponent().reference);
  const links = useMediaLinks();
  const [item, setItem] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setItem(initial);
    setTitle(initial.title);
    setDescription(initial.description);
    setConfirm(false);
    setProblem('');
    setSaved(false);
    setCopied(false);
  }, [initial]);

  const dirty = title.trim() !== item.title || description !== item.description;
  const dimensions = MediaCatalog.dimensionsLabel(item);
  const copyTarget = item.publicUrl ?? item.reference;

  async function copyUrl(): Promise<void> {
    try {
      await navigator.clipboard?.writeText(copyTarget);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // safe: clipboard permission denial should not fail the modal
    }
  }

  async function submit(action: 'edit' | 'delete'): Promise<void> {
    if (busy || (action === 'delete' && item.inUse)) return;
    setBusy(true);
    setProblem('');
    setSaved(false);
    try {
      if (action === 'delete') {
        await MediaLibraryClient.change(item, { action });
        onDeleted(item.resourceId);
        onClose();
      } else {
        const metadata = { title: title.trim(), description: description.trim() };
        await MediaLibraryClient.change(item, { action, metadata });
        const next = { ...item, ...metadata };
        setItem(next);
        setTitle(metadata.title);
        setDescription(metadata.description);
        setSaved(true);
        onUpdated(next);
      }
    } catch (error) {
      if (action === 'delete' && error instanceof EditorConflictError) {
        const next = { ...item, inUse: true, usages: error.details?.usages as readonly IMediaUsage[] };
        setItem(next);
        onUpdated(next);
        setConfirm(false);
      }
      setProblem(Errors.toError(error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal open className="wb-media-detail-modal" scopeClassName={scope} title={item.title}
             testId="media-detail-modal" onClose={onClose} closeDisabled={busy}>
        <div className="wb-media-detail">
          <form className="wb-media-detail__form" aria-busy={busy} onSubmit={(event) => {
            event.preventDefault();
            if (dirty && title.trim()) void submit('edit');
          }}>
            <MediaPreview item={item} large />
            <div className="wb-media-detail__meta">
              <span className="wb-media__filename">{item.originalName}</span>
              <div className="wb-actions">
                <span className="wb-note">{MediaCatalog.summary(item)}</span>
                {dimensions && <span className="wb-pill" data-test-id="media-detail-dims">{dimensions}</span>}
                <span className={item.published ? 'wb-pill wb-pill--on' : 'wb-pill'}>
                  {item.published ? 'Published' : 'Private'}
                </span>
                <button type="button" className="wb-button" data-test-id="media-copy-url" onClick={() => void copyUrl()}>
                  {copied ? 'Copied URL' : 'Copy URL'}
                </button>
              </div>
            </div>

            <label className="wb-media__field">
              Title
              <input className="wb-input" data-test-id="media-title" required value={title}
                     disabled={busy} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <div className="wb-media__field" role="group" aria-labelledby="media-modal-desc-label">
              <span id="media-modal-desc-label">Description</span>
              <Composer size="roomy" maxLength={2000} rows={3} value={description}
                        disabled={busy} onChange={setDescription} testId="media-description" />
            </div>

            {problem && !confirm && <div className="wb-problem" role="alert">{problem}</div>}
            {saved && !dirty && <span role="status">Saved. All links still point to this file.</span>}

            <div className="wb-form-footer">
              <button type="button" className="wb-button wb-button--danger-muted" data-test-id="media-delete"
                      disabled={item.inUse || busy} onClick={() => {
                        setConfirm(true);
                        setProblem('');
                      }}>Delete file</button>
              <button type="submit" className="wb-button wb-button--main wb-form-footer__primary" data-test-id="media-save"
                      disabled={!dirty || !title.trim() || busy}>Save changes</button>
            </div>
          </form>

          <section className="wb-media-detail__usages">
            <h3 className="wb-panel__title">Where this file appears</h3>
            <p className="wb-panel__lead">
              {item.inUse
                ? 'Remove active references before deleting this file. Only locations you can access are shown.'
                : 'No active references.'}
            </p>
            {item.usages.map((usage) => (
              <Link key={`${usage.kind}/${usage.key}`} href={links.usage(usage)}
                    className="wb-media__usage" data-test-id="media-usage">
                <span>{usage.kind === 'pages' ? 'Page' : 'Prefab'}&nbsp;· {usage.key}</span>
                <span className="wb-pill">
                  {usage.draft ? (usage.published ? 'Published and draft' : 'Draft') : 'Published'}
                </span>
              </Link>
            ))}
          </section>
        </div>
      </Modal>
      <ConfirmDialog open={confirm} scopeClassName={scope} testId="media-delete-dialog" title={`Delete “${item.title}”?`}
                     description={MediaCatalog.deleteWarning(item)} confirmLabel="Delete file" busy={busy} error={problem}
                     onCancel={() => {
                       setConfirm(false);
                       setProblem('');
                     }} onConfirm={() => void submit('delete')} />
    </>
  );
}
