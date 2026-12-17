// Stage dimension hints for tile palette previews — resolved from catalog descriptors before tile JS loads.

export type TPreviewSizePreset = 'compact' | 'card' | 'wide';

export interface IPreviewSizeDimensions {
  readonly width: number;
  readonly height?: number;
}

export type TPreviewSize = TPreviewSizePreset | IPreviewSizeDimensions;

export interface IResolvedPreviewSize {
  readonly width: number;
  readonly height?: number;
  readonly preset: TPreviewSizePreset | 'custom';
  readonly label: string;
}

export const COMPACT_STAGE_WIDTH = 320;
export const CARD_STAGE_WIDTH = 520;
export const WIDE_STAGE_WIDTH = 1024;
export const MIN_STAGE_WIDTH = 240;
export const MAX_STAGE_WIDTH = 1440;
export const MIN_STAGE_HEIGHT = 120;
export const MAX_STAGE_HEIGHT = 1200;

/** Default viewport height outside the palette detail grid. */
export const SPECIMEN_VIEWPORT_HEIGHT = 200;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** Pure resolver turning a tile's optional `previewSize` hint into concrete stage dimensions. */
export class PreviewSize {
  // Reserve the entire viewport before mounting a tile. The frame adds 44px including borders.
  static grid(size: IResolvedPreviewSize): { wide: boolean; viewportHeight: number } {
    const wide = size.width >= 768;
    const fallback = wide ? 276 : size.preset === 'compact' ? 112 : 172;
    return { wide, viewportHeight: Math.min(size.height ?? fallback, 420) };
  }

  static isPreset(raw: unknown): raw is TPreviewSizePreset {
    return raw === 'compact' || raw === 'card' || raw === 'wide';
  }

  static resolve(raw: unknown): IResolvedPreviewSize {
    if (raw === 'compact') {
      return { width: COMPACT_STAGE_WIDTH, preset: 'compact', label: `Compact · ${COMPACT_STAGE_WIDTH}px` };
    }
    if (raw === 'wide') {
      return { width: WIDE_STAGE_WIDTH, preset: 'wide', label: `Wide · ${WIDE_STAGE_WIDTH}px` };
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const candidate = raw as { readonly width?: unknown; readonly height?: unknown };
      if (typeof candidate.width === 'number' && Number.isFinite(candidate.width) && candidate.width > 0) {
        const width = clamp(candidate.width, MIN_STAGE_WIDTH, MAX_STAGE_WIDTH);
        const height = typeof candidate.height === 'number' && Number.isFinite(candidate.height) && candidate.height > 0
          ? clamp(candidate.height, MIN_STAGE_HEIGHT, MAX_STAGE_HEIGHT)
          : undefined;
        return {
          width,
          ...(height !== undefined ? { height } : {}),
          preset: 'custom',
          label: height !== undefined ? `${width}×${height}px` : `${width}px`,
        };
      }
    }
    return { width: CARD_STAGE_WIDTH, preset: 'card', label: `Card · ${CARD_STAGE_WIDTH}px` };
  }
}
