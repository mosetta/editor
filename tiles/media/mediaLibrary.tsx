/**
 * @ui-surface workbench.media — Project media library
 * @ui-case workbench.media.search — Search, filter and inspect a file reused on two pages
 * @ui-case workbench.media.protection — Block deletion for active references and warn about historical revisions and public links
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
          <p className="wb-page__intro">Reuse project images and videos. Open a file to edit its details and see where it appears.</p>
        </div>
      </header>
      {preview ? <p className="wb-empty">Project files appear here.</p> : <MediaBrowser uploader={uploader} href={links.media} />}
    </section>
  );
}
