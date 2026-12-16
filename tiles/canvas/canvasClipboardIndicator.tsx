import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { EditingSession, ICatalogEntry } from '@mosetta/content';
import { useDiOptional } from '@mosetta/react';
import { EDITING_CLIPBOARD_TOKEN } from '../content/editingClipboard';
import type { EditingClipboard, IClipboardContents } from '../content/editingClipboard';
import { findCatalogEntry } from '../content/formRoot';
import { CanvasClipboardController } from './canvasClipboard';
import { clipboardPreview } from './canvasClipboardPreview';
import { CanvasOverlayModel } from './canvasOverlayModel';
import './canvasClipboard.css';

export function useCanvasClipboard(session: EditingSession, components: readonly ICatalogEntry[]): void {
  const clipboard = useDiOptional(EDITING_CLIPBOARD_TOKEN);
  useLayoutEffect(() => {
    if (clipboard) return CanvasClipboardController.bind(session, clipboard);
  }, [session, clipboard]);
  useLayoutEffect(() => clipboard?.setCatalog(components), [clipboard, components]);
}

function ClipboardRows({ preview, components }: {
  readonly preview: ReturnType<typeof clipboardPreview>;
  readonly components: readonly ICatalogEntry[];
}): ReactElement {
  return (
    <div className="canvas-clipboard__tree">
      {preview.rows.map(({ depth, slot, id, reference }) => {
        const icon = findCatalogEntry(components, reference)?.iconUrl;
        return (
          <div className="canvas-clipboard__row"
               key={id}
               style={{ paddingLeft: Math.min(depth, 7) * 10 }}
               title={`${reference} #${id}`}>
            {slot ? <span className="canvas-clipboard__slot">{`#${slot}`}</span> : null}
            {icon ? <img src={icon} alt="" /> : null}
            <span>{CanvasOverlayModel.shortName(reference)}</span>
            <span className="canvas-clipboard__id">{`#${id}`}</span>
          </div>
        );
      })}
      {preview.more ? (
        <div className="canvas-clipboard__more">{`… +${preview.more} more node${preview.more === 1 ? '' : 's'}`}</div>
      ) : null}
    </div>
  );
}

function ClipboardButton({ contents, clipboard }: {
  readonly contents: IClipboardContents;
  readonly clipboard: EditingClipboard;
}): ReactElement {
  const preview = useMemo(() => clipboardPreview(contents.blocks), [contents.blocks]);
  const label = `${contents.mode} · ${preview.count} block${preview.count === 1 ? '' : 's'}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ left: number; width: number; maxHeight: number } | null>(null);
  const id = useId();
  const open = (): void => {
    const button = trigger.current;
    const canvas = button?.closest('.canvas-view');
    if (!button || !canvas) return;
    const rect = button.getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    const width = Math.min(300, bounds.width - 8);
    const left = Math.max(bounds.left + 4, rect.right - width) - rect.left;
    setPosition({ left, width, maxHeight: bounds.bottom - rect.bottom - 4 });
  };

  return (
    <div className="canvas-clipboard"
         onPointerEnter={open}
         onPointerLeave={(event) => {
           if (!event.currentTarget.contains(document.activeElement)) setPosition(null);
         }}
         onBlur={(event) => {
           if (!event.currentTarget.contains(event.relatedTarget)) setPosition(null);
         }}
         onKeyDown={(event) => {
           if (event.key !== 'Escape' || position === null) return;
           event.stopPropagation();
           trigger.current?.focus();
           setPosition(null);
         }}>
      <button type="button"
              ref={trigger}
              className="canvas-view__action canvas-clipboard__trigger"
              data-test-id="canvas-clipboard-indicator"
              data-action="clipboard"
              aria-expanded={position !== null}
              aria-controls={position !== null ? id : undefined}
              aria-label={`Clipboard — ${label}`}
              onFocus={open}
              onClick={open}>
        <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M5 3H3v11h10V3h-2M5.5 2h5v3h-5zM5.5 9l2 2 3-4" />
        </svg>
        {preview.count > 1 ? <span aria-hidden="true">{preview.count}</span> : null}
      </button>
      {position !== null ? (
        <div className="canvas-clipboard__popover"
             id={id}
             style={position}
             data-test-id="canvas-clipboard-popover">
          <strong>{label}</strong>
          <ClipboardRows preview={preview} components={contents.components} />
          <button type="button"
                  className="canvas-clipboard__clear"
                  data-test-id="canvas-clipboard-clear"
                  data-action="clear-clipboard"
                  onClick={() => {
                    trigger.current?.closest('.canvas-view__toolbar')?.querySelector<HTMLButtonElement>('[data-action="paste"]')?.focus();
                    void clipboard.clear();
                  }}>
            Clear clipboard
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ClipboardSubscription({ clipboard }: { readonly clipboard: EditingClipboard }): ReactElement | null {
  const contents = useSyncExternalStore(clipboard.subscribe, clipboard.snapshot, clipboard.snapshot);
  return contents ? <ClipboardButton contents={contents} clipboard={clipboard} /> : null;
}

export function CanvasClipboardIndicator(): ReactElement | null {
  const clipboard = useDiOptional(EDITING_CLIPBOARD_TOKEN);
  return clipboard ? <ClipboardSubscription clipboard={clipboard} /> : null;
}
