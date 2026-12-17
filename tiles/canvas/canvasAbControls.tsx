// Canvas toolbar A/B testing controls: 1-click Create A/B test, active branch switcher (unified @mosetta/ui Select),
// experiment link chip, and Roll out winner trigger.
import type { ReactElement } from 'react';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import type { ICanvasAbControls } from './useCanvasAbTesting';

export const AB_SPLIT_ICON = (
  <svg viewBox="0 0 16 16"
       fill="none"
       stroke="currentColor"
       strokeWidth="1.4"
       strokeLinecap="round"
       strokeLinejoin="round"
       aria-hidden="true">
    <path d="M8 13V8.2L4.2 4.2M8 8.2l3.8-4" />
    <path d="M3.5 6.8V3.5h3.3M12.5 6.8V3.5H9.2" />
  </svg>
);

const WINNER_ICON = (
  <svg viewBox="0 0 16 16"
       fill="none"
       stroke="currentColor"
       strokeWidth="1.5"
       strokeLinecap="round"
       strokeLinejoin="round"
       aria-hidden="true">
    <path d="M3.2 8.4l3.1 3.1L12.8 4.6" />
  </svg>
);

function uniqueSwitchGroups(switches: ICanvasAbControls['switches']) {
  const seen = new Set<string>();
  return switches.filter((sw) => {
    if (seen.has(sw.switchKey)) return false;
    seen.add(sw.switchKey);
    return true;
  });
}

export function CanvasAbControls({ ab }: { readonly ab: ICanvasAbControls }): ReactElement | null {
  const { switches, activeSwitch, activeBranch, canCreateAb, wrapTarget, canRollout } = ab;
  if (!switches.length && !canCreateAb) return null;

  const groups = uniqueSwitchGroups(switches);
  const branchOptions = activeSwitch
    ? activeSwitch.branches.map((branch) => ({
      value: branch,
      label: branch === activeSwitch.defaultBranch ? `Variant ${branch} (default)` : `Variant ${branch}`,
    }))
    : [];

  return (
    <div className="canvas-view__group canvas-view__ab-group"
         data-test-id="canvas-ab-bar">
      <span className="canvas-view__divider"
            aria-hidden="true" />
      {activeSwitch && activeBranch ? (
        <>
          {groups.length > 1 ? (
            <Select className="canvas-view__ab-select canvas-view__ab-select--exp"
                    testId="canvas-ab-experiment-select"
                    ariaLabel="Active A/B test"
                    tooltip="Choose which A/B test on this page to preview or roll out"
                    value={activeSwitch.switchKey}
                    options={groups.map((sw, index) => ({
                      value: sw.switchKey,
                      label: sw.experimentId ? sw.label : `A/B #${index + 1}`,
                    }))}
                    onChange={ab.selectSwitch} />
          ) : null}
          <Select className="canvas-view__ab-select"
                  testId="canvas-ab-branch-select"
                  ariaLabel="Active A/B branch"
                  tooltip="Switch the previewed A/B branch instantly without reloading the page"
                  value={activeBranch}
                  options={branchOptions}
                  onChange={(branch) => ab.selectBranch(activeSwitch, branch)} />
          <button type="button"
                  className={`canvas-view__ab-chip${activeSwitch.experimentId ? '' : ' canvas-view__ab-chip--unlinked'}`}
                  data-test-id="canvas-ab-link-button"
                  data-action="link-ab"
                  data-linked={Boolean(activeSwitch.experimentId) || undefined}
                  data-tooltip={activeSwitch.experimentId
                    ? `Linked to ${activeSwitch.experimentId} — click to change or create an experiment`
                    : 'No experiment linked yet — click to link an existing experiment or create one'}
                  onClick={() => ab.openLink(activeSwitch)}>
            {activeSwitch.experimentId ? activeSwitch.label : 'Link experiment'}
          </button>
          {canRollout ? (
            <button type="button"
                    className="canvas-view__ab-rollout"
                    data-test-id="canvas-ab-rollout-button"
                    data-action="rollout-ab"
                    data-tooltip="Roll out the winning branch — unwrap VariantSwitch and remove losing branches"
                    onClick={() => ab.openRollout(activeSwitch)}>
              {WINNER_ICON}
              <span>Roll out winner</span>
            </button>
          ) : null}
        </>
      ) : null}
      {canCreateAb && wrapTarget && !ab.enclosingBranch ? (
        <button type="button"
                className="canvas-view__ab-create"
                data-test-id="canvas-ab-create-button"
                data-action="create-ab"
                data-tooltip={`Create A/B test — wrap ${wrapTarget.label} in VariantSwitch with branches A and B`}
                aria-label="Create A/B test"
                onClick={() => ab.createAbTest()}>
          {AB_SPLIT_ICON}
          <span>{switches.length ? 'New A/B' : 'Create A/B'}</span>
        </button>
      ) : null}
    </div>
  );
}
