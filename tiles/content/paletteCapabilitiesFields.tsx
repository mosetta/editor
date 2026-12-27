import type { ReactElement } from 'react';
import type { TActionCapability } from '@mosetta/server-action/core';

export interface IPaletteActionOffer {
  readonly moduleId: string;
  readonly name: string;
  readonly required: readonly TActionCapability[];
  readonly optional: readonly TActionCapability[];
}

export interface IPaletteCapabilityOffer {
  readonly name: TActionCapability;
  readonly required: boolean;
  readonly granted: boolean;
  readonly needsConsent: boolean;
}

export const CAPABILITY_DESCRIPTION: Readonly<Record<TActionCapability, string>> = {
  'content.read': 'Read site content within the caller’s access.',
  'content.write': 'Create, edit, publish, and delete site content within the caller’s access.',
  'media.read': 'Browse and inspect project media files.',
  'media.write': 'Upload, update, and delete project media files.',
  'previews.share': 'Create and revoke shareable preview links.',
  'code.read': 'Read published code bundles and manifests.',
  'code.manage': 'Manage installed palettes and releases.',
  'repositories.read': 'Read connected source repositories.',
  'database.read': 'Query the palette’s isolated SQLite database.',
  'database.write': 'Write to the palette’s isolated SQLite database.',
  'actions.invoke': 'Invoke server actions of other palettes on behalf of the caller.',
  'admin.api': 'Use the local administration API with the signed-in person’s permissions.',
  'block.settings': 'Read the settings of the block that started the action.',
  'secrets': 'Read sealed palette secrets.',
};

export function paletteActionLabel(action: IPaletteActionOffer): string {
  const module = action.moduleId.split('/').at(-2) ?? action.moduleId;
  return `${module}.${action.name}`;
}

export function offeredCapabilities(actions: readonly IPaletteActionOffer[]): IPaletteCapabilityOffer[] {
  return (Object.keys(CAPABILITY_DESCRIPTION) as TActionCapability[]).flatMap((name) => {
    const required = actions.some((action) => action.required.includes(name));
    if (!required && !actions.some((action) => action.optional.includes(name))) return [];
    return [{ name, required, granted: true, needsConsent: false }];
  });
}

export function PaletteCapabilityFields({ offers, actions, selected, disabled, onToggle }: {
  readonly offers: readonly IPaletteCapabilityOffer[];
  readonly actions: readonly IPaletteActionOffer[];
  readonly selected: ReadonlySet<TActionCapability>;
  readonly disabled: boolean;
  readonly onToggle: (name: TActionCapability, allowed: boolean) => void;
}): ReactElement {
  if (!offers.length) return <p className="wb-panel__lead">This release requests no capabilities.</p>;
  return (
    <div className="wb-table-wrap"
         data-test-id="palette-capability-matrix">
      <table className="wb-data-table palette-table"
             aria-label="Palette server capabilities">
        <thead>
          <tr>
            <th className="palette-table__col-name">Capability</th>
            <th className="palette-table__col-mode">Mode</th>
            <th className="palette-table__col-desc">Description</th>
            <th className="palette-table__col-toggle">Granted</th>
          </tr>
        </thead>
        <tbody>
          {offers.map(({ name, required, needsConsent }) => {
            const enabled = selected.has(name);
            const affected = actions.filter((action) => action.required.includes(name));
            return (
              <tr key={name}
                  data-test-id="palette-capability-row"
                  data-capability={name}>
                <td>
                  <code className="palette-table__code">{name}</code>
                </td>
                <td>
                  <span className={`wb-pill${needsConsent ? ' wb-pill--warn' : ''}`}>
                    {needsConsent ? 'Approval required' : required ? 'Required' : 'Optional'}
                  </span>
                </td>
                <td>
                  <p className="palette-table__desc">{CAPABILITY_DESCRIPTION[name]}</p>
                  {!enabled && affected.length > 0 ? (
                    <p className="palette-consent__hint palette-consent__hint--warning"
                       data-test-id="palette-capability-affected">
                      {`These actions are unavailable without this capability: ${Array.from(new Set(affected.map(paletteActionLabel))).join(', ')}.`}
                    </p>
                  ) : null}
                </td>
                <td className="palette-table__col-toggle">
                  <input type="checkbox"
                         className="palette-table__check"
                         aria-label={`Grant ${name}`}
                         data-test-id="palette-capability-toggle"
                         checked={enabled}
                         disabled={disabled}
                         onChange={(event) => onToggle(name, event.target.checked)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
