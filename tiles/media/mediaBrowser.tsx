import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { TMediaKind } from '@mosetta/content/media';
import type { IMediaUpload } from '@mosetta/react/editor';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import '../content/workbenchScale.css';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { MediaDetailModal } from './mediaDetailModal';
import type { IMediaItem } from './mediaModel';
import { MediaCatalog, MediaLibraryClient } from './mediaModel';
import { MediaPreview, MediaProblem } from './mediaPreview';
import { MediaUploadModal } from './mediaUploadModal';
import { MediaVirtualGrid } from './mediaVirtualGrid';
import { readItemQueryParam, syncItemQueryParam, useMediaPages } from './useMedia';
import './media.css';

export { MediaPreview, MediaProblem } from './mediaPreview';

interface IBrowserProps {
  readonly search?: RefObject<HTMLInputElement | null>;
  readonly uploader?: IMediaUpload | null;
  readonly kind?: TMediaKind;
  readonly onPick?: (reference: string) => void;
  readonly href?: (resourceId: string) => string;
  readonly onBusy?: (busy: boolean) => void;
}

function MediaTile({
  item,
  onSelect,
}: {
  readonly item: IMediaItem;
  readonly onSelect: (item: IMediaItem) => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="wb-media__tile"
      data-test-id="media-item"
      data-resource-id={item.resourceId}
      onClick={() => onSelect(item)}
    >
      <MediaPreview item={item} />
      <span className="wb-media__caption">
        <strong className="wb-media__title">{item.title}</strong>
        <span className="wb-card__meta wb-media__name">{item.originalName}</span>
        <span className="wb-card__meta">{MediaCatalog.summary(item)}</span>
        <span className="wb-media__badges">
          <span className={item.published ? 'wb-pill wb-pill--on' : 'wb-pill'}>
            {item.published ? 'Published' : 'Private'}
          </span>
          <span className="wb-card__meta">{MediaCatalog.usageLabel(item)}</span>
        </span>
      </span>
    </button>
  );
}

/** Cursor-paginated, virtualized media browser with detail & upload modals (preserves scroll & filters). */
export function MediaBrowser(props: IBrowserProps): ReactElement {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<string>(props.kind ?? '');
  const [publication, setPublication] = useState('');
  const [unused, setUnused] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<IMediaItem | null>(null);
  const restoreFocusId = useRef<string | null>(null);

  const filter = useMemo(() => ({ query, kind, publication, unused }), [query, kind, publication, unused]);
  const { state, loadMore, refresh, patchItem, removeItem } = useMediaPages(filter);
  const isLibraryMode = !props.onPick;

  // Support deep link /workbench/media?item=<resourceId> directly into the detail modal.
  useEffect(() => {
    if (!isLibraryMode) return undefined;
    const paramId = readItemQueryParam();
    if (!paramId) return undefined;
    const fromLoaded = state.items.find((item) => item.resourceId === paramId);
    if (fromLoaded) {
      setSelectedItem((current) => current ?? fromLoaded);
      return undefined;
    }
    const controller = new AbortController();
    void MediaLibraryClient.get(paramId, controller.signal).then((fetched) => {
      if (!controller.signal.aborted && fetched) setSelectedItem((current) => current ?? fetched);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [isLibraryMode, state.items]);

  const openDetails = useCallback((item: IMediaItem): void => {
    restoreFocusId.current = item.resourceId;
    setSelectedItem(item);
    syncItemQueryParam(item.resourceId);
  }, []);

  const closeDetails = useCallback((): void => {
    setSelectedItem(null);
    syncItemQueryParam(null);
    const id = restoreFocusId.current;
    if (id) {
      window.requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-test-id="media-item"][data-resource-id="${id}"]`);
        el?.focus({ preventScroll: true });
      });
    }
  }, []);

  const items = useMemo(() => MediaCatalog.filter(state.items, filter), [state.items, filter]);

  const handleSelect = useCallback((item: IMediaItem): void => {
    if (props.onPick) props.onPick(item.reference);
    else openDetails(item);
  }, [props.onPick, openDetails]);

  const hasFilters = Boolean(query.trim() || (!props.kind && kind) || publication || unused);

  return (
    <div className="wb-media">
      <div className="wb-media__toolbar">
        <input
          ref={props.search}
          type="search"
          className="wb-input"
          data-test-id="media-search"
          value={query}
          aria-label="Search media"
          placeholder="Search by name, title or description"
          onChange={(event) => setQuery(event.target.value)}
        />
        {!props.kind && (
          <Select
            ariaLabel="Media type"
            testId="media-type"
            value={kind}
            onChange={setKind}
            options={[{ value: '', label: 'All types' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Videos' }]}
          />
        )}
        <Select
          ariaLabel="Publication"
          testId="media-publication"
          value={publication}
          onChange={setPublication}
          options={[{ value: '', label: 'All statuses' }, { value: 'published', label: 'Published' }, { value: 'private', label: 'Private' }]}
        />
        <label className="wb-media__unused">
          <input
            type="checkbox"
            checked={unused}
            data-test-id="media-unused"
            onChange={(event) => setUnused(event.target.checked)}
          />
          Unused only
        </label>
        {props.uploader && (
          <button
            type="button"
            className="wb-button wb-button--main"
            data-test-id="media-upload"
            onClick={() => setUploadOpen(true)}
          >
            Upload file
          </button>
        )}
      </div>

      {state.status === 'ready' && state.totalCount > 0 && (
        <p className="wb-card__meta wb-media__count" data-test-id="media-count">
          {items.length < state.totalCount
            ? `Showing ${items.length} of ${state.totalCount} files`
            : `${state.totalCount} ${state.totalCount === 1 ? 'file' : 'files'}`}
        </p>
      )}

      {state.status === 'failed' && <MediaProblem message={state.message} retry={refresh} />}
      {state.status === 'loading' && state.items.length === 0 && (
        <WorkbenchSkeleton variant="cards" label="Loading project media" />
      )}
      {state.status === 'ready' && items.length === 0 && (
        <p className="wb-empty" role="status">
          {hasFilters ? 'No files match your filters.' : 'No files yet. Upload an image or video to get started.'}
        </p>
      )}

      {items.length > 0 && (
        <MediaVirtualGrid
          items={items}
          keyOf={(item) => item.reference}
          renderItem={(item) => <MediaTile item={item} onSelect={handleSelect} />}
          hasMore={state.nextCursor !== null}
          loadingMore={state.loadingMore}
          onLoadMore={loadMore}
          busy={uploadOpen}
        />
      )}

      {isLibraryMode && selectedItem && (
        <MediaDetailModal
          item={selectedItem}
          onClose={closeDetails}
          onUpdated={(next) => {
            setSelectedItem(next);
            patchItem(next);
          }}
          onDeleted={(resourceId) => {
            removeItem(resourceId);
          }}
        />
      )}

      {props.uploader && (
        <MediaUploadModal
          open={uploadOpen}
          uploader={props.uploader}
          kind={props.kind}
          onClose={() => {
            setUploadOpen(false);
            props.onBusy?.(false);
          }}
          onUseExisting={(existing) => {
            setUploadOpen(false);
            if (props.onPick) props.onPick(existing.reference);
            else openDetails(existing);
          }}
          onUploaded={(reference) => {
            setUploadOpen(false);
            if (props.onPick) props.onPick(reference);
            else refresh();
          }}
        />
      )}
    </div>
  );
}
