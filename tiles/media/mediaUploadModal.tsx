// Media 2.0 Upload Modal: drag-and-drop / file picker / Cmd+V, interactive Canvas crop,
// browser WebP thumbnail + width/height capture, sha256 duplicate detection, and optional AI describe.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactElement } from 'react';
import { acceptedTypes, mediaIssue, mediaKindOf, parseMediaReference } from '@mosetta/content/media';
import type { TMediaKind } from '@mosetta/content/media';
import { Errors } from '@mosetta/core';
import { useComponent } from '@mosetta/react';
import type { IMediaUpload } from '@mosetta/react/editor';
import { tileScopeClass } from '@mosetta/react/internal';
import { Composer, Modal } from '@mosetta/ui';
import '@mosetta/ui/composer.css';
import '@mosetta/ui/dialog.css';
import { MediaCropEditor } from './mediaCropEditor';
import {
  FULL_CROP,
  computeFileSha256,
  cropImageFile,
  croppedPixelDimensions,
  generateWebpThumbnail,
  readMediaDimensions,
} from './mediaImageProcessor';
import type { ICropRect, IMediaFileDimensions, TCropPresetId } from './mediaImageProcessor';
import { MediaCatalog, MediaLibraryClient } from './mediaModel';
import type { IMediaItem } from './mediaModel';

const AI_AUTO_STORAGE_KEY = 'mosetta:media-ai-auto-describe';

interface IMediaUploadModalProps {
  readonly open: boolean;
  readonly uploader: IMediaUpload;
  readonly kind?: TMediaKind;
  readonly onClose: () => void;
  readonly onUseExisting: (item: IMediaItem) => void;
  readonly onUploaded: (reference: string, item: IMediaItem | null) => void;
}

function readAutoPref(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(AI_AUTO_STORAGE_KEY) === '1'; } catch { return false; }
}

function writeAutoPref(enabled: boolean): void {
  try { if (typeof window !== 'undefined') window.localStorage.setItem(AI_AUTO_STORAGE_KEY, enabled ? '1' : '0'); } catch { /* safe */ }
}

function DuplicateBanner({ duplicate, busy, onUseExisting, onCopy }: {
  readonly duplicate: IMediaItem;
  readonly busy: boolean;
  readonly onUseExisting: () => void;
  readonly onCopy: () => void;
}): ReactElement {
  return (
    <div className="wb-media-duplicate" data-test-id="media-duplicate-banner" role="status">
      <div>
        <strong>This file is already in your library</strong>
        <p className="wb-card__meta">{duplicate.title} ({duplicate.originalName})</p>
      </div>
      <div className="wb-actions">
        <button type="button" className="wb-button wb-button--main" data-test-id="media-use-existing"
                disabled={busy} onClick={onUseExisting}>Use existing</button>
        <button type="button" className="wb-button" data-test-id="media-upload-copy"
                disabled={busy} onClick={onCopy}>Upload as copy</button>
      </div>
    </div>
  );
}

