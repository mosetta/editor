import { mediaKindOf } from '@mosetta/content/media';
import type { IMediaListItem, IMediaResourceTarget } from '@mosetta/content/media';
import { EditorConflictError, EditorRequestError } from '../../src/errors';
import { matchFuzzy } from '@mosetta/app-kit/search';

export const DEFAULT_MEDIA_PAGE_SIZE = 48;
export const MEDIA_DESCRIBE_PATH = '/__mosetta__/media/describe';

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
  readonly width?: number;
  readonly height?: number;
  readonly durationMs?: number;
}

export interface IMediaItem extends IMediaListItem, IMediaMetadata {
  readonly originalName: string;
  readonly createdAt: number;
  readonly aspectRatio?: number;
  readonly thumbUrl?: string;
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

export interface IMediaListParams {
  readonly limit?: number;
  readonly cursor?: string | null;
  readonly query?: string;
  readonly kind?: string;
  readonly publication?: string;
  readonly unused?: boolean;
}

export interface IMediaPageResult {
  readonly items: readonly IMediaItem[];
  readonly totalCount: number;
  readonly nextCursor: string | null;
}

export interface IMediaAiDescribeResult {
  readonly available: boolean;
  readonly title?: string;
  readonly description?: string;
  readonly error?: string;
}

interface IMediaResponse {
  readonly items?: readonly IMediaItem[];
  readonly totalCount?: number;
  readonly nextCursor?: string | null;
  readonly item?: IMediaItem | null;
  readonly duplicate?: IMediaItem | null;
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
      if (response.status === 409 && data?.error?.code === 'MEDIA_IN_USE' && data.usages) {
        throw new EditorConflictError(message, { usages: data.usages });
      }
      throw new EditorRequestError(message, response.status);
    }
    return data;
  }

  static async listPage(params: IMediaListParams = {}, signal?: AbortSignal): Promise<IMediaPageResult> {
    const body: Record<string, unknown> = { action: 'list', limit: params.limit ?? DEFAULT_MEDIA_PAGE_SIZE };
    if (params.cursor) body.cursor = params.cursor;
    if (params.query?.trim()) body.query = params.query.trim();
    if (params.kind) body.kind = params.kind;
    if (params.publication) body.publication = params.publication;
    if (params.unused) body.unused = true;
    const data = await this.request(body, signal);
    if (!Array.isArray(data.items)) throw new EditorRequestError('The project did not return a media list.');
    return {
      items: data.items,
      totalCount: typeof data.totalCount === 'number' ? data.totalCount : data.items.length,
      nextCursor: typeof data.nextCursor === 'string' ? data.nextCursor : null,
    };
  }

  static async get(resourceId: string, signal?: AbortSignal): Promise<IMediaItem | null> {
    const data = await this.request({ action: 'get', resourceId }, signal);
    if (data.item !== undefined) return data.item;
    if (Array.isArray(data.items)) return data.items.find((row) => row.resourceId === resourceId) ?? null;
    return null;
  }

  static async checkDuplicate(sha256: string, signal?: AbortSignal): Promise<IMediaItem | null> {
    try {
      const data = await this.request({ action: 'checkDuplicate', sha256 }, signal);
      return data.duplicate ?? null;
    } catch {
      // safe: duplicate lookup is best-effort and must never block uploading
      return null;
    }
  }

  static async saveMeta(
    { resourceId, incarnation }: IMediaResourceTarget,
    metadata: IMediaMetadata,
    thumbBase64?: string | null,
  ): Promise<IMediaItem | null> {
    const data = await this.request({
      action: 'saveMeta',
      resourceId,
      incarnation,
      metadata,
      ...(thumbBase64 ? { thumbBase64 } : {}),
    });
    if (!data.ok) throw new EditorRequestError('The media metadata could not be saved.');
    return data.item ?? null;
  }

  static async change(
    { resourceId, incarnation }: IMediaResourceTarget,
    change: { action: 'edit'; metadata: IMediaMetadata } | { action: 'delete' },
  ): Promise<void> {
    const result = await this.request({ ...change, resourceId, incarnation });
    if (!result.ok) throw new EditorRequestError('The media change could not be saved.');
  }

  static async aiAvailable(signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await fetch(MEDIA_DESCRIBE_PATH, { method: 'GET', signal });
      if (!res.ok) return false;
      const body = await res.json().catch(() => null) as { available?: unknown } | null;
      return body?.available === true;
    } catch {
      // safe: AI describe availability fails closed so the button stays hidden
      return false;
    }
  }

  static async describeWithAi(
    imageDataUrl: string,
    filename?: string,
    signal?: AbortSignal,
  ): Promise<IMediaAiDescribeResult> {
    try {
      const res = await fetch(MEDIA_DESCRIBE_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ imageDataUrl, ...(filename ? { filename } : {}) }),
        signal,
      });
      const data = await res.json().catch(() => null) as {
        available?: boolean;
        status?: string;
        title?: string;
        description?: string;
        message?: string;
      } | null;
      if (!res.ok || !data) return { available: true, error: 'Could not describe this image right now.' };
      if (data.available === false || data.status === 'unavailable') return { available: false };
      if (data.status === 'error' || (!data.title && !data.description)) {
        return { available: true, error: data.message ?? 'Could not describe this image right now.' };
      }
      return { available: true, title: data.title, description: data.description };
    } catch {
      // safe: AI description errors never block uploading
      return { available: true, error: 'Could not describe this image right now.' };
    }
  }
}

function formatRatio(width: number, height: number): string {
  const ratio = width / height;
  const known: ReadonlyArray<readonly [number, string]> = [
    [16 / 9, '16:9'], [4 / 3, '4:3'], [1, '1:1'], [3 / 2, '3:2'], [9 / 16, '9:16'], [16 / 10, '16:10'],
  ];
  for (const [value, label] of known) {
    if (Math.abs(ratio - value) < 0.03) return label;
  }
  return `${ratio.toFixed(2)}:1`;
}

/** Filtering and labels shared between project media and the picker in a block form. */
export class MediaCatalog {
  static filter(items: readonly IMediaItem[], filter: IMediaFilter): readonly IMediaItem[] {
    const query = filter.query.trim();
    return items.filter((item) => (!filter.unused || !item.inUse)
      && (!filter.kind || mediaKindOf(item.type) === filter.kind)
      && (!filter.publication || item.published === (filter.publication === 'published'))
      && (!query || [item.title, item.originalName, item.description].some((value) => matchFuzzy(value, query) !== null)));
  }

  static titleFromFilename(filename: string): string {
    const base = filename.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').trim();
    return (base || filename).slice(0, 200);
  }

  static dimensionsLabel(item: Pick<IMediaItem, 'width' | 'height'>): string | null {
    if (!item.width || !item.height) return null;
    return `${item.width} × ${item.height} (${formatRatio(item.width, item.height)})`;
  }

  static summary(item: IMediaItem): string {
    const size = item.size >= 1048576 ? `${(item.size / 1048576).toFixed(1)} MB`
      : item.size >= 1024 ? `${(item.size / 1024).toFixed(1)} KB` : `${item.size} B`;
    const date = new Date(item.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const parts = [item.type.split('/')[1].toUpperCase(), size];
    if (item.width && item.height) parts.push(`${item.width}×${item.height}`);
    parts.push(date);
    return parts.join('\u00a0· ');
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
