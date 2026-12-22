/**
 * @ui-surface workbench.media-picker — Project files in block settings
 * @ui-case workbench.media-picker.reuse — Pick a saved image, video or poster without uploading another copy
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { TMediaKind } from '@mosetta/content/media';
import { MediaBrowser } from '@mosetta/media-picker';
import '@mosetta/media-picker/styles.css';
import { useComponent, useDiOptional } from '@mosetta/react';
import { MEDIA_UPLOAD_TOKEN, SETTINGS_DRAFT_TOKEN, tileScopeClass } from '@mosetta/react/internal';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { usePickerFocus } from './usePickerFocus';

interface IPickerProps {
  readonly field: string;
  readonly kind?: TMediaKind;
  readonly onPick: (reference: string) => void;
}

function PickerDialog({ kind, onPick, origin, close }: IPickerProps & {
  origin: RefObject<HTMLButtonElement | null>;
  close: () => void;
}): ReactElement {
  const uploader = useDiOptional(MEDIA_UPLOAD_TOKEN);
  const scope = tileScopeClass(useComponent().reference);
  const search = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  usePickerFocus(origin, search);
  return (
    <Modal open
           className="wb-media-picker"
           scopeClassName={scope}
           title="Choose project media"
           testId="media-picker"
           onClose={close}
           closeDisabled={busy}>
      <MediaBrowser search={search}
                    uploader={uploader}
                    kind={kind}
                    scopeClassName={scope}
                    onBusy={setBusy}
                    onPick={(reference) => {
                      onPick(reference);
                      close();
                    }} />
    </Modal>
  );
}

/** A form receives the stable project reference for an upload and for an existing file alike. */
export function MediaPickerTrigger(props: IPickerProps): ReactElement | null {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const uploader = useDiOptional(MEDIA_UPLOAD_TOKEN);
  if (!uploader) return null;
  const label = props.field === 'poster' ? 'poster' : props.kind ?? 'file';
  return (
    <>
      <button ref={trigger}
              type="button"
              className="wb-button"
              data-test-id={`media-pick-${props.field}`}
              onClick={() => setOpen(true)}>
        Choose {label} from media
      </button>
      {open && <PickerDialog {...props}
                             origin={trigger}
                             close={() => setOpen(false)} />}
    </>
  );
}

const MEDIA_FIELDS = [
  { action: 'upload-image', field: 'src', kind: 'image' },
  { action: 'upload-video', field: 'src', kind: 'video' },
  { action: 'upload-poster', field: 'poster', kind: 'image' },
] as const;

/**
 * Legacy fallback picker bar for mounted forms that use raw `data-action="upload-*"` buttons
 * instead of `<MediaPicker />`. Skips fields whose form already renders `[data-test-id="media-pick-*"]`.
 */
export function HostedMediaFields({ form }: { form: RefObject<HTMLElement | null> }): ReactElement | null {
  const draft = useDiOptional(SETTINGS_DRAFT_TOKEN);
  const [fields, setFields] = useState<readonly (typeof MEDIA_FIELDS)[number][]>([]);
  useEffect(() => {
    const host = form.current;
    if (!host || !draft) return undefined;
    function inspect(): void {
      const shown = MEDIA_FIELDS.filter(({ action, field }) => host?.querySelector(`[data-action="${action}"]`)
        && host.querySelector(`[data-field="${field}"]`)
        && !host.querySelector(`[data-test-id="media-pick-${field}"]`));
      setFields((prev) => (prev.length === shown.length && prev.every((entry, i) => entry === shown[i]) ? prev : shown));
    }
    inspect();
    const observer = new host.ownerDocument.defaultView!.MutationObserver(inspect);
    observer.observe(host, { subtree: true, childList: true });
    return () => observer.disconnect();
  }, [form, draft]);
  if (!fields.length || !draft) return null;
  return (
    <div className="wb-actions wb-media__fields"
         data-inspector-tab="main">
      {fields.map(({ action, kind, field }) => (
        <MediaPickerTrigger key={action}
                            field={field}
                            kind={kind}
                            onPick={(reference) => draft.update({ [field]: reference })} />
      ))}
    </div>
  );
}

export function SchemaMediaField({ field, onPick }: Omit<IPickerProps, 'kind'>): ReactElement | null {
  if (!/^(src|poster|image|photo|video|thumbnail)(Url)?$/i.test(field)) return null;
  const kind = /^video/i.test(field) ? 'video' : /^src/i.test(field) ? undefined : 'image';
  return <MediaPickerTrigger field={field}
                             kind={kind}
                             onPick={onPick} />;
}
