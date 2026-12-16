import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import { MediaLibrary } from './mediaLibrary';

function MediaRoute(): ReactElement | null {
  const preview = useIsPreviewMode();
  if (typeof window === 'undefined') return null;
  return <MediaLibrary preview={preview} />;
}

export default markInternalTile(defineComponentSide({
  Component: MediaRoute,
  defaultSettings() {
    return {};
  },
}));
