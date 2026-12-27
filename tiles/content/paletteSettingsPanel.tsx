import { useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { HelpPoint } from './helpPoint';
import { paletteRequest } from './paletteConsentClient';
import type { TPaletteReply } from './paletteConsentClient';

export function usePaletteSettings<T>(path: string | null) {
  const [loaded, setLoaded] = useState<TPaletteReply<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    setLoaded(null);
    void paletteRequest<T>(path, 'GET', { signal: controller.signal }).then((reply) => {
      if (!controller.signal.aborted) setLoaded(reply);
    });
    return () => controller.abort();
  }, [path, attempt]);
  return { loaded, retry: () => setAttempt((count) => count + 1) };
}

export function PaletteSettingsPanel({ topic, title, busy, tabular, children }: {
  readonly topic: 'extensions' | 'capabilities';
  readonly title?: string;
  readonly busy?: boolean;
  readonly tabular?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  const extensions = topic === 'extensions';
  const heading = title ?? (extensions ? 'Extensions' : 'Server capabilities');
  return (
    <section className={tabular ? 'palette-tab-section' : 'wb-panel palette-consent'}
             data-test-id={extensions ? 'palette-extension-settings' : 'palette-capability-settings'}
             aria-busy={busy || undefined}
             data-frozen={busy || undefined}>
      <div className="wb-heading-row palette-tab-section__head">
        <h3 className="wb-panel__title">{heading}</h3>
        {extensions ? <HelpPoint topic="extensions" /> : <HelpPoint topic="capabilities" />}
      </div>
      {children}
    </section>
  );
}

// An inaccessible policy is different from a release that requests no permissions.
export function PaletteSettingsStatus({ path, loaded, retry }: {
  readonly path: string | null;
  readonly loaded: TPaletteReply<unknown> | null;
  readonly retry: () => void;
}): ReactElement {
  if (!path || (loaded && !loaded.ok && [404, 501].includes(loaded.status))) {
    return <p className="wb-panel__lead">These settings are unavailable on this site.</p>;
  }
  if (!loaded || loaded.ok) return <p className="wb-panel__lead" role="status">Reading settings…</p>;
  return (
    <>
      <p className="wb-problem" role="alert">{loaded.message}</p>
      <div className="wb-actions">
        <button type="button" className="wb-button" onClick={retry}>Retry</button>
      </div>
    </>
  );
}
