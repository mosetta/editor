import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import { acceptedTypes, mediaKindOf } from '@mosetta/content/media';
import type { TMediaKind } from '@mosetta/content/media';
import { Errors } from '@mosetta/core';
import { Link } from '@mosetta/react';
import type { IMediaUpload } from '@mosetta/react/editor';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import '../content/workbenchScale.css';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import type { IMediaItem } from './mediaModel';
import { MediaCatalog } from './mediaModel';
import { useMediaList } from './useMedia';
import './media.css';

interface IBrowserProps {
  readonly search?: RefObject<HTMLInputElement | null>;
  readonly uploader?: IMediaUpload | null;
  readonly kind?: TMediaKind;
  readonly onPick?: (reference: string) => void;
  readonly href?: (resourceId: string) => string;
  readonly onBusy?: (busy: boolean) => void;
}

// Avoid opening an authenticated stream for every video in a large project on the first paint.
function VideoPreview({ item, large, className }: { item: IMediaItem; large: boolean; className: string }): ReactElement {
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(large || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (visible || !video.current) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '200px' });
    observer.observe(video.current);
    return () => observer.disconnect();
  }, [visible]);
  return <video ref={video} className={className} src={visible ? item.reference : undefined}
                preload="metadata" playsInline muted={!large} controls={large} aria-label={item.title} />;
}

export function MediaPreview({ item, large = false }: { item: IMediaItem; large?: boolean }): ReactElement {
  const className = large ? 'wb-media__preview wb-media__preview--large' : 'wb-media__preview';
  return mediaKindOf(item.type) === 'video'
    ? <VideoPreview className={className} item={item} large={large} />
    : <img className={className} src={item.reference} loading="lazy" alt={large ? item.title : ''} />;
}

export function MediaProblem({ message, retry }: { message: string; retry: () => void }): ReactElement {
  return (
    <div className="wb-problem wb-actions" role="alert">
      {message}
      <button type="button" className="wb-button" onClick={retry}>Try again</button>
    </div>
  );
}

function MediaTile({ item, href, onPick }: Pick<IBrowserProps, 'href' | 'onPick'> & { item: IMediaItem }): ReactElement {
  const content = (
    <>
      <MediaPreview item={item} />
      <span className="wb-media__caption">
        <strong className="wb-media__title">{item.title}</strong>
        <span className="wb-card__meta">{item.originalName}</span>
        <span className="wb-card__meta">{MediaCatalog.summary(item)}</span>
        <span className="wb-media__badges">
          <span className={item.published ? 'wb-pill wb-pill--on' : 'wb-pill'}>{item.published ? 'Published' : 'Private'}</span>
          <span className="wb-card__meta">{MediaCatalog.usageLabel(item)}</span>
        </span>
      </span>
    </>
  );
  const attributes = { className: 'wb-media__tile', 'data-test-id': 'media-item', 'data-resource-id': item.resourceId };
  return href ? <Link {...attributes} href={href(item.resourceId)}>{content}</Link>
    : <button {...attributes} type="button" onClick={() => onPick?.(item.reference)}>{content}</button>;
}

function MediaUpload({ uploader, kind, onPick, onBusy, refresh }: IBrowserProps & { refresh: () => void }): ReactElement | null {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const busy = progress !== null;
  async function upload(file?: File): Promise<void> {
    if (!uploader || !file || busy) return;
    if (input.current) input.current.value = '';
    if (kind && mediaKindOf(file.type) !== kind) {
      setProblem(`Choose a file of type ${kind}.`);
      return;
    }
    setProblem('');
    setProgress(0);
    onBusy?.(true);
    try {
      const reference = await uploader.upload(file, setProgress);
      if (!input.current) return;
      if (onPick) onPick(reference);
      else refresh();
    } catch (error) {
      setProblem(Errors.toError(error).message);
    } finally {
      setProgress(null);
      onBusy?.(false);
    }
  }
  if (!uploader) return null;
  return (
    <>
      <input hidden ref={input} type="file" data-test-id="media-file"
             accept={kind ? acceptedTypes(kind) : [acceptedTypes('image'), acceptedTypes('video')].join(',')}
             onChange={(event) => void upload(event.target.files?.[0])} />
      <button type="button" className="wb-button wb-button--main" data-test-id="media-upload"
              disabled={busy} onClick={() => input.current?.click()}>
        {busy ? `Uploading… ${Math.round(progress * 100)}%` : 'Upload file'}
      </button>
      {problem && <span className="wb-problem" role="alert">{problem}</span>}
    </>
  );
}

/** One list request per browser. The picker restricts both uploads and choices to its field type. */
export function MediaBrowser(props: IBrowserProps): ReactElement {
  const { load, refresh } = useMediaList();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<string>(props.kind ?? '');
  const [publication, setPublication] = useState('');
  const [unused, setUnused] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = useMemo(() => MediaCatalog.filter(load.state === 'ready' ? load.items : [], {
    query, kind, publication, unused,
  }), [load, query, kind, publication, unused]);
  return (
    <div className="wb-media">
      <div className="wb-media__toolbar">
        <input ref={props.search} type="search" className="wb-input" data-test-id="media-search" value={query} aria-label="Search media"
               placeholder="Search by name, title or description" onChange={(event) => setQuery(event.target.value)} />
        {!props.kind && (
          <Select ariaLabel="Media type" testId="media-type" value={kind} onChange={setKind}
                  options={[{ value: '', label: 'All types' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Videos' }]} />
        )}
        <Select ariaLabel="Publication" testId="media-publication" value={publication} onChange={setPublication}
                options={[{ value: '', label: 'All statuses' }, { value: 'published', label: 'Published' }, { value: 'private', label: 'Private' }]} />
        <label className="wb-media__unused">
          <input type="checkbox" checked={unused} data-test-id="media-unused"
                 onChange={(event) => setUnused(event.target.checked)} />
          Unused only
        </label>
        <MediaUpload {...props} refresh={refresh} onBusy={(next) => {
          setBusy(next);
          props.onBusy?.(next);
        }} />
      </div>
      {load.state === 'failed' && <MediaProblem message={load.message} retry={refresh} />}
      {load.state === 'loading' && <WorkbenchSkeleton variant="cards" label="Loading project media" />}
      {load.state === 'ready' && !items.length && (
        <p className="wb-empty" role="status">{load.items.length ? 'No files match your filters.' : 'No files yet. Upload an image or video to get started.'}</p>
      )}
      <div className="wb-media__grid" aria-busy={busy} inert={busy}>
        {items.map((item) => <MediaTile key={item.reference} item={item} onPick={props.onPick} href={props.href} />)}
      </div>
    </div>
  );
}
