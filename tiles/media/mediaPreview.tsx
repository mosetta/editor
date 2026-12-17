import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { mediaKindOf } from '@mosetta/content/media';
import { QueuedMediaImage } from './mediaImageQueue';
import type { IMediaItem } from './mediaModel';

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
  return (
    <video ref={video} className={className} src={visible ? item.reference : undefined}
           preload="metadata" playsInline muted={!large} controls={large} aria-label={item.title} />
  );
}

export function MediaPreview({ item, large = false }: { item: IMediaItem; large?: boolean }): ReactElement {
  const className = large ? 'wb-media__preview wb-media__preview--large' : 'wb-media__preview';
  return mediaKindOf(item.type) === 'video'
    ? <VideoPreview className={className} item={item} large={large} />
    : <QueuedMediaImage item={item} large={large} />;
}

export function MediaProblem({ message, retry }: { message: string; retry: () => void }): ReactElement {
  return (
    <div className="wb-problem wb-actions" role="alert">
      {message}
      <button type="button" className="wb-button" onClick={retry}>Try again</button>
    </div>
  );
}
