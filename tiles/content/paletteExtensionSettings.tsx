/** @ui-case workbench.distributions.extension-settings — Owners inspect a palette's UI slots and data extension points in tabular views and toggle each on or off */
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { TExtensionKind } from '@mosetta/core/internal';
import { announceExtensionChange } from '../workbench/extensionChanges';
import { useHostCapability } from '../workbench/projectInfo';
import { paletteExtensionsPath, paletteRequest } from './paletteConsentClient';
import type { IPaletteExtensionsSnapshot } from './paletteConsentClient';
import './paletteConsent.css';
import { PaletteSettingsPanel, PaletteSettingsStatus, usePaletteSettings } from './paletteSettingsPanel';

export type TExtensionFilterKind = 'slot' | 'point' | 'all';

const MCP_TOOLS_POINT = 'mosetta.mcp-tools';

interface IGroupedExtension {
  readonly kind: TExtensionKind;
  readonly name: string;
  readonly enabled: boolean;
  readonly sources: readonly string[];
  readonly hint: string;
}

/** Groups palette UI slots and non-MCP data extension points (MCP is managed exclusively in /workbench/mcp). */
export function groupPaletteExtensions(
  snapshot: IPaletteExtensionsSnapshot,
  kindFilter: TExtensionFilterKind = 'all',
): IGroupedExtension[] {
  const groups: IGroupedExtension[] = [];
  if (kindFilter === 'all' || kindFilter === 'slot') {
    const slots = new Map<string, { enabled: boolean; tiles: string[] }>();
    for (const slot of snapshot.slots) {
      const entry = slots.get(slot.target) ?? { enabled: slot.enabled, tiles: [] };
      entry.tiles.push(slot.tile);
      slots.set(slot.target, entry);
    }
    for (const [target, entry] of slots) {
      groups.push({
        kind: 'slot',
        name: target,
        enabled: entry.enabled,
        sources: entry.tiles,
        hint: `Renders ${entry.tiles.join(', ')} inside the "${target}" slot.`,
      });
    }
  }
  if (kindFilter === 'all' || kindFilter === 'point') {
    const points = new Map<string, { enabled: boolean; actions: string[]; description: string }>();
    for (const pt of snapshot.points) {
      if (pt.point === MCP_TOOLS_POINT) continue;
      const entry = points.get(pt.point) ?? { enabled: pt.enabled, actions: [], description: pt.description };
      entry.actions.push(pt.action);
      if (!entry.description && pt.description) entry.description = pt.description;
      points.set(pt.point, entry);
    }
    for (const [point, entry] of points) {
      groups.push({
        kind: 'point',
        name: point,
        enabled: entry.enabled,
        sources: entry.actions,
        hint: entry.description || `Answers "${point}" queries via ${entry.actions.join(', ')}.`,
      });
    }
  }
  return groups;
}

function panelTitleFor(kind: TExtensionFilterKind): string {
  if (kind === 'slot') return 'UI Slots';
  if (kind === 'point') return 'Data Extension Points';
  return 'Extensions';
}

function emptyMessageFor(kind: TExtensionFilterKind): string {
  if (kind === 'slot') return 'No UI slot extensions declared by this palette.';
  if (kind === 'point') return 'No data extension points declared by this palette.';
  return 'No UI slots or data extension points declared by this palette.';
}

