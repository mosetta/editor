import type { ReactElement } from 'react';
import type { useMediaApproval } from './mediaApproval';

/** The list in the confirmation button's scope contains only files that would become public. */
export function PublishFiles({ media }: { readonly media: ReturnType<typeof useMediaApproval> }): ReactElement | null {
  if (media.checking) return <div role="status" className="publish-modal__text">Checking files…</div>;
  if (!media.files.length && !media.statuses.length) return null;
  const pending = new Set(media.files.map(file => file.reference));
  const others = media.statuses.filter(file => !pending.has(file.reference));
  return (
    <div className="publish-modal__files" data-test-id="publish-modal-files">
      {media.files.length > 0 && (
        <>
          <div className="publish-modal__text">Anyone with the link will be able to view these files.</div>
          <ul className="publish-modal__list">
            {media.files.map(file => (
              <li key={file.reference} className="publish-modal__file" data-test-id="publish-modal-file">
                {file.type.startsWith('video/')
                  ? <video className="publish-modal__thumb" src={file.reference} preload="metadata" muted playsInline />
                  : <img className="publish-modal__thumb" src={file.reference} alt="" loading="lazy" decoding="async" />}
                <span>
                  {file.title}
                  {media.statuses.length > 0 && <strong data-test-id="publish-modal-status"> · Private</strong>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <ul className="publish-modal__list" aria-label="File publication status" aria-live="polite">
          {others.map(file => (
            <li key={file.reference} className="publish-modal__file" data-test-id="publish-modal-status">
              <span>{file.title} · <strong>{file.published ? 'Public' : 'Private'}</strong></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
