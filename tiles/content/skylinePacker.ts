// Deterministic 2D skyline packer for multi-column preview grids (span 1..N, zero DOM measurement / 0 CLS).

export interface ISkylineItem {
  readonly id: string;
  /** Desired column span (>= 1; clamped to available columns). */
  readonly span: number;
  /** Reserved card height in pixels (known before rendering from previewSize hints). */
  readonly height: number;
}

export interface ISkylineOptions {
  /** Number of grid columns (>= 1). */
  readonly columns: number;
  /** Vertical gap between stacked cards in pixels (default 16). */
  readonly gap?: number;
  /** CSS Grid auto-row quantum in pixels for exact rowStart / rowSpan coordinates (default 4). */
  readonly rowUnit?: number;
}

export interface ISkylinePlacement {
  readonly id: string;
  /** Original index in the input array. */
  readonly sourceIndex: number;
  /** Zero-based starting column. */
  readonly col: number;
  /** Actual clamped column span (>= 1). */
  readonly span: number;
  /** Top offset in pixels (quantized to rowUnit). */
  readonly y: number;
  /** Reserved height in pixels. */
  readonly height: number;
  /** 1-based CSS Grid row start. */
  readonly rowStart: number;
  /** CSS Grid row span covering the card height without overlapping the next vertical neighbor. */
  readonly rowSpan: number;
}

export interface ISkylineLayout {
  readonly columns: number;
  readonly rowUnit: number;
  readonly gap: number;
  readonly totalHeight: number;
  readonly placements: readonly ISkylinePlacement[];
  readonly byId: ReadonlyMap<string, ISkylinePlacement>;
}

interface ICandidateSpot {
  readonly col: number;
  readonly y: number;
  readonly waste: number;
}

function quantizeUp(px: number, unit: number): number {
  return Math.ceil(px / unit) * unit;
}

function bestSpotFor(skyline: readonly number[], span: number): ICandidateSpot {
  let bestCol = 0;
  let bestY = Number.POSITIVE_INFINITY;
  let bestWaste = Number.POSITIVE_INFINITY;
  const limit = skyline.length - span;
  for (let col = 0; col <= limit; col += 1) {
    let top = 0;
    for (let offset = 0; offset < span; offset += 1) {
      const h = skyline[col + offset];
      if (h > top) top = h;
    }
    let waste = 0;
    for (let offset = 0; offset < span; offset += 1) {
      waste += top - skyline[col + offset];
    }
    if (top < bestY || (top === bestY && waste < bestWaste)) {
      bestCol = col;
      bestY = top;
      bestWaste = waste;
    }
  }
  return { col: bestCol, y: bestY, waste: bestWaste };
}

function lowestFlatShelf(skyline: readonly number[]): { readonly y: number; readonly col: number; readonly width: number } {
  let minY = Number.POSITIVE_INFINITY;
  for (const h of skyline) {
    if (h < minY) minY = h;
  }
  let bestCol = 0;
  let bestWidth = 0;
  let cursor = 0;
  while (cursor < skyline.length) {
    if (skyline[cursor] !== minY) {
      cursor += 1;
      continue;
    }
    const start = cursor;
    while (cursor < skyline.length && skyline[cursor] === minY) cursor += 1;
    const width = cursor - start;
    if (width > bestWidth) {
      bestCol = start;
      bestWidth = width;
    }
  }
  return { y: minY, col: bestCol, width: bestWidth };
}

/**
 * Pure 2D skyline packer for multi-column preview walls.
 *
 * Keeps natural catalog order unless a multi-column card (`span >= 2`) can cleanly occupy
 * the lowest flat multi-column shelf right now without leaving a stair-step gap (e.g. Blog kit
 * placing `slider(2)` right under `categories(1)` + `category(1)` beside `articleList(2)`).
 */
export class SkylinePacker {
  /** Compute column count for a container width (px) matching the palette preview wall breakpoints. */
  static columnsForWidth(containerWidth: number, minTrack = 264, gap = 16, maxColumns = 4): number {
    if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 1;
    const raw = Math.floor((containerWidth + gap) / (minTrack + gap));
    return Math.max(1, Math.min(maxColumns, raw));
  }

  static pack(items: readonly ISkylineItem[], options: ISkylineOptions): ISkylineLayout {
    const columns = Math.max(1, Math.floor(options.columns));
    const gap = Math.max(0, Math.round(options.gap ?? 16));
    const rowUnit = Math.max(1, Math.round(options.rowUnit ?? 4));
    const skyline = new Array<number>(columns).fill(0);
    const remaining = items.map((item, sourceIndex) => ({
      item,
      sourceIndex,
      span: Math.max(1, Math.min(columns, Math.round(item.span))),
      height: Math.max(rowUnit, Math.round(item.height)),
    }));
    const placements: ISkylinePlacement[] = [];
    const byId = new Map<string, ISkylinePlacement>();

    while (remaining.length > 0) {
      const shelf = lowestFlatShelf(skyline);
      let chosenIdx = 0;

      // If the lowest open shelf is a flat multi-column pocket (>= 2 columns wide) sitting
      // below taller neighboring columns (y > 0), promote the first wider card that fills that
      // pocket flush so a narrow item doesn't break the shelf and leave a void underneath.
      const hasHigherNeighbor = skyline.some((h) => h > shelf.y);
      if (shelf.y > 0 && shelf.width >= 2 && hasHigherNeighbor && remaining[0].span < shelf.width) {
        let bestWideIdx = -1;
        let bestWideSpan = remaining[0].span;
        for (let i = 1; i < remaining.length; i += 1) {
          const candidate = remaining[i];
          if (candidate.span > bestWideSpan && candidate.span <= shelf.width) {
            bestWideSpan = candidate.span;
            bestWideIdx = i;
            if (bestWideSpan === shelf.width) break;
          }
        }
        if (bestWideIdx !== -1) chosenIdx = bestWideIdx;
      }

      const [picked] = remaining.splice(chosenIdx, 1);
      const spot = bestSpotFor(skyline, picked.span);
      const y = spot.y;
      const rowStart = Math.round(y / rowUnit) + 1;
      const rowSpan = Math.ceil(picked.height / rowUnit);
      const nextFloor = quantizeUp(y + picked.height + gap, rowUnit);

      for (let offset = 0; offset < picked.span; offset += 1) {
        skyline[spot.col + offset] = nextFloor;
      }

      const placement: ISkylinePlacement = {
        id: picked.item.id,
        sourceIndex: picked.sourceIndex,
        col: spot.col,
        span: picked.span,
        y,
        height: picked.height,
        rowStart,
        rowSpan,
      };
      placements.push(placement);
      byId.set(placement.id, placement);
    }

    const maxFloor = skyline.reduce((acc, h) => (h > acc ? h : acc), 0);
    const totalHeight = placements.length > 0 ? Math.max(0, maxFloor - gap) : 0;
    return { columns, rowUnit, gap, totalHeight, placements, byId };
  }
}
