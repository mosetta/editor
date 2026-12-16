import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import type { ReactElement } from 'react';
import type { TCanvasViewport } from './useCanvasViewportPreset';

interface IControlsProps {
  readonly viewport: TCanvasViewport;
}

function Scale({ viewport }: IControlsProps): ReactElement {
  const { scale, width, height, zoomKey, minScale, maxScale } = viewport.layout;
  const percent = `${Math.round(scale * 100)}%`;
  const hint = `Preview scale. The page still uses ${width}×${height} CSS pixels.`;
  if (!viewport.layout.framed) return <span data-test-id="canvas-scale" data-tooltip={hint}>{percent}</span>;

  function adjust(step: number): void {
    const zoom = { ...viewport.options.zoom };
    if (step === 0) delete zoom[zoomKey];
    else zoom[zoomKey] = Math.max(minScale, Math.min(maxScale, scale + step));
    viewport.configure({ zoom });
  }

  return (
    <div className="canvas-view__zoom" role="group" aria-label="Preview scale">
      <button type="button" disabled={scale <= minScale} data-test-id="canvas-zoom-out"
              aria-label="Zoom out" data-tooltip="Zoom out" onClick={() => adjust(-0.1)}>−</button>
      <button type="button" data-test-id="canvas-scale" aria-label={`Reset ${percent} to automatic scale`}
              data-tooltip={`${hint} Click to restore automatic scale.`} onClick={() => adjust(0)}>
        {percent}
      </button>
      <button type="button" disabled={scale >= maxScale} data-test-id="canvas-zoom-in"
              aria-label="Zoom in" data-tooltip="Zoom in" onClick={() => adjust(0.1)}>+</button>
    </div>
  );
}

export function ResponsiveSize({ viewport }: IControlsProps): ReactElement {
  const { options, configure, layout } = viewport;
  return (
    <div className="canvas-view__dimensions">
      {(['width', 'height'] as const).map((axis) => (
        <label key={axis} data-tooltip={`Preview ${axis} in CSS pixels. Clear to fit the canvas.`}>
          {axis === 'width' ? 'W' : 'H'}
          <input type="number" min={1} max={16384}
                 data-test-id={`canvas-responsive-${axis}`}
                 aria-label={`Preview ${axis}`}
                 placeholder={String(layout.stage[axis])}
                 value={options[axis] ?? ''}
                 onChange={(event) => {
                   const input = event.currentTarget;
                   if (input.validity.valid) configure({ [axis]: input.valueAsNumber });
                 }} />
        </label>
      ))}
      {layout.scale < 1 && <Scale viewport={viewport} />}
    </div>
  );
}

export function ScreenControls({ viewport }: IControlsProps): ReactElement | null {
  const { preset, layout, options, configure } = viewport;
  if (preset === 'responsive') return null;
  const landscape = preset !== 'desktop' && options[`${preset}Landscape`];
  const rotate = landscape ? 'Rotate to portrait' : 'Rotate to landscape';
  return (
    <div className="canvas-view__devices" style={{ top: layout.controlsTop }}>
      <Select className="canvas-view__resolution"
              testId="canvas-resolution"
              ariaLabel="Device and resolution"
              value={options[preset]}
              options={layout.choices.map(({ label, width, height }) => ({
                value: label, label: `${label} · ${width}×${height}`,
              }))}
              onChange={(value) => configure({ [preset]: value })} />
      {preset !== 'desktop' && (
        <button type="button" className="canvas-view__action"
                aria-label={rotate} data-tooltip={rotate} data-test-id="canvas-rotate"
                onClick={() => configure({ [`${preset}Landscape`]: !landscape })}>
          <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="4" y="6" width="10" height="6" rx="1" transform="rotate(-45 9 9)" />
            <path d="M1.5 9a7.5 7.5 0 0 1 8-7.5M7 0l3 1.5L8 4M16.5 9a7.5 7.5 0 0 1-8 7.5M11 18l-3-1.5 2-2.5" />
          </svg>
        </button>
      )}
      <Scale viewport={viewport} />
    </div>
  );
}
