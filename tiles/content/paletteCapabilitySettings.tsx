/** @ui-case workbench.distributions.capability-settings — Owners review grants, see actions affected by revocation, and save the new policy */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import type { TActionCapability } from '@mosetta/server-action/core';
import { ConfirmDialog } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { announceExtensionChange } from '../workbench/extensionChanges';
import { useHostCapability } from '../workbench/projectInfo';
import { NativePaletteContent } from './nativePaletteContent';
import { PaletteCapabilityFields } from './paletteCapabilitiesFields';
import { paletteCapabilityPath, paletteRequest, savePaletteCapabilities } from './paletteConsentClient';
import type { IExternalTileHostItem, IPaletteCapabilitySnapshot } from './paletteConsentClient';
import './paletteConsent.css';
import { PaletteSettingsPanel, PaletteSettingsStatus, usePaletteSettings } from './paletteSettingsPanel';

interface IPaletteSettingsProps {
  readonly palettes: string;
  readonly path: string;
  readonly initial: IPaletteCapabilitySnapshot;
  readonly tabular?: boolean;
}

function choicesOf(snapshot: IPaletteCapabilitySnapshot): Set<TActionCapability> {
  return new Set(snapshot.capabilities.filter((offer) => offer.granted).map((offer) => offer.name));
}

function useCapabilitySettings({ palettes, path, initial }: IPaletteSettingsProps) {
  const [snapshot, setSnapshot] = useState(initial);
  const [selected, setSelected] = useState(() => choicesOf(initial));
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const changed = snapshot.capabilities.some((offer) => offer.granted !== selected.has(offer.name));
  const pendingConsent = snapshot.capabilities.some((offer) => offer.needsConsent);
  const approving = snapshot.capabilities.some((offer) => offer.needsConsent && selected.has(offer.name));
  const canSave = changed || snapshot.reviewedVersion !== snapshot.version;

  const save = async (): Promise<IPaletteCapabilitySnapshot | null> => {
    const reply = await savePaletteCapabilities(path, snapshot, selected);
    if (!reply.ok) {
      setError(reply.message);
      if (reply.status === 409) {
        const fresh = await paletteRequest<IPaletteCapabilitySnapshot>(path, 'GET');
        if (fresh.ok) {
          setSnapshot(fresh.value);
          setSelected(choicesOf(fresh.value));
        }
      }
      return null;
    }
    setSnapshot(reply.value);
    const revoked = reply.value.capabilities.some((cap) => cap.required && !cap.granted);
    if (revoked) {
      announceExtensionChange({ kind: 'palette', palette: reply.value.palette, enabled: false });
    }
    setSelected(new Set(reply.value.capabilities.filter((offer) => offer.granted).map((offer) => offer.name)));
    return reply.value;
  };

  const apply = async (serverMode?: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const current = serverMode === undefined || (serverMode && (canSave || snapshot.revision === 0))
        ? await save()
        : snapshot;
      if (!current) return;
      if (serverMode === undefined || !current.external) {
        setNote('Capabilities saved.');
        return;
      }
      const reply = await paletteRequest<{ host: IExternalTileHostItem }>(`${palettes}/external`, 'PATCH', { body: {
        id: current.external.id,
        allowServerActions: serverMode,
      } });
      if (!reply.ok) {
        setError(reply.message);
        return;
      }
      setSnapshot({ ...current, external: reply.value.host });
      setAsking(false);
      setNote(serverMode ? 'Server actions enabled.' : 'Server actions disabled.');
    } finally {
      setBusy(false);
    }
  };

  const ask = (): void => {
    setError(null);
    setAsking(true);
  };

  const toggle = (name: TActionCapability, checked: boolean): void => {
    setNote(null);
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(name);
      else next.delete(name);
      return next;
    });
  };

  return { snapshot, selected, busy, asking, error, note, pendingConsent, approving, canSave, apply, toggle, ask, cancel: () => setAsking(false) };
}

