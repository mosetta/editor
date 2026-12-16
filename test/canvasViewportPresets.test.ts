import { screenLayout } from '../tiles/canvas/useCanvasViewportPreset';
import { describe, expect, it } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { frameFits, keepFrameSize } from '../tiles/canvas/canvasFrameWatch';
import {
  VIEWPORT_PRESET_TOKEN,
  VIEWPORT_STORAGE_KEY,
  ViewportPresetStore,
  ViewportPresets,
  ensureViewportPreset,
} from '../tiles/canvas/canvasViewportPresets';
import type { TViewportPreset } from '../tiles/canvas/canvasViewportPresets';

const memoryStorage = (seed: Record<string, string> = {}) => {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    dump: () => Object.fromEntries(map),
  };
};

const blocked = (): never => {
  throw new Error('blocked');
};

describe('the viewport presets', () => {
  const stage = { width: 900, height: 700 };
  const options = ViewportPresets.normalize();

  it('starts on a real laptop and fits every framed preset with room on all sides', () => {
    expect(ViewportPresets.ALL.map(({ label }) => label)).toEqual(['Desktop', 'Tablet', 'Mobile', 'Responsive']);
    expect(screenLayout(ViewportPresets.DEFAULT, options, stage, false)).toMatchObject({ width: 1440, height: 900, framed: true });
    for (const mode of ['desktop', 'tablet', 'mobile'] as const) {
      const widths = ViewportPresets.choices(mode, options).map((choice) => {
        const layout = screenLayout(mode, { ...options, [mode]: choice.label }, stage, false);
        expect(layout.width).toBe(choice.width);
        expect(layout.height).toBe(choice.height);
        expect(layout.scale).toBeLessThanOrEqual(1);
        expect(layout.x).toBeGreaterThanOrEqual(43);
        expect(layout.topRoom).toBe(26);
        expect(layout.controlsTop).toBeGreaterThanOrEqual(6);
        expect(layout.controlsTop + 32 + 6).toBeLessThanOrEqual(layout.y - layout.topRoom);
        expect(layout.y + layout.height * layout.scale).toBeLessThan(stage.height);
        return layout.width * layout.scale;
      });
      expect(widths[0]).toBeLessThan(widths[2]);
      if (mode === 'desktop') {
        expect(widths[2]).toBeLessThan(widths[4]);
        expect(widths[2]).toBeLessThan(widths[5]);
      }
    }
  });

  it('restores independent device choices, rotations and custom sizes, with a temporary full screen override', () => {
    const storage = memoryStorage();
    const store = new ViewportPresetStore(storage);
    store.configure({ desktop: 'Full HD 16:9', mobile: 'iPhone SE', mobileLandscape: true, width: 555, height: 333 });
    const saved = new ViewportPresetStore(storage).settings();
    expect(screenLayout('mobile', saved, stage, false)).toMatchObject({ width: 667, height: 375 });
    expect(screenLayout('tablet', saved, stage, false)).toMatchObject({ width: 820, height: 1180 });
    expect(screenLayout('desktop', saved, stage, false)).toMatchObject({ width: 1920, height: 1080 });
    expect(screenLayout('responsive', saved, stage, false)).toMatchObject({ width: 555, height: 333 });
    expect(screenLayout('responsive', options, stage, false)).toMatchObject({ ...stage, scale: 1, framed: false });
    for (const { id } of ViewportPresets.ALL) {
      expect(screenLayout(id, saved, stage, true)).toMatchObject({ ...stage, scale: 1, framed: false, x: 0, y: 0 });
    }
  });

  it('keeps manual zoom per resolution, bounded by the stage and independent of CSS dimensions', () => {
    const storage = memoryStorage();
    const store = new ViewportPresetStore(storage);
    store.configure({ desktop: 'MacBook 13″' });
    const automatic = screenLayout('desktop', store.settings(), stage, false);
    store.configure({ zoom: { [automatic.zoomKey]: 1, unknown: -1 } });
    const saved = new ViewportPresetStore(storage).settings();
    const enlarged = screenLayout('desktop', saved, stage, false);
    expect(enlarged).toMatchObject({ width: 1280, height: 800, scale: automatic.maxScale });
    expect(enlarged.scale).toBeGreaterThan(automatic.scale);
    expect(enlarged.x).toBeGreaterThanOrEqual(44);
    expect(screenLayout('desktop', saved, stage, true)).toMatchObject({ ...stage, scale: 1 });
    expect(screenLayout('mobile', saved, stage, false)).toEqual(screenLayout('mobile', options, stage, false));
    expect(saved.zoom).toEqual({ '1280x800': 1 });
  });

  it('offers Android sizes and retains the former combined preset’s screen dimensions', () => {
    const saved = ViewportPresets.normalize({ mobile: 'Pixel 9 / Galaxy S24' });
    expect(screenLayout('mobile', saved, stage, false)).toMatchObject({ width: 412, height: 915 });
    expect(screenLayout('mobile', { ...saved, mobile: 'Galaxy S24' }, stage, false)).toMatchObject({ width: 360, height: 780 });
    const folded = { ...saved, tablet: 'Galaxy Z Fold 7 (open)', tabletLandscape: true };
    expect(screenLayout('tablet', folded, stage, false)).toMatchObject({ width: 1016, height: 984 });
  });

  it('ignores malformed dimensions and unknown devices even with blocked storage', () => {
    const store = new ViewportPresetStore({ getItem: blocked, setItem: blocked });
    store.configure({ width: -55, height: NaN, mobile: '???' });
    expect(store.settings()).toEqual(options);
  });
});