function EditPaletteExtensions({
  path,
  initial,
  kind,
  tabular,
}: {
  readonly path: string;
  readonly initial: IPaletteExtensionsSnapshot;
  readonly kind: TExtensionFilterKind;
  readonly tabular: boolean;
}): ReactElement {
  const [snapshot, setSnapshot] = useState(initial);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const groups = groupPaletteExtensions(snapshot, kind);
  const busy = busyKey !== null;
  const isExternal = snapshot.external === true || snapshot.source.startsWith('ext/');
  const versionMode = isExternal ? 'pinned' : 'latest';
  const versionLabel = `v${snapshot.version} (${versionMode})`;
  const firstColumnLabel = kind === 'slot' ? 'Slot' : 'Extension';

  const toggle = async (itemKind: TExtensionKind, name: string, enabled: boolean): Promise<void> => {
    if (busy || !snapshot.owner) return;
    setBusyKey(`${itemKind}:${name}`);
    setError(null);
    setNote(null);
    try {
      const reply = await paletteRequest<IPaletteExtensionsSnapshot>(path, 'PATCH', { body: { kind: itemKind, name, enabled } });
      if (!reply.ok) {
        setError(reply.message);
        return;
      }
      setSnapshot(reply.value);
      announceExtensionChange({ name, kind: itemKind, palette: snapshot.palette, enabled });
      setNote(enabled ? `Enabled ${name}.` : `Disabled ${name}.`);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <PaletteSettingsPanel topic="extensions" title={panelTitleFor(kind)} busy={busy} tabular={tabular}>
      <p className="wb-panel__lead">
        {snapshot.owner
          ? 'Enabled by default when installed. Uncheck an extension to disable it on this site without removing the palette.'
          : 'A project owner manages these extensions.'}
      </p>
      <div className="wb-table-wrap"
           data-test-id="palette-extension-list">
        <table className="wb-data-table palette-table"
               aria-label={panelTitleFor(kind)}>
          <thead>
            <tr>
              <th className="palette-table__col-name">{firstColumnLabel}</th>
              <th className="palette-table__col-version">Version</th>
              <th className="palette-table__col-desc">Description</th>
              <th className="palette-table__col-toggle">Enabled</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((item) => (
              <tr key={`${item.kind}:${item.name}`}
                  className={item.enabled ? undefined : 'palette-table__row--disabled'}
                  data-test-id="palette-extension-row"
                  data-extension-kind={item.kind}
                  data-extension-name={item.name}>
                <td>
                  <div className="palette-table__name-cell">
                    <code className="palette-table__code">{item.name}</code>
                    {item.enabled ? null : (
                      <span className="wb-pill palette-consent__version--disabled"
                            data-test-id="palette-extension-disabled-badge">Disabled</span>
                    )}
                  </div>
                </td>
                <td>
                  <span className={`wb-pill palette-consent__version${item.enabled ? '' : ' palette-consent__version--disabled'}`}
                        data-test-id="palette-extension-version"
                        data-version={snapshot.version}
                        data-version-mode={versionMode}
                        data-disabled={item.enabled ? undefined : 'true'}>
                    {versionLabel}
                  </span>
                </td>
                <td>
                  <p className="palette-table__desc">{item.hint}</p>
                </td>
                <td className="palette-table__col-toggle">
                  <input type="checkbox"
                         className="palette-table__check"
                         aria-label={`Toggle ${item.name}`}
                         data-test-id="palette-extension-toggle"
                         data-extension-kind={item.kind}
                         data-extension-name={item.name}
                         checked={item.enabled}
                         disabled={busy || !snapshot.owner}
                         onChange={(event) => void toggle(item.kind, item.name, event.target.checked)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p className="wb-problem"
                  role="alert"
                  data-test-id="palette-extension-error">{error}</p> : null}
      {note || busy ? <p className="wb-panel__lead"
                         role="status"
                         data-test-id="palette-extension-status">{busy ? 'Saving changes…' : note}</p> : null}
    </PaletteSettingsPanel>
  );
}

export function PaletteExtensionSettings({
  palette,
  version,
  kind = 'all',
  tabular = false,
}: {
  readonly palette: string;
  readonly version: string;
  readonly kind?: TExtensionFilterKind;
  readonly tabular?: boolean;
}): ReactElement {
  const palettes = useHostCapability('palettes');
  const path = palettes ? paletteExtensionsPath(palettes, { palette, version }) : null;
  const { loaded, retry } = usePaletteSettings<IPaletteExtensionsSnapshot>(path);
  const title = panelTitleFor(kind);
  if (!palettes || !path || !loaded?.ok) {
    return (
      <PaletteSettingsPanel topic="extensions" title={title} tabular={tabular}>
        <PaletteSettingsStatus path={path} loaded={loaded} retry={retry} />
      </PaletteSettingsPanel>
    );
  }
  const snapshot = loaded.value;
  const groups = groupPaletteExtensions(snapshot, kind);
  if (!groups.length) {
    return (
      <PaletteSettingsPanel topic="extensions" title={title} tabular={tabular}>
        <p className="wb-panel__lead">{emptyMessageFor(kind)}</p>
      </PaletteSettingsPanel>
    );
  }
  return <EditPaletteExtensions path={path} initial={snapshot} kind={kind} tabular={tabular} />;
}
