// Bounded concurrent mounting scheduler for palette preview walls: mounts at most N visible cards
// at once, prioritizes cards inside the active viewport over offscreen buffer cards, and cancels cleanly.

export const DEFAULT_PREVIEW_MOUNT_CONCURRENCY = 3;

export interface IPreviewMountRequest {
  readonly order: number;
  readonly visible: boolean;
  readonly onGrant: () => void;
}

export interface IPreviewMountQueueSnapshot {
  readonly active: number;
  readonly queued: number;
  readonly activeIds: readonly string[];
}

interface IQueuedEntry {
  readonly id: string;
  readonly order: number;
  visible: boolean;
  readonly onGrant: () => void;
}

/**
 * Coordinates bounded concurrent loading/mounting of specimen preview cards.
 * Pure stateful scheduler (no React dependency) so it can be reused and unit-tested directly.
 */
export class PreviewMountQueue {
  private readonly maxConcurrent: number;

  private readonly active = new Set<string>();

  private readonly waiting = new Map<string, IQueuedEntry>();

  constructor(maxConcurrent: number = DEFAULT_PREVIEW_MOUNT_CONCURRENCY) {
    this.maxConcurrent = Math.max(1, Math.floor(maxConcurrent));
  }

  /**
   * Request a mount slot for `id`. Calls `onGrant` immediately when capacity is free, otherwise
   * queues it with viewport-first priority. Returns an idempotent cancel/release function.
   */
  enqueue(id: string, request: IPreviewMountRequest): () => void {
    if (this.active.has(id)) {
      return () => this.release(id);
    }
    this.waiting.set(id, {
      id,
      order: request.order,
      visible: request.visible,
      onGrant: request.onGrant,
    });
    this.drain();
    return () => this.release(id);
  }

  /** Updates whether a queued card is currently inside the visible viewport. */
  updateVisibility(id: string, visible: boolean): void {
    const entry = this.waiting.get(id);
    if (entry) entry.visible = visible;
  }

  /** Releases an active slot or cancels a queued entry, immediately advancing the next waiting card. */
  release(id: string): void {
    const removedWaiting = this.waiting.delete(id);
    const removedActive = this.active.delete(id);
    if (removedActive || removedWaiting) {
      this.drain();
    }
  }

  /** Clears all active and queued entries (e.g. on palette switch or unmount). */
  clear(): void {
    this.waiting.clear();
    this.active.clear();
  }

  snapshot(): IPreviewMountQueueSnapshot {
    return {
      active: this.active.size,
      queued: this.waiting.size,
      activeIds: [...this.active],
    };
  }

  private pickNext(): IQueuedEntry | null {
    let best: IQueuedEntry | null = null;
    for (const entry of this.waiting.values()) {
      if (!best) {
        best = entry;
        continue;
      }
      if (entry.visible !== best.visible) {
        if (entry.visible) best = entry;
        continue;
      }
      if (entry.order < best.order) best = entry;
    }
    return best;
  }

  private drain(): void {
    while (this.active.size < this.maxConcurrent && this.waiting.size > 0) {
      const next = this.pickNext();
      if (!next) break;
      this.waiting.delete(next.id);
      this.active.add(next.id);
      next.onGrant();
    }
  }
}