function CapabilitySettingsControls({ model }: { readonly model: ReturnType<typeof useCapabilitySettings> }): ReactElement | null {
  const self = useComponent().reference;
  const { snapshot, busy, asking, error, approving, canSave, apply } = model;
  const server = snapshot.external;
  if (!snapshot.owner) return null;
  return (
    <>
      <div className={`wb-form-footer${busy ? ' wb-busy' : ''}`}>
        {server?.enabled ? (
          <button type="button"
                  className={server.allowServerActions ? 'wb-button wb-button--danger-muted' : 'wb-button'}
                  data-test-id="palette-capability-server-mode"
                  disabled={busy}
                  onClick={model.ask}>{server.allowServerActions ? 'Disable server actions' : 'Approve server actions'}</button>
        ) : null}
        <button type="button"
                className="wb-button wb-button--main wb-form-footer__primary"
                data-test-id="palette-capability-save"
                disabled={busy || !canSave}
                onClick={() => void apply()}>{approving ? 'Approve & save' : 'Save capabilities'}</button>
      </div>
      {asking && server ? (
        <ConfirmDialog open
                       scopeClassName={tileScopeClass(self)}
                       testId="palette-capability-server-modal"
                       confirmTestId="palette-capability-server-confirm"
                       title={server.allowServerActions ? 'Disable server actions?' : 'Approve server actions?'}
                       description={server.allowServerActions
                         ? 'Server actions from this palette become unavailable on the site.'
                         : 'Server code from this release will run with the capabilities you have selected.'}
                       confirmLabel={server.allowServerActions ? 'Disable' : 'Approve'}
                       tone={server.allowServerActions ? 'danger' : 'primary'}
                       busy={busy}
                       error={error}
                       onCancel={model.cancel}
                       onConfirm={() => void apply(!server.allowServerActions)} />
      ) : null}
    </>
  );
}

function EditPaletteCapabilitySettings(props: IPaletteSettingsProps): ReactElement {
  const model = useCapabilitySettings(props);
  const { snapshot, selected, busy, asking, error, note, pendingConsent, toggle } = model;
  const server = snapshot.external;
  return (
    <PaletteSettingsPanel topic="capabilities" busy={busy} tabular={props.tabular}>
      {server ? <p className="wb-panel__lead">{server.allowServerActions ? 'Server actions are enabled.' : 'This palette runs in client-only mode.'}</p> : null}
      {!snapshot.owner ? <p className="wb-panel__lead">A project owner manages these grants.</p> : null}
      {pendingConsent ? (
        <p className="wb-panel__lead"
           data-test-id="palette-capability-pending">
          {snapshot.owner
            ? 'Capabilities marked Approval required are not active yet. Check the ones you allow and save.'
            : 'Capabilities marked Approval required are not active yet until a project owner approves them.'}
        </p>
      ) : null}
      <PaletteCapabilityFields offers={snapshot.capabilities}
                               actions={snapshot.actions}
                               selected={selected}
                               disabled={busy || !snapshot.owner}
                               onToggle={toggle} />
      {error && !asking ? <p className="wb-problem"
                             role="alert"
                             data-test-id="palette-capability-error">{error}</p> : null}
      {note || busy ? <p className="wb-panel__lead"
                         role="status">{busy ? 'Saving changes…' : note}</p> : null}
      <CapabilitySettingsControls model={model} />
    </PaletteSettingsPanel>
  );
}

export function PaletteCapabilitySettings({
  palette,
  version,
  tabular = false,
  includeNativeContent = true,
}: {
  readonly palette: string;
  readonly version: string;
  readonly tabular?: boolean;
  readonly includeNativeContent?: boolean;
}): ReactElement {
  const palettes = useHostCapability('palettes');
  const path = palettes ? paletteCapabilityPath(palettes, { palette, version }) : null;
  const { loaded, retry } = usePaletteSettings<IPaletteCapabilitySnapshot>(path);
  if (!palettes || !path || !loaded?.ok) {
    return (
      <PaletteSettingsPanel topic="capabilities" tabular={tabular}>
        <PaletteSettingsStatus path={path} loaded={loaded} retry={retry} />
      </PaletteSettingsPanel>
    );
  }
  const settings = loaded.value;
  return (
    <>
      {settings.external || settings.capabilities.length ? (
        <EditPaletteCapabilitySettings palettes={palettes} path={path} initial={settings} tabular={tabular} />
      ) : (
        <PaletteSettingsPanel topic="capabilities" tabular={tabular}>
          <p className="wb-panel__lead">No server capabilities requested — blocks in this palette run without extra host permissions.</p>
        </PaletteSettingsPanel>
      )}
      {includeNativeContent && !settings.external ? <NativePaletteContent palette={palette} version={version} /> : null}
    </>
  );
}
