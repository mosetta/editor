// Pure grant evaluation helpers for declarative action capabilities, host runtime grants, and publisher doors.
import type { IDescribedAction, TActionCapability } from '@mosetta/server-action/core';
import { CAPABILITY_DESCRIPTION } from '../content/paletteCapabilitiesFields';
import type { IPaletteCapabilitySnapshot, IPaletteHostGrants } from '../content/paletteConsentClient';
import { PaletteServerModel } from '../content/paletteServerClient';
import type { ITakenPalette } from '../content/paletteServerClient';

export type TGrantChipStatus = 'granted' | 'pending' | 'unavailable';

export interface IActionGrantChip {
  readonly kind: 'capability' | 'host' | 'publisher';
  readonly name: string;
  readonly status: TGrantChipStatus;
  readonly required: boolean;
  readonly requested: boolean;
  readonly reason: string;
}

const TRUSTED_ADMIN_PALETTES = new Set(['@mosetta/editor', '@mosetta/platform']);

/** Resolves the status and explanation for one declarative capability on a server action. */
export function evaluateCapabilityChip(
  name: TActionCapability,
  action: IDescribedAction,
  context: { readonly palette: string; readonly snapshot: IPaletteCapabilitySnapshot | undefined },
): IActionGrantChip {
  const { palette, snapshot } = context;
  const legacy = action.capabilities === undefined;
  const required = legacy ? name !== 'admin.api' : action.capabilities.includes(name);
  const optional = Boolean(action.optionalCapabilities?.includes(name));
  const requested = required || optional;
  if (!requested) {
    return {
      kind: 'capability',
      name,
      status: 'unavailable',
      required: false,
      requested: false,
      reason: `Not requested by this action. ${CAPABILITY_DESCRIPTION[name]}`,
    };
  }
  const offer = snapshot?.capabilities.find((entry) => entry.name === name);
  const extBlocked = Boolean(snapshot?.external && (!snapshot.external.enabled || !snapshot.external.allowServerActions));
  if (offer) {
    if (offer.needsConsent || (extBlocked && required && !snapshot?.reviewedVersion)) {
      return {
        kind: 'capability',
        name,
        status: 'pending',
        required,
        requested: true,
        reason: `Awaiting project owner approval. ${CAPABILITY_DESCRIPTION[name]}`,
      };
    }
    if (extBlocked) {
      return {
        kind: 'capability',
        name,
        status: 'unavailable',
        required,
        requested: true,
        reason: `External palette server actions are currently disabled. ${CAPABILITY_DESCRIPTION[name]}`,
      };
    }
    if (offer.granted) {
      return {
        kind: 'capability',
        name,
        status: 'granted',
        required,
        requested: true,
        reason: `Approved by palette policy. ${CAPABILITY_DESCRIPTION[name]}`,
      };
    }
    return {
      kind: 'capability',
      name,
      status: 'unavailable',
      required,
      requested: true,
      reason: `Withheld by palette capability policy. ${CAPABILITY_DESCRIPTION[name]}`,
    };
  }
  const adminBlocked = name === 'admin.api' && !TRUSTED_ADMIN_PALETTES.has(palette);
  return {
    kind: 'capability',
    name,
    status: adminBlocked ? 'unavailable' : 'granted',
    required,
    requested: true,
    reason: adminBlocked
      ? `Restricted to trusted system palettes without explicit approval. ${CAPABILITY_DESCRIPTION[name]}`
      : `Granted by host default policy. ${CAPABILITY_DESCRIPTION[name]}`,
  };
}

/** Builds truthful host runtime grant chips (`database`, `secrets`, `telemetry`, `content.write`) and publisher grants. */
export function buildHostGrantChips(
  hostGrants: IPaletteHostGrants | undefined,
  external: boolean,
  service: ITakenPalette | undefined,
): readonly IActionGrantChip[] {
  const chips: IActionGrantChip[] = [];
  if (hostGrants) {
    const extNote = 'Withheld by host for external (ext/*) palettes.';
    chips.push(
      {
        kind: 'host',
        name: 'database',
        status: hostGrants.database ? 'granted' : 'unavailable',
        required: false,
        requested: true,
        reason: hostGrants.database
          ? 'Project database (DATABASE) binding is available to this palette.'
          : (external ? extNote : 'Host database binding is not configured on this installation.'),
      },
      {
        kind: 'host',
        name: 'secrets',
        status: hostGrants.secrets ? 'granted' : 'unavailable',
        required: false,
        requested: true,
        reason: hostGrants.secrets
          ? 'Project secrets (SECRETS) binding is available to this palette.'
          : (external ? extNote : 'Host secrets store is not configured on this installation.'),
      },
      {
        kind: 'host',
        name: 'telemetry',
        status: hostGrants.telemetry ? 'granted' : 'unavailable',
        required: false,
        requested: true,
        reason: hostGrants.telemetry
          ? 'Host telemetry sink receives execution events and trace correlation.'
          : 'Telemetry sink is not configured on this host.',
      },
      {
        kind: 'host',
        name: 'content.write',
        status: hostGrants.contentWrite ? 'granted' : 'unavailable',
        required: false,
        requested: true,
        reason: hostGrants.contentWrite
          ? 'Read-write content store is available to this palette.'
          : (external ? 'External palettes are restricted to read-only content access.' : 'Content store is read-only on this host.'),
      },
    );
  }
  if (service) {
    for (const grant of service.grant) {
      const door = PaletteServerModel.DOORS[grant];
      chips.push({
        kind: 'publisher',
        name: grant,
        status: 'granted',
        required: false,
        requested: true,
        reason: door ? `${door.title}: ${door.about}` : `Granted to remote palette publisher (${service.publisher}).`,
      });
    }
  }
  return chips;
}
