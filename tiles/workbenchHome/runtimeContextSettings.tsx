// Compact expandable panel for project-level and per-handler JS runtime context policies.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import {
  Badge, Button, ErrorNotice, FieldRow, LoadingSkeleton,
  SectionCard, SegmentedControl, Select, StatusPill,
} from '@mosetta/ui';
import '@mosetta/ui/badge.css';
import '@mosetta/ui/button.css';
import '@mosetta/ui/error-notice.css';
import '@mosetta/ui/field-row.css';
import '@mosetta/ui/loading-skeleton.css';
import '@mosetta/ui/section-card.css';
import '@mosetta/ui/select.css';
import '@mosetta/ui/tabs.css';
import {
  PROJECT_KEY, readRuntimeCatalog, readRuntimePolicy, RuntimeContextModel, writeRuntimePolicy,
} from './runtimeContextModel';
import type {
  IRuntimePolicyState, IRuntimeTarget, TContextPolicy, TFailureKind, THandlerPolicy,
} from './runtimeContextModel';
import './runtimeContextSettings.css';

export interface IRuntimeContextSettingsProps { readonly path: string }
interface IFailure { readonly kind: TFailureKind; readonly message: string; readonly traceId?: string }

const isAbort = (err: unknown): boolean => err instanceof Error && err.name === 'AbortError';