export function MediaUploadModal({
  open, uploader, kind, onClose, onUseExisting, onUploaded,
}: IMediaUploadModalProps): ReactElement | null {
  const scope = tileScopeClass(useComponent().reference);
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dims, setDims] = useState<IMediaFileDimensions | null>(null);
  const [preset, setPreset] = useState<TCropPresetId>('original');
  const [cropRect, setCropRect] = useState<ICropRect>(FULL_CROP);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [duplicate, setDuplicate] = useState<IMediaItem | null>(null);
  const [ignoreDuplicate, setIgnoreDuplicate] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiAuto, setAiAuto] = useState<boolean>(readAutoPref);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState('');

  const busy = progress !== null;
  const isImage = Boolean(file && mediaKindOf(file.type) === 'image');

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    void MediaLibraryClient.aiAvailable(controller.signal).then((ok) => {
      if (!controller.signal.aborted) setAiAvailable(ok);
    });
    return () => controller.abort();
  }, [open]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const runAiDescribe = useCallback(async (targetFile: File, currentRect: ICropRect, currentDims: IMediaFileDimensions | null): Promise<void> => {
    if (mediaKindOf(targetFile.type) !== 'image') return;
    setAiBusy(true);
    setAiNotice('');
    try {
      const prepared = await cropImageFile(targetFile, currentRect, currentDims);
      const thumb = await generateWebpThumbnail(prepared);
      const dataUrl = thumb?.dataUrl ?? 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
      const result = await MediaLibraryClient.describeWithAi(dataUrl, targetFile.name);
      if (!result.available) { setAiAvailable(false); return; }
      if (result.error) { setAiNotice(result.error); return; }
      if (result.title) setTitle(result.title);
      if (result.description) setDescription(result.description);
    } finally {
      setAiBusy(false);
    }
  }, []);

  const selectFile = useCallback((nextFile: File): void => {
    const typeIssue = mediaIssue(nextFile.type, nextFile.size);
    if (typeIssue) { setProblem(typeIssue); return; }
    if (kind && mediaKindOf(nextFile.type) !== kind) { setProblem(`Choose a file of type ${kind}.`); return; }
    setProblem('');
    setAiNotice('');
    setDuplicate(null);
    setIgnoreDuplicate(false);
    setPreset('original');
    setCropRect(FULL_CROP);
    setFile(nextFile);
    setTitle(MediaCatalog.titleFromFilename(nextFile.name));
    setDescription('');
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(nextFile) : null;
    });
    void readMediaDimensions(nextFile).then((measured) => {
      setDims(measured);
      if (aiAvailable && aiAuto && mediaKindOf(nextFile.type) === 'image') void runAiDescribe(nextFile, FULL_CROP, measured);
    });
    void computeFileSha256(nextFile)
      .then((sha256) => (sha256 ? MediaLibraryClient.checkDuplicate(sha256) : null))
      .then((found) => setDuplicate(found));
  }, [kind, aiAvailable, aiAuto, runAiDescribe]);

  useEffect(() => {
    if (!open) return undefined;
    function onPaste(event: ClipboardEvent): void {
      if (busy) return;
      for (const item of event.clipboardData?.items ?? []) {
        if (item.kind !== 'file') continue;
        const pasted = item.getAsFile();
        if (pasted && mediaKindOf(pasted.type)) { event.preventDefault(); selectFile(pasted); return; }
      }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, busy, selectFile]);

  function onDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    if (!busy && event.dataTransfer.files?.[0]) selectFile(event.dataTransfer.files[0]);
  }

  async function handleUpload(): Promise<void> {
    if (!file || busy) return;
    const cleanTitle = title.trim() || MediaCatalog.titleFromFilename(file.name);
    setProblem('');
    setProgress(0);
    try {
      const finalFile = await cropImageFile(file, cropRect, dims);
      const finalDims = dims ? croppedPixelDimensions(dims, cropRect) : null;
      const thumb = isImage ? await generateWebpThumbnail(finalFile) : null;
      const reference = await uploader.upload(finalFile, setProgress);
      const target = parseMediaReference(reference);
      let savedItem: IMediaItem | null = null;
      if (target) {
        try {
          savedItem = await MediaLibraryClient.saveMeta(target, {
            title: cleanTitle,
            description: description.trim(),
            ...(finalDims ? { width: finalDims.width, height: finalDims.height } : {}),
            ...(dims?.durationMs !== undefined ? { durationMs: dims.durationMs } : {}),
          }, thumb?.base64 ?? null);
        } catch { /* safe: original upload already succeeded */ }
      }
      onUploaded(reference, savedItem);
    } catch (error) {
      setProblem(Errors.toError(error).message);
    } finally {
      setProgress(null);
    }
  }

  if (!open) return null;
  const accept = kind ? acceptedTypes(kind) : [acceptedTypes('image'), acceptedTypes('video')].join(',');

  return (
    <Modal open className="wb-media-upload-modal" scopeClassName={scope} title="Upload media"
           testId="media-upload-modal" onClose={onClose} closeDisabled={busy}>
      <div className="wb-media-upload">
        <input hidden ref={inputRef} type="file" data-test-id="media-file" accept={accept}
               onChange={(event) => {
                 const picked = event.target.files?.[0];
                 if (inputRef.current) inputRef.current.value = '';
                 if (picked) selectFile(picked);
               }} />

        {!file ? (
          <div className="wb-media-dropzone" data-test-id="media-dropzone" data-dragging={dragging ? 'true' : undefined}
               onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
               onDragLeave={() => setDragging(false)} onDrop={onDrop}>
            <p className="wb-media-dropzone__title">Drop a file here, paste with Cmd+V / Ctrl+V, or choose from disk</p>
            <p className="wb-card__meta">PNG, JPEG, WebP, AVIF, GIF (up to 20 MB) or MP4, WebM (up to 100 MB)</p>
            <button type="button" className="wb-button wb-button--main" data-test-id="media-choose-file"
                    onClick={() => inputRef.current?.click()}>Choose file</button>
          </div>
        ) : (
          <div className="wb-media-upload__editor">
            {duplicate && !ignoreDuplicate && (
              <DuplicateBanner duplicate={duplicate} busy={busy}
                               onUseExisting={() => onUseExisting(duplicate)}
                               onCopy={() => setIgnoreDuplicate(true)} />
            )}
            {isImage && previewUrl ? (
              <MediaCropEditor previewUrl={previewUrl} dimensions={dims} preset={preset} rect={cropRect} disabled={busy}
                               onPresetChange={(p, r) => { setPreset(p); setCropRect(r); }} onRectChange={setCropRect} />
            ) : previewUrl ? (
              <video className="wb-media__preview wb-media__preview--large" src={previewUrl} controls muted playsInline />
            ) : null}
            <div className="wb-actions">
              <span className="wb-card__meta">{file.name}</span>
              <button type="button" className="wb-button" disabled={busy}
                      onClick={() => inputRef.current?.click()}>Replace file</button>
            </div>
            {aiAvailable && isImage && (
              <div className="wb-media-ai-bar" data-test-id="media-ai-bar">
                <button type="button" className="wb-button" data-test-id="media-ai-describe"
                        disabled={busy || aiBusy} onClick={() => void runAiDescribe(file, cropRect, dims)}>
                  {aiBusy ? 'Describing…' : 'Describe with AI'}
                </button>
                <label className="wb-media__unused">
                  <input type="checkbox" checked={aiAuto} data-test-id="media-ai-auto" disabled={busy}
                         onChange={(e) => { setAiAuto(e.target.checked); writeAutoPref(e.target.checked); }} />
                  Auto-describe on select
                </label>
                {aiNotice && <span className="wb-card__meta" role="status" data-test-id="media-ai-notice">{aiNotice}</span>}
              </div>
            )}
            <label className="wb-media__field">
              Title
              <input className="wb-input" data-test-id="media-upload-title" value={title}
                     disabled={busy} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="wb-media__field" role="group" aria-labelledby="media-upload-desc-label">
              <span id="media-upload-desc-label">Description (alt text)</span>
              <Composer size="roomy" maxLength={2000} rows={2} value={description}
                        disabled={busy} onChange={setDescription} testId="media-upload-description" />
            </div>
          </div>
        )}

        {problem && <div className="wb-problem" role="alert">{problem}</div>}
        <div className="wb-form-footer">
          <button type="button" className="wb-button" data-test-id="media-upload-cancel" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="wb-button wb-button--main wb-form-footer__primary"
                  data-test-id="media-upload-submit" disabled={!file || busy}
                  onClick={() => void handleUpload()}>
            {busy ? `Uploading… ${Math.round(progress * 100)}%` : 'Upload'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
