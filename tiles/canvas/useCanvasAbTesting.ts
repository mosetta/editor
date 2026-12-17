// Canvas A/B testing controller: manages active branch switching without iframe reloads,
// 1-click VariantSwitch wrapping, experiment linking, and safe winner rollout with conflict/permission checks.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useComponent, useDi, useDiOptional } from '@mosetta/react';
import type { EditingSession, ICatalogEntry, IEditingState } from '@mosetta/content';
import { noticesOf } from '../content/editingNotices';
import { WORKSPACE_TOKEN } from '../workbench/workspace';
import type { ICanvasPublishControls } from './canvasSessionActions';
import { AbActionClient } from './abActionClient';
import { AbTestingModel, EXPERIMENTS_PALETTE } from './abTestingModel';
import type { IEnclosingVariantBranch, IVariantSwitchInfo, TWrapTarget } from './abTestingModel';
import { AbTestingOps } from './abTestingOps';

export interface ICanvasAbControls {
  readonly switches: readonly IVariantSwitchInfo[];
  readonly activeSwitch: IVariantSwitchInfo | null;
  readonly activeBranch: string | null;
  readonly enclosingBranch: IEnclosingVariantBranch | null;
  readonly wrapTarget: TWrapTarget | null;
  readonly canCreateAb: boolean;
  readonly canRollout: boolean;
  readonly experimentsVersion: string | null;
  readonly linkSwitch: IVariantSwitchInfo | null;
  readonly rolloutSwitch: IVariantSwitchInfo | null;
  readonly rolloutBusy: boolean;
  readonly rolloutError: string | null;
  readonly selectSwitch: (switchKey: string) => void;
  readonly selectBranch: (sw: IVariantSwitchInfo, branch: string) => void;
  readonly createAbTest: (targetNodeId?: string) => void;
  readonly openLink: (sw: IVariantSwitchInfo) => void;
  readonly closeLink: () => void;
  readonly applyExperimentId: (sw: IVariantSwitchInfo, experimentId: string) => void;
  readonly openSwitchSettings: (sw: IVariantSwitchInfo) => void;
  readonly openRollout: (sw: IVariantSwitchInfo) => void;
  readonly closeRollout: () => void;
  readonly confirmRollout: (winnerBranch: string, openPublishAfter: boolean) => Promise<void>;
}

function formatRolloutError(code: string, message: string): string {
  if (code === 'CONFLICT') return 'Draft changed in another session (revision conflict). Fork or roll back before rolling out.';
  if (code === 'FORBIDDEN' || code === 'UNAUTHORIZED') return 'You do not have permission to save changes to this page.';
  return message || code;
}

