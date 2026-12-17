// Portalled modal to safely roll out a winning A/B branch and remove the VariantSwitch wrapper.
import { useState } from 'react';
import type { ReactPortal } from 'react';
import { createPortal } from 'react-dom';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import type { IVariantSwitchInfo } from './abTestingModel';

export interface IAbRolloutWinnerModalProps {
  readonly host: Document;
  readonly sw: IVariantSwitchInfo;
  readonly initialBranch: string;
  readonly fromRevision: number | null;
  readonly hasConflict: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly canPublishAfter: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: (winnerBranch: string, openPublishAfter: boolean) => void;
}

export function AbRolloutWinnerModal(props: IAbRolloutWinnerModalProps): ReactPortal {
  const { host, sw, initialBranch, fromRevision, hasConflict, busy, error, canPublishAfter, onCancel, onConfirm } = props;
  const self = useComponent().reference;
  const [winner, setWinner] = useState(initialBranch);
  const losing = sw.branches.filter((branch) => branch !== winner);
  const winnerCount = sw.childCountByBranch[winner] ?? 0;

  const branchOptions = sw.branches.map((branch) => {
    const count = sw.childCountByBranch[branch] ?? 0;
    const suffix = count === 1 ? '1 block' : `${count} blocks`;
    return { value: branch, label: `Variant ${branch} · ${suffix}` };
  });

  return createPortal(
    <div className={tileScopeClass(self)}
         style={{ display: 'contents' }}>
      <div className="canvas-ab-modal__overlay"
           data-test-id="ab-rollout-modal"
           onClick={() => { if (!busy) onCancel(); }}
           onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onCancel(); }}>
        <div className="canvas-ab-modal"
             role="dialog"
             aria-label="Roll out winning A/B variant"
             aria-busy={busy || undefined}
             data-frozen={busy || undefined}
             onClick={(e) => e.stopPropagation()}>
          <div className="canvas-ab-modal__title">Roll out winner</div>
          <p className="canvas-ab-modal__text">
            {sw.experimentId
              ? `Unwrap "${sw.label}" and replace it with the winning branch directly on the page.`
              : 'Unwrap this VariantSwitch and keep only the winning branch on the page.'}
          </p>
          <div className="canvas-ab-modal__field">
            <label className="canvas-ab-modal__label">Winning branch</label>
            <Select testId="ab-rollout-branch-select"
                    ariaLabel="Winning branch"
                    disabled={busy}
                    value={winner}
                    options={branchOptions}
                    onChange={setWinner} />
          </div>
          <div className="canvas-ab-modal__summary"
               data-test-id="ab-rollout-summary">
            <div>
              Keeps <strong>{`Variant ${winner}`}</strong> ({winnerCount === 1 ? '1 block' : `${winnerCount} blocks`}) as clean page content.
            </div>
            {losing.length > 0 ? (
              <div>
                Removes VariantSwitch wrapper and losing {losing.length === 1 ? `branch ${losing[0]}` : `branches ${losing.join(', ')}`} — no dead branches left.
              </div>
            ) : null}
            <div>
              {fromRevision !== null
                ? `Creates a draft from r${fromRevision}, verifies permissions, and saves the clean page.`
                : 'Verifies permissions and draft revision sequence before saving.'}
            </div>
          </div>
          {hasConflict ? (
            <div className="canvas-ab-modal__error"
                 data-test-id="ab-rollout-conflict">
              Unresolved draft conflict — fork or roll back the draft before rolling out a winner.
            </div>
          ) : null}
          {error ? (
            <div className="canvas-ab-modal__error"
                 data-test-id="ab-rollout-error">
              {error}
            </div>
          ) : null}
          <div className="canvas-ab-modal__buttons">
            <button type="button"
                    className="canvas-ab-modal__button"
                    data-test-id="ab-rollout-cancel"
                    disabled={busy}
                    onClick={onCancel}>
              Cancel
            </button>
            <button type="button"
                    className="canvas-ab-modal__button"
                    data-test-id="ab-rollout-confirm"
                    disabled={busy || hasConflict}
                    onClick={() => onConfirm(winner, false)}>
              {busy ? 'Rolling out…' : 'Roll out to draft'}
            </button>
            {canPublishAfter ? (
              <button type="button"
                      className="canvas-ab-modal__button canvas-ab-modal__button--primary"
                      data-test-id="ab-rollout-publish"
                      disabled={busy || hasConflict}
                      onClick={() => onConfirm(winner, true)}>
                {busy ? 'Rolling out…' : 'Roll out & Publish'}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    host.body,
  );
}