/** Compact expandable panel for configuring project and per-handler JS context lifetimes. */
export function RuntimeContextSettings({ path }: IRuntimeContextSettingsProps): ReactElement {
  const panelId = useId();
  const targetId = useId();
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<'load' | 'save' | null>(null);
  const [targets, setTargets] = useState<readonly IRuntimeTarget[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [scopeKey, setScopeKey] = useState(PROJECT_KEY);
  const [state, setState] = useState<IRuntimePolicyState | null>(null);
  const [projectPolicy, setProjectPolicy] = useState<TContextPolicy | null>(null);
  const [loadError, setLoadError] = useState<IFailure | null>(null);
  const [saveError, setSaveError] = useState<IFailure | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const target = useMemo(() => RuntimeContextModel.decodeKey(scopeKey), [scopeKey]);
  const options = useMemo(() => RuntimeContextModel.targetOptions(targets), [targets]);
  const policyItems = useMemo(() => RuntimeContextModel.policyItems(target !== null, busy !== null), [target, busy]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(async (
    mode: 'load' | 'save',
    work: (signal: AbortSignal, isCurrent: () => boolean) => Promise<void>,
    onNetError: () => void,
  ): Promise<void> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;
    const isCurrent = (): boolean => seq === seqRef.current && !controller.signal.aborted;
    setBusy(mode);
    setSaveError(null);
    setSavedNote(null);
    if (mode === 'load') setLoadError(null);
    try { await work(controller.signal, isCurrent); }
    catch (caught: unknown) { if (!isAbort(caught) && isCurrent()) onNetError(); }
    finally { if (seq === seqRef.current) setBusy(null); }
  }, []);

  const loadInitial = useCallback((): void => {
    setCatalogError(null);
    void run('load', async (signal, isCurrent) => {
      const [policyReply, catalogReply] = await Promise.all([readRuntimePolicy(path, null, signal), readRuntimeCatalog(path, signal)]);
      if (!isCurrent()) return;
      if (!policyReply.ok) { setLoadError(policyReply); setState(null); }
      else {
        setState(policyReply.value);
        setProjectPolicy(policyReply.value.contextPolicy);
        if (catalogReply.ok) setTargets(catalogReply.value);
        else { setTargets([]); setCatalogError(catalogReply.message); }
      }
      setLoaded(true);
    }, () => { setLoadError({ kind: 'unavailable', message: 'Could not reach the site host.' }); setLoaded(true); });
  }, [path, run]);

  const loadScope = useCallback((nextKey: string): void => {
    const nextTarget = RuntimeContextModel.decodeKey(nextKey);
    setScopeKey(nextKey);
    void run('load', async (signal, isCurrent) => {
      const reply = await readRuntimePolicy(path, nextTarget, signal);
      if (!isCurrent()) return;
      if (!reply.ok) setLoadError(reply);
      else { setState(reply.value); if (!nextTarget) setProjectPolicy(reply.value.contextPolicy); }
    }, () => setLoadError({ kind: 'unavailable', message: 'Could not reach the site host.' }));
  }, [path, run]);

  const savePolicy = (next: THandlerPolicy): void => {
    if (busy || !state || (!target && next === 'inherit')) return;
    void run('save', async (signal, isCurrent) => {
      const reply = await writeRuntimePolicy(path, target, next, signal);
      if (!isCurrent()) return;
      if (!reply.ok) setSaveError(reply);
      else { setState(reply.value); if (!target) setProjectPolicy(reply.value.contextPolicy); setSavedNote('Saved.'); }
    }, () => setSaveError({ kind: 'unavailable', message: 'Could not reach the site host.' }));
  };

  const retryCatalog = (): void => {
    void run('load', async (signal, isCurrent) => {
      const reply = await readRuntimeCatalog(path, signal);
      if (!isCurrent()) return;
      if (reply.ok) { setTargets(reply.value); setCatalogError(null); } else setCatalogError(reply.message);
    }, () => setCatalogError('Could not reach the site host.'));
  };

  const toggle = (): void => {
    const next = !expanded;
    setExpanded(next);
    if (next && (!loaded || loadError !== null)) loadInitial();
  };

  const selectedPolicy: THandlerPolicy = state ? (target ? (state.handlerPolicy ?? 'inherit') : state.contextPolicy) : (target ? 'inherit' : 'isolated');
  const reusable = state?.contextPolicy === 'reusable';

  return (
    <SectionCard padding="none" testId="runtime-context-settings">
      <button type="button" className="wb-rt-ctx__toggle" aria-expanded={expanded} aria-controls={panelId}
              data-test-id="runtime-context-toggle" onClick={toggle}>
        <span><strong>Runtime context</strong><br /><small>Pages and server actions</small></span>
        <span className="wb-rt-ctx__summary">
          {projectPolicy ? (
            <StatusPill tone={projectPolicy === 'reusable' ? 'warn' : 'ok'} size="sm" testId="runtime-context-summary-pill">
              Default · {RuntimeContextModel.policyLabel(projectPolicy)}
            </StatusPill>
          ) : null}
          <svg className={`wb-rt-ctx__chevron${expanded ? ' wb-rt-ctx__chevron--open' : ''}`} viewBox="0 0 16 16" width={14} height={14} aria-hidden="true">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {expanded ? (
        <div id={panelId} className="wb-rt-ctx__panel" aria-busy={busy !== null || undefined} data-test-id="runtime-context-panel">
          {busy === 'load' && !state ? (
            <LoadingSkeleton variant="line" lines={3} label="Loading runtime context settings" testId="runtime-context-loading" />
          ) : loadError ? (
            loadError.kind === 'unavailable' ? (
              <ErrorNotice message={loadError.message} traceId={loadError.traceId} testId="runtime-context-error"
                           action={<Button variant="outline" size="sm" data-test-id="runtime-context-retry"
                                           onClick={() => (scopeKey === PROJECT_KEY ? loadInitial() : loadScope(scopeKey))}>Retry</Button>} />
            ) : <p role="status" data-test-id="runtime-context-notice" data-failure-kind={loadError.kind}>{loadError.message}</p>
          ) : state ? (
            <>
              <div className="wb-rt-ctx__grid">
                <FieldRow label="Target" htmlFor={targetId}
                          description={target ? 'This choice persists across releases and rollbacks.' : 'Applies to SSR and actions set to Inherit.'}>
                  <Select id={targetId} value={scopeKey} options={options} searchable={targets.length > 6}
                          disabled={busy === 'save'} ariaLabel="Runtime context target" testId="runtime-context-target"
                          onChange={(next) => { if (next !== scopeKey) loadScope(next); }} />
                </FieldRow>
                <FieldRow label="JS context mode"
                          description={target ? 'Inherit follows the project default.' : 'You can override this for each page or action.'}>
                  <SegmentedControl size="sm" value={selectedPolicy} items={policyItems}
                                    ariaLabel="JS context mode" testId="runtime-context-policy" onChange={savePolicy} />
                </FieldRow>
              </div>

              <div className="wb-rt-ctx__row">
                <StatusPill tone={reusable ? 'warn' : 'ok'} size="sm" testId="runtime-context-effective">
                  {target ? (target.kind === 'ssr' ? 'Page' : 'Action') : 'Project'} · {RuntimeContextModel.policyLabel(state.contextPolicy)}
                </StatusPill>
                {target && selectedPolicy === 'inherit' ? <small data-test-id="runtime-context-inherited-note">Inherited from project default</small> : null}
                {(busy || savedNote) ? (
                  <small role="status" data-test-id="runtime-context-status">
                    {busy === 'load' ? 'Loading…' : busy === 'save' ? 'Saving…' : savedNote}
                  </small>
                ) : null}
              </div>

              {saveError ? <ErrorNotice message={saveError.message} traceId={saveError.traceId} testId="runtime-context-save-error" /> : null}
              {catalogError ? (
                <ErrorNotice message={`Handler list unavailable: ${catalogError}`} testId="runtime-context-catalog-error"
                             action={<Button variant="outline" size="sm" data-test-id="runtime-context-catalog-retry" onClick={retryCatalog}>Retry</Button>} />
              ) : null}

              <div className={`wb-rt-ctx__warn${reusable ? ' wb-rt-ctx__warn--active' : ''}`} role="note"
                   data-tone={reusable ? 'warn' : 'ok'} data-test-id="runtime-context-globals-warning">
                <Badge tone={reusable ? 'warn' : 'ok'} size="sm">{reusable ? 'Shared globals' : 'Fresh context'}</Badge>
                <p>
                  {reusable
                    ? 'Requests from different visitors can share globals. Keep private data and tokens out of globalThis. The host can require isolation.'
                    : 'Each request gets a fresh globalThis. Reusable mode can share data across visitors.'}
                </p>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </SectionCard>
  );
}
