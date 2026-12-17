import { useState } from 'react';
import type { ReactElement } from 'react';
import { Errors } from '@mosetta/core';
import { Link, useComponent } from '@mosetta/react';
import { tileScopeClass, useRouter } from '@mosetta/react/internal';
import { Composer, ConfirmDialog } from '@mosetta/ui';
import '@mosetta/ui/composer.css';
import '@mosetta/ui/dialog.css';
import { EditorConflictError } from '../../src/errors';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { MediaCatalog, MediaLibraryClient } from './mediaModel';
import type { IMediaItem, IMediaUsage } from './mediaModel';
import { MediaPreview, MediaProblem } from './mediaPreview';
import { useMediaItem, useMediaLinks } from './useMedia';

function UsageList({ item }: { item: IMediaItem }): ReactElement {
  const links = useMediaLinks();
  return (
    <section className="wb-panel">
      <h2 className="wb-panel__title">Where this file appears</h2>
      <p className="wb-panel__lead">
        {item.inUse ? 'Remove active references before deleting this file. Only locations you can access are shown.'
          : 'No active references.'}
      </p>
      {item.usages.map((usage) => (
        <Link key={`${usage.kind}/${usage.key}`} href={links.usage(usage)}
              className="wb-media__usage" data-test-id="media-usage">
          <span>{usage.kind === 'pages' ? 'Page' : 'Prefab'}&nbsp;· {usage.key}</span>
          <span className="wb-pill">{usage.draft ? (usage.published ? 'Published and draft' : 'Draft') : 'Published'}</span>
        </Link>
      ))}
    </section>
  );
}

function MediaForm({ initial, back }: { initial: IMediaItem; back: string }): ReactElement {
  const router = useRouter();
  const scope = tileScopeClass(useComponent().reference);
  const [item, setItem] = useState(initial);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);
  const dirty = title.trim() !== item.title || description !== item.description;
  const dimensions = MediaCatalog.dimensionsLabel(item);
  async function submit(action: 'edit' | 'delete'): Promise<void> {
    if (busy || (action === 'delete' && item.inUse)) return;
    setBusy(true);
    setProblem('');
    setSaved(false);
    try {
      if (action === 'delete') {
        await MediaLibraryClient.change(item, { action });
        if (!await router.navigate(back)) window.location.assign(back);
      } else {
        const metadata = { title: title.trim(), description: description.trim() };
        await MediaLibraryClient.change(item, { action, metadata });
        setItem({ ...item, ...metadata });
        setTitle(metadata.title);
        setDescription(metadata.description);
        setSaved(true);
      }
    } catch (error) {
      if (action === 'delete' && error instanceof EditorConflictError) {
        setItem({ ...item, inUse: true, usages: error.details?.usages as readonly IMediaUsage[] });
        setConfirm(false);
      }
      setProblem(Errors.toError(error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form className="wb-panel" aria-busy={busy} onSubmit={(event) => {
        event.preventDefault();
        if (dirty && title.trim()) void submit('edit');
      }}>
        <MediaPreview item={item} large />
        <h1 className="wb-panel__title wb-media__filename">{item.originalName}</h1>
        <div className="wb-actions">
          <span className="wb-note">{MediaCatalog.summary(item)}</span>
          {dimensions && <span className="wb-pill">{dimensions}</span>}
          <span className="wb-pill">{item.published ? 'Published' : 'Private'}</span>
        </div>
        <label className="wb-media__field">
          Title
          <input className="wb-input" data-test-id="media-title" required value={title}
                 disabled={busy} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <div className="wb-media__field" role="group" aria-labelledby="media-description-label">
          <span id="media-description-label">Description</span>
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
      <UsageList item={item} />
      <ConfirmDialog open={confirm} scopeClassName={scope} testId="media-delete-dialog" title={`Delete “${item.title}”?`}
                     description={MediaCatalog.deleteWarning(item)} confirmLabel="Delete file" busy={busy} error={problem}
                     onCancel={() => {
                       setConfirm(false);
                       setProblem('');
                     }} onConfirm={() => void submit('delete')} />
    </>
  );
}

/** Legacy direct route `/workbench/media/:resourceId` — loads a single item without scanning the catalog. */
export function MediaDetails({ resourceId }: { resourceId: string }): ReactElement {
  const { load, refresh } = useMediaItem(resourceId);
  const back = useMediaLinks().media();
  const item = load.state === 'ready' ? load.item : null;
  return (
    <section className="wb-page wb-page--narrow" data-test-id="media-details">
      <Link className="wb-back" href={back}>Media</Link>
      {load.state === 'loading' && <WorkbenchSkeleton variant="form" label="Loading file" />}
      {load.state === 'failed' && <MediaProblem message={load.message} retry={refresh} />}
      {load.state === 'ready' && !item && <p className="wb-empty">This file is unavailable.</p>}
      {item && <MediaForm initial={item} back={back} />}
    </section>
  );
}