describe('the remembered viewport choice', () => {
  it('is read back exactly as it was written, for every preset', () => {
    const storage = memoryStorage();
    expect(ViewportPresets.read(storage), 'nothing remembered yet').toBe('desktop');
    for (const preset of ViewportPresets.ALL) {
      ViewportPresets.write(storage, preset.id);
      expect(ViewportPresets.read(storage)).toBe(preset.id);
    }
    expect(storage.dump()).toEqual({ [VIEWPORT_STORAGE_KEY]: 'responsive' });
  });

  it('is Desktop again when what is stored is junk', () => {
    for (const junk of ['', 'phone', '{"viewport":"tablet"}', 'null', 'MOBILE', 'mobile ']) {
      expect(ViewportPresets.read(memoryStorage({ [VIEWPORT_STORAGE_KEY]: junk })), JSON.stringify(junk)).toBe('desktop');
    }
    expect(ViewportPresets.read(null), 'no storage at all').toBe('desktop');
    expect(ViewportPresets.read(undefined)).toBe('desktop');
  });

  it('survives a storage that throws on every call', () => {
    const throwing = { getItem: blocked, setItem: blocked };
    expect(ViewportPresets.read(throwing)).toBe('desktop');
    expect(() => ViewportPresets.write(throwing, 'mobile')).not.toThrow();
    expect(() => ViewportPresets.write(null, 'mobile')).not.toThrow();
  });

  it('starts from what is stored and tells its readers about each change, once', () => {
    const storage = memoryStorage({ [VIEWPORT_STORAGE_KEY]: 'tablet' });
    const store = new ViewportPresetStore(storage);
    const heard: TViewportPreset[] = [];
    const stop = store.subscribe(() => heard.push(store.snapshot()));
    expect(store.snapshot()).toBe('tablet');
    store.select('mobile');
    store.select('desktop');
    store.select('desktop');
    expect(heard, 'a change each, and nothing for choosing what is already chosen').toEqual(['mobile', 'desktop']);
    expect(storage.dump()[VIEWPORT_STORAGE_KEY], 'the last choice is what is kept').toBe('desktop');
    stop();
    store.select('tablet');
    expect(heard, 'a canvas gone from the page hears nothing more').toEqual(['mobile', 'desktop']);
  });

  it('is seen by a canvas mounted later, and holds for the page even where nothing can be stored', () => {
    const storage = memoryStorage();
    const first = new ViewportPresetStore(storage);
    first.select('mobile');
    expect(new ViewportPresetStore(storage).snapshot(), 'the canvas mounted after the pick').toBe('mobile');
    const forgetful = new ViewportPresetStore(null);
    forgetful.select('tablet');
    expect(forgetful.snapshot(), 'still the choice while the page lives').toBe('tablet');
    const broken = new ViewportPresetStore({ getItem: blocked, setItem: blocked });
    expect(() => broken.select('mobile')).not.toThrow();
    expect(broken.snapshot()).toBe('mobile');
  });

  it('is one store for a whole workbench, and a test may bring its own', () => {
    const di = new DiContainer();
    const made = ensureViewportPreset(di);
    expect(ensureViewportPreset(di)).toBe(made);
    expect(di.hasByToken(VIEWPORT_PRESET_TOKEN)).toBe(true);
    const own = new ViewportPresetStore(memoryStorage({ [VIEWPORT_STORAGE_KEY]: 'mobile' }));
    const other = new DiContainer();
    other.registerValueOfToken(VIEWPORT_PRESET_TOKEN, own);
    expect(ensureViewportPreset(other)).toBe(own);
  });
});

describe('a measurement against the frame it was taken on', () => {
  const frame = { width: 390, height: 824 };

  it('fits the frame it describes, give or take the pixel layout rounding may differ by', () => {
    expect(frameFits({ width: 390, height: 824 }, frame)).toBe(true);
    expect(frameFits({ width: 391, height: 823 }, frame)).toBe(true);
  });

  it('does not fit a frame of another viewport preset', () => {
    expect(frameFits({ width: 1081, height: 824 }, frame)).toBe(false);
    expect(frameFits({ width: 390, height: 600 }, frame)).toBe(false);
    expect(frameFits({ width: 768, height: 823 }, frame)).toBe(false);
  });

  it('is never held against a frame that is not laid out: a test DOM, or a canvas folded away', () => {
    expect(frameFits({ width: 1081, height: 824 }, null)).toBe(true);
    expect(frameFits({ width: 1081, height: 824 }, { width: 0, height: 0 })).toBe(true);
  });

  it('is not news when the frame has the box it already had', () => {
    const kept = { width: 390, height: 824 };
    expect(keepFrameSize(kept, { width: 390, height: 824 })).toBe(kept);
    expect(keepFrameSize(kept, { width: 391, height: 824 })).not.toBe(kept);
    expect(keepFrameSize(null, kept)).toBe(kept);
  });
});
