import { SingleDiToken } from '@mosetta/di';
import type { DiContainer } from '@mosetta/di';

export type TViewportPreset = 'desktop' | 'tablet' | 'mobile' | 'responsive';

export interface IViewportPreset {
  readonly id: TViewportPreset;
  readonly label: string;
  readonly hint: string;
}

export type TDevice = Exclude<TViewportPreset, 'responsive'>;
export interface IResolution {
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export interface IViewportSettings {
  readonly desktop: string;
  readonly tablet: string;
  readonly mobile: string;
  readonly tabletLandscape: boolean;
  readonly mobileLandscape: boolean;
  readonly width: number | null;
  readonly height: number | null;
}

const devices: Record<TDevice, readonly IResolution[]> = {
  desktop: [
    { label: 'MacBook 13″', width: 1280, height: 800 },
    { label: 'Laptop 16:10', width: 1440, height: 900 },
    { label: 'Full HD 16:9', width: 1920, height: 1080 },
    { label: 'QHD 16:9', width: 2560, height: 1440 },
    { label: 'Ultrawide 21:9', width: 2560, height: 1080 },
    { label: '4K UHD 16:9', width: 3840, height: 2160 },
  ],
  tablet: [
    { label: 'iPad Mini', width: 744, height: 1133 },
    { label: 'iPad Air / Pro 11″', width: 820, height: 1180 },
    { label: 'iPad Pro 13″', width: 1024, height: 1366 },
  ],
  mobile: [
    { label: 'iPhone SE', width: 375, height: 667 },
    { label: 'iPhone 15 / 16', width: 393, height: 852 },
    { label: 'iPhone 16 Pro Max', width: 440, height: 956 },
    { label: 'Pixel 9 / Galaxy S24', width: 412, height: 915 },
  ],
};

export const VIEWPORT_STORAGE_KEY = 'mosetta:editor:canvas-viewport';

const SETTINGS_KEY = VIEWPORT_STORAGE_KEY + ':settings';

/** The author's viewport choice as every canvas of one workbench sees it. */
export interface IViewportPresetStore {
  settings(): IViewportSettings;
  configure(next: Partial<IViewportSettings>): void;
  snapshot(): TViewportPreset;
  subscribe(listener: () => void): () => void;
  select(next: TViewportPreset): void;
}

export const VIEWPORT_PRESET_TOKEN = new SingleDiToken<IViewportPresetStore>('@mosetta/editor/viewport-preset');

export class ViewportPresets {
  static readonly ALL: readonly IViewportPreset[] = [
    { id: 'desktop', label: 'Desktop', hint: 'Desktop — browser window' },
    { id: 'tablet', label: 'Tablet', hint: 'Tablet — iPad screen' },
    { id: 'mobile', label: 'Mobile', hint: 'Mobile — phone screen' },
    { id: 'responsive', label: 'Responsive', hint: 'Responsive — fit the canvas or enter a size' },
  ];

  static readonly DEFAULT: TViewportPreset = 'desktop';

  static choices(mode: TDevice, settings: IViewportSettings): readonly IResolution[] {
    const list = devices[mode];
    if (mode === 'desktop' || !settings[`${mode}Landscape`]) return list;
    return list.map(({ label, width, height }) => ({ label, width: height, height: width }));
  }

  static normalize(input?: Partial<IViewportSettings> | null): IViewportSettings {
    const selected = (mode: TDevice): string =>
      (devices[mode].find((item) => item.label === input?.[mode]) ?? devices[mode][1]).label;
    const dimension = (n: unknown): number | null =>
      typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 16384 ? n : null;
    return {
      desktop: selected('desktop'), tablet: selected('tablet'), mobile: selected('mobile'),
      tabletLandscape: input?.tabletLandscape === true, mobileLandscape: input?.mobileLandscape === true,
      width: dimension(input?.width), height: dimension(input?.height),
    };
  }

  static readSettings(storage: Pick<Storage, 'getItem'> | null): IViewportSettings {
    try {
      return this.normalize(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'));
    } catch {
      return this.normalize();
    }
  }

  static localStorageOrNull(): Storage | null {
    try {
      return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
      // fallback: sandboxed or blocked storage returns null so the default applies
      return null;
    }
  }

  static read(storage: Pick<Storage, 'getItem'> | null | undefined): TViewportPreset {
    try {
      const raw = storage?.getItem(VIEWPORT_STORAGE_KEY);
      const known = ViewportPresets.ALL.find((preset) => preset.id === raw);
      return known ? known.id : ViewportPresets.DEFAULT;
    } catch {
      // fallback: unreadable or corrupt storage resets to the default preset
      return ViewportPresets.DEFAULT;
    }
  }

  static write(storage: Pick<Storage, 'setItem'> | null | undefined, preset: TViewportPreset): void {
    try {
      storage?.setItem(VIEWPORT_STORAGE_KEY, preset);
    } catch {
      // safe: blocked storage or quota exceeded only forfeits persistence across reloads
    }
  }
}

/**
 * One choice for every canvas of a workbench: the author picks a preset once and each canvas
 * follows, mounted before the pick or after it. Without a usable storage the choice still holds
 * for as long as the page lives.
 */
export class ViewportPresetStore implements IViewportPresetStore {
  private readonly listeners = new Set<() => void>();

  private current: TViewportPreset;

  private options: IViewportSettings;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.current = ViewportPresets.read(storage);
    this.options = ViewportPresets.readSettings(storage);
  }

  readonly settings = (): IViewportSettings => this.options;

  readonly configure = (next: Partial<IViewportSettings>): void => {
    this.options = ViewportPresets.normalize({ ...this.options, ...next });
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.options));
    } catch {
      // The in-memory choice is still shared by every mounted canvas.
    }
    for (const listener of this.listeners) listener();
  };

  readonly snapshot = (): TViewportPreset => this.current;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly select = (next: TViewportPreset): void => {
    if (next === this.current) return;
    this.current = next;
    ViewportPresets.write(this.storage, next);
    for (const listener of this.listeners) listener();
  };
}

/** The workbench's one viewport store, registered on first use (tests may register their own). */
export function ensureViewportPreset(di: DiContainer): IViewportPresetStore {
  if (!di.hasByToken(VIEWPORT_PRESET_TOKEN)) {
    di.registerValueOfToken(VIEWPORT_PRESET_TOKEN, new ViewportPresetStore(ViewportPresets.localStorageOrNull()));
  }
  return di.getByToken(VIEWPORT_PRESET_TOKEN);
}
