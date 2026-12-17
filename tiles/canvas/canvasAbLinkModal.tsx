// Portalled modal to link an existing experiment or quick-create a 50/50 split on a VariantSwitch.
import { useEffect, useState } from 'react';
import type { ReactPortal } from 'react';
import { createPortal } from 'react-dom';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useComponent, useDi } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import { AbActionClient } from './abActionClient';
import { AbTestingModel, EXPERIMENTS_PALETTE } from './abTestingModel';
import type { IVariantSwitchInfo } from './abTestingModel';

const VALID_EXPERIMENT_KEY = /^[a-z][a-z0-9_-]{0,63}$/;
const NONE_VALUE = '__none__';

export interface IAbExperimentLinkModalProps {
  readonly host: Document;
  readonly pageName: string | null;
  readonly sw: IVariantSwitchInfo;
  readonly experimentsVersion: string | null;
  readonly onLink: (experimentId: string) => void;
  readonly onOpenSettings: () => void;
  readonly onClose: () => void;
}

export function AbExperimentLinkModal(props: IAbExperimentLinkModalProps): ReactPortal {
  const { host, pageName, sw, experimentsVersion, onLink, onOpenSettings, onClose } = props;
  const self = useComponent().reference;
  const di = useDi(DI_CONTAINER_TOKEN);
  const [keys, setKeys] = useState<readonly string[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(Boolean(experimentsVersion));
  const [keysError, setKeysError] = useState<string | null>(null);
  const [selected, setSelected] = useState(sw.experimentId || NONE_VALUE);
  const [customRef, setCustomRef] = useState(sw.experimentId);
  const [newKey, setNewKey] = useState(() => AbTestingModel.suggestExperimentKey(pageName, sw.label === 'Unlinked A/B' ? 'block' : sw.label));
  const [newStatus, setNewStatus] = useState<'running' | 'draft'>('running');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (!experimentsVersion) return undefined;
    let alive = true;
    setLoadingKeys(true);
    setKeysError(null);
    void AbActionClient.listExperimentKeys(di, experimentsVersion).then((res) => {
      if (!alive) return;
      setLoadingKeys(false);
      if (res.ok) setKeys(res.data);
      else setKeysError(res.message || 'Could not load project experiments.');
    });
    return () => { alive = false; };
  }, [di, experimentsVersion]);

  const handleSelectExisting = (value: string): void => {
    setSelected(value);
    const next = value === NONE_VALUE ? '' : value;
    setCustomRef(next);
    onLink(next);
  };

  const handleCreate = async (): Promise<void> => {
    if (!experimentsVersion || creating) return;
    const trimmed = newKey.trim();
    if (!VALID_EXPERIMENT_KEY.test(trimmed)) {
      setCreateError('Key must start with a lowercase letter and use only a–z, 0–9, _ or -.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    const res = await AbActionClient.createExperiment(di, experimentsVersion, {
      key: trimmed, status: newStatus, weights: { A: 50, B: 50, C: 0 },
    });
    setCreating(false);
    if (!res.ok) {
      setCreateError(res.code === 'FORBIDDEN' ? 'You need permission to manage experiments.' : res.message);
      return;
    }
    onLink(`${EXPERIMENTS_PALETTE}:${res.data.key}`);
    onClose();
  };

  const options = [
    { value: NONE_VALUE, label: 'None (default branch only)' },
    ...keys.map((id) => ({ value: id, label: id.startsWith(`${EXPERIMENTS_PALETTE}:`) ? id.slice(EXPERIMENTS_PALETTE.length + 1) : id })),
    ...(sw.experimentId && !keys.includes(sw.experimentId) ? [{ value: sw.experimentId, label: sw.experimentId }] : []),
  ];

  return createPortal(
    <div className={tileScopeClass(self)}
         style={{ display: 'contents' }}>
      <div className="canvas-ab-modal__overlay"
           data-test-id="ab-link-modal"
           onClick={() => { if (!creating) onClose(); }}
           onKeyDown={(e) => { if (e.key === 'Escape' && !creating) onClose(); }}>
        <div className="canvas-ab-modal"
             role="dialog"
             aria-label="Link A/B experiment"
             aria-busy={creating || undefined}
             data-frozen={creating || undefined}
             onClick={(e) => e.stopPropagation()}>
          <div className="canvas-ab-modal__title">Link A/B experiment</div>
          <p className="canvas-ab-modal__text">
            Connect this VariantSwitch to a live experiment or create a 50/50 split right away.
          </p>
          {experimentsVersion ? (
            <>
              <div className="canvas-ab-modal__field">
                <label className="canvas-ab-modal__label">Existing experiment</label>
                <Select testId="ab-link-existing-select"
                        ariaLabel="Existing experiment"
                        searchable={options.length > 5}
                        disabled={loadingKeys || creating}
                        value={selected}
                        options={options}
                        onChange={handleSelectExisting} />
                {keysError ? <div className="canvas-ab-modal__error" data-test-id="ab-link-keys-error">{keysError}</div> : null}
              </div>
              <div className="canvas-ab-modal__section">
                <div className="canvas-ab-modal__section-head">Create new 50/50 experiment</div>
                <div className="canvas-ab-modal__row">
                  <input className="canvas-ab-modal__input"
                         data-test-id="ab-link-new-key"
                         aria-label="New experiment key"
                         value={newKey}
                         maxLength={64}
                         spellCheck={false}
                         disabled={creating}
                         placeholder="hero_headline_ab"
                         onChange={(e) => setNewKey(e.target.value)}
                         onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleCreate(); }} />
                  <Select className="canvas-ab-modal__status-select"
                          testId="ab-link-new-status"
                          ariaLabel="Initial experiment status"
                          disabled={creating}
                          value={newStatus}
                          options={[
                            { value: 'running', label: 'Running (50/50)' },
                            { value: 'draft', label: 'Draft (50/50)' },
                          ]}
                          onChange={(value) => setNewStatus(value as 'running' | 'draft')} />
                </div>
                {createError ? <div className="canvas-ab-modal__error" data-test-id="ab-link-create-error">{createError}</div> : null}
                <div className="canvas-ab-modal__inline-actions">
                  <button type="button"
                          className="canvas-ab-modal__button canvas-ab-modal__button--primary"
                          data-test-id="ab-link-create-button"
                          disabled={creating || !newKey.trim()}
                          onClick={() => void handleCreate()}>
                    {creating ? 'Creating…' : 'Create & link'}
                  </button>
                  <a className="canvas-ab-modal__link"
                     data-test-id="ab-link-manage-page"
                     href="/workbench/experiments">
                    Open Experiments
                  </a>
                </div>
              </div>
            </>
          ) : (
            <div className="canvas-ab-modal__field">
              <label className="canvas-ab-modal__label"
                     htmlFor="ab-link-custom-ref">Selector reference</label>
              <input id="ab-link-custom-ref"
                     className="canvas-ab-modal__input"
                     data-test-id="ab-link-custom-ref"
                     value={customRef}
                     maxLength={256}
                     spellCheck={false}
                     placeholder="@acme/geo-kit:eu_promo"
                     onChange={(e) => setCustomRef(e.target.value)} />
              <div className="canvas-ab-modal__inline-actions">
                <button type="button"
                        className="canvas-ab-modal__button canvas-ab-modal__button--primary"
                        data-test-id="ab-link-apply-custom"
                        onClick={() => {
                          onLink(customRef);
                          onClose();
                        }}>
                  Apply reference
                </button>
              </div>
            </div>
          )}
          <div className="canvas-ab-modal__buttons">
            <button type="button"
                    className="canvas-ab-modal__button"
                    data-test-id="ab-link-open-settings"
                    disabled={creating}
                    onClick={onOpenSettings}>
              Block settings
            </button>
            <button type="button"
                    className="canvas-ab-modal__button"
                    data-test-id="ab-link-close"
                    disabled={creating}
                    onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>,
    host.body,
  );
}
