/** @ui-case workbench.distributions.native-managed-content — Review offered managed pages and prefabs of a palette already in the project catalog */
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { CONTENT_COMMAND_PATH } from '@mosetta/content';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useComponent, useDi } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { SERVER_DATA_MANAGER } from '@mosetta/server-action/client';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { ProjectInfoStore } from '../workbench/projectInfo';
import { paletteRequest } from './paletteConsentClient';
import type { IPaletteReleaseOffers } from './paletteConsentClient';
import { choosePaletteContent, PaletteContentChoices, paletteContentChoiceOf } from './paletteContentChoices';
import type { IChosenPaletteContent } from './paletteContentChoices';

interface INativeOfferReply {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
  readonly pages?: IPaletteReleaseOffers['pages'] | null;
  readonly serverAllowed?: boolean;
}

interface INativeContentSelection {
  readonly version: string;
  readonly palette: string;
}

function nativeContentProblem(reply: INativeOfferReply): string {
  if (reply.code === 'FORBIDDEN') return 'You need publish access to add pages and prefabs to this project.';
  if (reply.code === 'CONFLICT' || reply.code === 'ALREADY_EXISTS') return 'The release or a selected item changed. Review the current offers and try again.';
  return reply.message ?? 'The platform could not complete this request.';
}

function useNativePaletteContent(selection: INativeContentSelection) {
  const di = useDi(DI_CONTAINER_TOKEN);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<INativeOfferReply | null>(null);
  const [choices, setChoices] = useState<IChosenPaletteContent[]>([]);
  const [error, setError] = useState<string | null>(null);

  const { palette, version } = selection;
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void paletteRequest<INativeOfferReply>(CONTENT_COMMAND_PATH, 'POST', {
      body: { action: 'managedReleaseOffer', input: { palette, version } },
      signal: controller.signal,
    }).then((reply) => {
      if (controller.signal.aborted) return;
      if (!reply.ok) {
        if (![403, 404, 501].includes(reply.status)) setError(reply.message);
        return;
      }
      if (!reply.value.ok) {
        if (!['NOT_FOUND', 'FORBIDDEN'].includes(reply.value.code ?? '')) setError(nativeContentProblem(reply.value));
        return;
      }
      setLoaded(reply.value);
    });
    return () => controller.abort();
  }, [palette, version, revision]);

  const review = (): void => {
    if (busy || !loaded) return;
    setOpen(true);
    setError(null);
    setChoices(choosePaletteContent(loaded.pages?.entries ?? [], true, loaded.serverAllowed));
  };

  const refresh = (): void => {
    setOpen(false);
    setLoaded(null);
    setError(null);
    setRevision((n) => n + 1);
  };

  const install = async (): Promise<void> => {
    const selected = paletteContentChoiceOf(choices);
    if (busy || !selected?.length || !loaded?.pages) return;
    setBusy(true);
    setError(null);
    const reply = await paletteRequest<INativeOfferReply>(CONTENT_COMMAND_PATH, 'POST', { body: {
      action: 'managedReleaseInstall',
      input: { ...selection, pages: { digest: loaded.pages.digest, entries: selected } },
    } });
    setBusy(false);
    if (!reply.ok || !reply.value.ok) {
      setError(reply.ok ? nativeContentProblem(reply.value) : reply.message);
      return;
    }
    if (di.hasByToken(SERVER_DATA_MANAGER)) di.getByToken(SERVER_DATA_MANAGER).invalidate(['pages']);
    if (selected.some((entry) => entry.kind === 'pages')) ProjectInfoStore.pagesChanged();
    refresh();
  };

  return { open, busy, loaded, error, choices, setChoices, review, install, refresh, close: () => error ? refresh() : setOpen(false) };
}

export function NativePaletteContent({ palette, version }: INativeContentSelection): ReactElement | null {
  const self = useComponent().reference;
  const model = useNativePaletteContent({ palette, version });
  const { open, busy, loaded, error, choices } = model;
  if (!loaded?.pages?.entries.length) {
    return error ? (
      <div className="wb-actions">
        <span className="wb-problem" role="alert">{error}</span>
        <button type="button" className="wb-button" onClick={model.refresh}>Retry</button>
      </div>
    ) : null;
  }
  const selected = paletteContentChoiceOf(choices);
  return (
    <section className="wb-panel distributions__pages">
      <h3 className="wb-panel__title">Pages &amp; Prefabs</h3>
      <button type="button"
              className="wb-button"
              data-test-id="native-palette-content-review"
              disabled={busy}
              onClick={model.review}>Review pages and prefabs</button>
      <Modal open={open}
             scopeClassName={tileScopeClass(self)}
             title="Managed pages and prefabs"
             description={`${palette}@${version}`}
             testId="native-palette-content-modal"
             closeDisabled={busy}
             onClose={model.close}
             footer={(
               <>
                 <button type="button"
                         className="nc-dialog__btn"
                         disabled={busy}
                         onClick={model.close}>Close</button>
                 <button type="button"
                         className="nc-dialog__btn nc-dialog__btn--primary"
                         data-test-id="native-palette-content-install"
                         disabled={busy || !selected?.length}
                         onClick={() => void model.install()}>{busy ? 'Working…' : 'Add selected items'}</button>
               </>
             )}>
        {error ? <p className="nc-dialog__error"
                    role="alert">{error}</p> : null}
        <PaletteContentChoices choices={choices}
                               busy={busy}
                               publish
                               server={loaded.serverAllowed === true}
                               onChange={(i, patch) => model.setChoices((items) => items.map((item, index) => index === i ? { ...item, ...patch } : item))} />
      </Modal>
    </section>
  );
}
