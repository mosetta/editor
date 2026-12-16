import { mediaKindOf } from '@mosetta/content/media';
import type { IMediaListItem, IMediaResourceTarget } from '@mosetta/content/media';
import { EditorConflictError, EditorRequestError } from '../../src/errors';

export interface IMediaUsage {
  readonly kind: 'pages' | 'prefabs';
  readonly key: string;
  readonly scopeId: string;
  readonly draftId?: string;
  readonly draft: boolean;
  readonly published: boolean;
}

export interface IMediaMetadata {
  readonly title: string;
  readonly description: string;
}

export interface IMediaItem extends IMediaListItem, IMediaMetadata {
  readonly originalName: string;
  readonly createdAt: number;
  readonly usages: readonly IMediaUsage[];
  /** A hidden reference blocks deletion without exposing its location. */
  readonly inUse: boolean;
  readonly historical: boolean;
}

export interface IMediaFilter {
  readonly query: string;
  readonly kind: string;
  readonly publication: string;
  readonly unused: boolean;
}

interface IMediaResponse {
  readonly items?: readonly IMediaItem[];
  readonly ok?: boolean;
  readonly error?: { readonly code?: string; readonly message?: string };
  readonly usages?: readonly IMediaUsage[];
}

/** Project-relative transport. Only the server determines the visible media and usages. */
export class MediaLibraryClient {
  private static async request(body: object, signal?: AbortSignal): Promise<IMediaResponse> {
    const response = await fetch('/__mosetta__/media/library', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const data = await response.json().catch(() => null) as IMediaResponse | null;
    if (!response.ok || !data) {
      const message = data?.error?.message ?? 'Could not open project media. Try again.';
      if (response.status === 409 && data?.error?.code === 'MEDIA_IN_USE' && data.usages) throw new EditorConflictError(message, { usages: data.usages });
      throw new EditorRequestError(message, response.status);
    }
    return data;
  }

  static async list(signal?: AbortSignal): Promise<readonly IMediaItem[]> {
    const { items } = await this.request({ action: 'list' }, signal);
    if (!Array.isArray(items)) throw new EditorRequestError('The project did not return a media list.');
    return items;
  }

  static async change(
    { resourceId, incarnation }: IMediaResourceTarget,
    change: { action: 'edit'; metadata: IMediaMetadata } | { action: 'delete' },
  ): Promise<void> {
    const result = await this.request({ ...change, resourceId, incarnation });
    if (!result.ok) throw new EditorRequestError('The media change could not be saved.');
  }
}

/** Filtering and labels shared between project media and the picker in a block form. */
export class MediaCatalog {
  static filter(items: readonly IMediaItem[], filter: IMediaFilter): readonly IMediaItem[] {
    const query = filter.query.trim().toLowerCase();
    return items.filter((item) => (!filter.unused || !item.inUse)
      && (!filter.kind || mediaKindOf(item.type) === filter.kind)
      && (!filter.publication || item.published === (filter.publication === 'published'))
      && [item.originalName, item.title, item.description].some((value) => value.toLowerCase().includes(query)));
  }

  static summary(item: IMediaItem): string {
    const size = item.size >= 1048576 ? `${(item.size / 1048576).toFixed(1)} MB`
      : item.size >= 1024 ? `${(item.size / 1024).toFixed(1)} KB` : `${item.size} B`;
    const date = new Date(item.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    return [item.type.split('/')[1].toUpperCase(), size, date].join('\u00a0· ');
  }

  static usageLabel(item: IMediaItem): string {
    if (!item.inUse) return 'Unused';
    if (!item.usages.length) return 'In use';
    return item.usages.length === 1 ? '1\u00a0use' : `${item.usages.length}\u00a0uses`;
  }

  static deleteWarning(item: IMediaItem): string {
    return item.historical || item.published
      ? 'Restoring an older revision may leave missing media. External CDN links to this file may stop working. The file will be eligible for permanent removal after 24 hours.'
      : 'The file will disappear from the library and be eligible for permanent removal after 24 hours.';
  }
}