export function useCanvasAbTesting(options: {
  readonly session: EditingSession;
  readonly state: IEditingState;
  readonly components: readonly ICatalogEntry[];
  readonly pub: ICanvasPublishControls;
  readonly onOpenSettingsForNode: (nodeId: string) => void;
}): ICanvasAbControls {
  const { session, state, components, pub, onOpenSettingsForNode } = options;
  const di = useDi(DI_CONTAINER_TOKEN);
  const self = useComponent().reference;
  const notices = noticesOf(di);
  const workspace = useDiOptional(WORKSPACE_TOKEN);

  const switches = useMemo(() => AbTestingModel.collectSwitches(state.doc, components), [state.doc, components]);
  const switchEntry = useMemo(() => AbTestingModel.findSwitchEntry(components), [components]);
  const enclosingBranch = useMemo(
    () => AbTestingModel.findEnclosingBranch(state.doc, state.selectedNodeId, components, state.views),
    [state.doc, state.selectedNodeId, components, state.views],
  );

  const [pickedSwitchKey, setPickedSwitchKey] = useState<string | null>(null);
  const [linkSwitchId, setLinkSwitchId] = useState<string | null>(null);
  const [rolloutSwitchId, setRolloutSwitchId] = useState<string | null>(null);
  const [rolloutBusy, setRolloutBusy] = useState(false);
  const [rolloutError, setRolloutError] = useState<string | null>(null);

  // Follow selection automatically when the author selects a node inside an inactive branch in TreeView.
  const lastSyncedSelectionRef = useRef<string | null>(null);
  useEffect(() => {
    const selectedId = state.selectedNodeId;
    if (selectedId === lastSyncedSelectionRef.current) return;
    lastSyncedSelectionRef.current = selectedId;
    if (!enclosingBranch) return;
    setPickedSwitchKey(enclosingBranch.switchKey);
    if (!enclosingBranch.isSwitchSelf && !enclosingBranch.isActive) {
      const sw = switches.find((entry) => entry.nodeId === enclosingBranch.switchId);
      if (sw) AbTestingModel.setActiveBranch(session, sw, enclosingBranch.branch);
    }
  }, [state.selectedNodeId, enclosingBranch, switches, session]);

  const activeSwitch = useMemo(() => {
    if (!switches.length) return null;
    if (enclosingBranch) {
      const fromSelection = switches.find((sw) => sw.nodeId === enclosingBranch.switchId);
      if (fromSelection) return fromSelection;
    }
    if (pickedSwitchKey) {
      const fromPick = switches.find((sw) => sw.switchKey === pickedSwitchKey || sw.nodeId === pickedSwitchKey);
      if (fromPick) return fromPick;
    }
    return switches[0] ?? null;
  }, [switches, enclosingBranch, pickedSwitchKey]);

  const activeBranch = activeSwitch ? AbTestingModel.activeBranchOf(activeSwitch, state.views) : null;
  const wrapTarget = useMemo(
    () => (state.revision === null ? AbTestingModel.canWrapTarget(state.doc, state.selectedNodeId, components) : null),
    [state.revision, state.doc, state.selectedNodeId, components],
  );
  const canCreateAb = state.revision === null && Boolean(switchEntry) && wrapTarget !== null;
  const canRollout = Boolean(activeSwitch) && (state.revision === null || (!pub.pageLocked && state.target !== null));
  const experimentsVersion = AbTestingModel.experimentsPaletteVersion(components, activeSwitch?.reference ?? switchEntry?.id);

  const selectBranch = useCallback((sw: IVariantSwitchInfo, branch: string): void => {
    AbTestingModel.setActiveBranch(session, sw, branch);
    setPickedSwitchKey(sw.switchKey);
    const snap = session.snapshot();
    const current = AbTestingModel.findEnclosingBranch(snap.doc, snap.selectedNodeId, components, snap.views);
    if (current && current.switchId === sw.nodeId && !current.isSwitchSelf && current.branch !== branch) {
      const nextFocus = AbTestingOps.firstChildInBranch(snap.doc, sw.nodeId, branch) ?? sw.nodeId;
      lastSyncedSelectionRef.current = nextFocus;
      session.selectNode(nextFocus);
    }
  }, [session, components]);

  const createAbTest = useCallback((targetNodeId?: string): void => {
    if (!switchEntry || state.revision !== null) return;
    const target = targetNodeId !== undefined
      ? AbTestingModel.canWrapTarget(session.snapshot().doc, targetNodeId, components)
      : wrapTarget;
    if (!target) return;
    const switchId = AbTestingOps.wrapInSession(session, switchEntry, target);
    if (!switchId) {
      notices?.show('refuse', 'Could not create an A/B test on this selection');
      return;
    }
    setPickedSwitchKey(switchId);
    notices?.show('publish', 'Created A/B test — editing Variant B');
  }, [switchEntry, state.revision, session, components, wrapTarget, notices]);

  const applyExperimentId = useCallback((sw: IVariantSwitchInfo, experimentId: string): void => {
    const trimmed = experimentId.trim();
    const prevBranch = AbTestingModel.activeBranchOf(sw, session.snapshot().views);
    session.updateNodeSettings(sw.nodeId, { [sw.descriptor.settingKey]: trimmed });
    const nextKey = trimmed || sw.nodeId;
    AbTestingModel.setActiveBranch(session, { ...sw, experimentId: trimmed, switchKey: nextKey }, prevBranch);
    setPickedSwitchKey(nextKey);
    const label = trimmed.startsWith(`${EXPERIMENTS_PALETTE}:`) ? trimmed.slice(EXPERIMENTS_PALETTE.length + 1) : (trimmed || 'none');
    notices?.show('publish', trimmed ? `Linked experiment ${label}` : 'Unlinked experiment');
  }, [session, notices]);

  const openSwitchSettings = useCallback((sw: IVariantSwitchInfo): void => {
    setLinkSwitchId(null);
    onOpenSettingsForNode(sw.nodeId);
  }, [onOpenSettingsForNode]);

  const linkSwitch = linkSwitchId ? switches.find((sw) => sw.nodeId === linkSwitchId) ?? null : null;
  const rolloutSwitch = rolloutSwitchId ? switches.find((sw) => sw.nodeId === rolloutSwitchId) ?? null : null;

  const confirmRollout = useCallback(async (winnerBranch: string, openPublishAfter: boolean): Promise<void> => {
    if (!rolloutSwitch || rolloutBusy) return;
    const snap = session.snapshot();
    if (!snap.doc || !snap.pageName) return;
    if (snap.saveFailure === 'CONFLICT') {
      setRolloutError(formatRolloutError('CONFLICT', ''));
      return;
    }
    if (!snap.target) {
      const ok = AbTestingOps.unwrapInSessionOffline(session, rolloutSwitch.nodeId, winnerBranch, components);
      if (ok) {
        setRolloutSwitchId(null);
        setRolloutError(null);
        notices?.show('publish', `Rolled out Variant ${winnerBranch}`);
      } else {
        setRolloutError('Could not unwrap this A/B test.');
      }
      return;
    }

    setRolloutBusy(true);
    setRolloutError(null);
    try {
      let workingDraftId = snap.draftId;
      let workingDoc = snap.doc;
      let workingSeq = snap.seq;
      let workingTarget = snap.target;

      if (snap.revision !== null || workingDraftId === null) {
        const created = await AbActionClient.createDraft(di, self, {
          name: snap.pageName, target: snap.target, fromRev: snap.revision ?? 1, kind: snap.kind,
        });
        if (!created.ok) {
          setRolloutError(formatRolloutError(created.code, created.message));
          return;
        }
        const loaded = await AbActionClient.loadDraft(di, self, {
          name: snap.pageName, draftId: created.data.draftId, kind: snap.kind,
        });
        if (!loaded.ok) {
          setRolloutError(formatRolloutError(loaded.code, loaded.message));
          return;
        }
        workingDraftId = created.data.draftId;
        workingDoc = loaded.data.draft.doc;
        workingSeq = loaded.data.draft.doc.seq ?? 1;
        workingTarget = loaded.data.target;
      }

      const unwrapped = AbTestingOps.unwrapSwitch(workingDoc, rolloutSwitch.nodeId, winnerBranch, components);
      if (!unwrapped.ok) {
        setRolloutError(unwrapped.message);
        return;
      }
      const nextSeq = workingSeq + 1;
      const saved = await AbActionClient.saveDraft(di, self, {
        name: snap.pageName,
        target: workingTarget,
        draftId: workingDraftId,
        kind: snap.kind,
        page: { ...unwrapped.nextDoc, seq: nextSeq },
      });
      if (!saved.ok) {
        if (saved.code === 'CONFLICT' && snap.draftId === workingDraftId) session.markSaveFailed('CONFLICT');
        setRolloutError(formatRolloutError(saved.code, saved.message));
        return;
      }

      const openedDoc = { ...unwrapped.nextDoc, seq: nextSeq };
      session.openPage(snap.pageName, workingDraftId, openedDoc, snap.kind, workingTarget);
      session.selectNode(unwrapped.focusNodeId);
      if (snap.revision !== null && workspace) {
        workspace.open({ kind: snap.kind, page: snap.pageName, draftId: workingDraftId });
      }
      setRolloutSwitchId(null);
      notices?.show('publish', `Rolled out Variant ${winnerBranch}`);
      if (openPublishAfter) {
        pub.setPublishError(null);
        pub.setPublishAsk(true);
      }
    } finally {
      setRolloutBusy(false);
    }
  }, [rolloutSwitch, rolloutBusy, session, components, di, self, notices, workspace, pub]);

  return {
    switches,
    activeSwitch,
    activeBranch,
    enclosingBranch,
    wrapTarget,
    canCreateAb,
    canRollout,
    experimentsVersion,
    linkSwitch,
    rolloutSwitch,
    rolloutBusy,
    rolloutError,
    selectSwitch: setPickedSwitchKey,
    selectBranch,
    createAbTest,
    openLink: (sw) => setLinkSwitchId(sw.nodeId),
    closeLink: () => setLinkSwitchId(null),
    applyExperimentId,
    openSwitchSettings,
    openRollout: (sw) => {
      setRolloutError(null);
      setRolloutSwitchId(sw.nodeId);
    },
    closeRollout: () => {
      if (!rolloutBusy) {
        setRolloutSwitchId(null);
        setRolloutError(null);
      }
    },
    confirmRollout,
  };
}
