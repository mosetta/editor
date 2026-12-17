/**
 * @ui-surface workbench.media — Project media library
 * @ui-case workbench.media.search — Search with typos/wrong layout, filter and inspect a file reused on two pages in detail modal without losing scroll
 * @ui-case workbench.media.protection — Block deletion for active references (including publicUrl/Markdown links) and warn about historical revisions and public links
 * @ui-case workbench.media.upload — Upload via modal with drop/paste, crop presets, sha256 duplicate prompt, dimensions/WebP thumbnail, and optional AI describe
 * @ui-case workbench.media.scale — Windowed virtualized grid renders only visible window at 1,000+ files with cursor pagination and queued thumbnails
 * @ui-case workbench.media.theme-layout [browser] — Browse media in light and dark themes at 1440 and 900 pixels
 */
import type { ReactElement } from 'react';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useDi, useDiOptional } from '@mosetta/react';
import { MEDIA_UPLOAD_TOKEN } from '@mosetta/react/internal';
import { ensureMediaUpload } from '../content/mediaUpload';
import { useHostCapability } from '../workbench/projectInfo';
import { MediaBrowser } from './mediaBrowser';
import { useMediaLinks } from './useMedia';

export function MediaLibrary({ preview }: { preview?: boolean }): ReactElement {
  const links = useMediaLinks();
  ensureMediaUpload(useDi(DI_CONTAINER_TOKEN), useHostCapability('media'));
  const uploader = useDiOptional(MEDIA_UPLOAD_TOKEN);
  return (
    <section className="wb-page" data-test-id="media-library">
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Media</h1>
          <p className="wb-page__intro">Reuse project images and videos. Click any file to inspect details, edit metadata, or see where it appears.</p>
        </div>
      </header>
      {preview ? <p className="wb-empty">Project files appear here.</p> : <MediaBrowser uploader={uploader} href={links.media} />}
    </section>
  );
}
