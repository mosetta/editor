import { useState } from 'react';
import type { ReactElement } from 'react';
import { defineComponentSide, useAddToHead, useIsPreviewMode, useSettings, useStyler } from '@mosetta/react';
import { PlatformTheme, ThemeToggle, usePlatformTheme } from '@mosetta/ui';
import '@mosetta/ui/base.css';
import '@mosetta/ui/platform-theme.css';
import './editorShowcase.styles.css';

export interface IEditorShowcaseSettings {
  readonly cabinetOrigin?: string;
  readonly docsOrigin?: string;
  readonly projectOrigin?: string;
}

const DEFAULT_SETTINGS: Required<IEditorShowcaseSettings> = {
  cabinetOrigin: 'https://platform.mosetta.link',
  docsOrigin: 'https://docs.mosetta.dev',
  projectOrigin: 'https://editor.mosetta.link',
};

const HIGHLIGHTS = [
  {
    title: 'Visual Canvas & Inspector',
    body: 'Compose pages from typed tile palettes with instant viewport presets, drag-and-drop structure tree, and schema-checked block settings.',
  },
  {
    title: 'Isolated Drafts & Revisions',
    body: 'Every change lands in a private draft first. Preview safely across desktop and mobile before publishing an immutable live revision.',
  },
  {
    title: 'Palettes, Roles & Consent',
    body: 'Connect external tile catalogs by deep-link, review SHA-256 integrity, grant server capabilities explicitly, and manage project roles.',
  },
  {
    title: 'Open /workbench/* Extension Slots',
    body: 'Core Workbench routes stay protected while any connected palette can offer its own /workbench/<slug> control pages with owner approval.',
  },
] as const;

type TViewportPreset = 'desktop' | 'tablet' | 'mobile';

function installHrefOf(cabinetOrigin: string, projectOrigin: string): string {
  const from = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)
    ? window.location.origin
    : projectOrigin;
  const base = cabinetOrigin.replace(/\/+$/, '');
  return `${base}/install?${new URLSearchParams({ from, palette: '@mosetta/editor' }).toString()}`;
}

function EditorCanvasPreview(): ReactElement {
  const [viewport, setViewport] = useState<TViewportPreset>('desktop');
  const [heading, setHeading] = useState('Compose live sites with typed tiles');
  const [summary, setSummary] = useState('Draft changes stay isolated until you publish an immutable revision.');

  return (
    <section className="edsc-studio"
             aria-label="Interactive Workbench preview"
             data-test-id="editor-showcase-preview">
      <div className="edsc-studio__bar">
        <span className="edsc-canvas__badge">@mosetta/editor · Live draft preview</span>
        <div className="edsc-studio__tabs"
             role="group"
             aria-label="Viewport preset">
          {(['desktop', 'tablet', 'mobile'] as const).map((preset) => (
            <button key={preset}
                    type="button"
                    className={`edsc-tab${viewport === preset ? ' edsc-tab--active' : ''}`}
                    data-test-id={`editor-showcase-viewport-${preset}`}
                    onClick={() => setViewport(preset)}>
              {preset === 'desktop' ? '1440 Desktop' : preset === 'tablet' ? '768 Tablet' : '390 Mobile'}
            </button>
          ))}
        </div>
      </div>
      <div className="edsc-studio__grid">
        <div className={`edsc-canvas edsc-canvas--${viewport}`}
             data-viewport={viewport}>
          <span className="edsc-canvas__badge">page:/home · draft #12 · {viewport}</span>
          <h2 className="edsc-canvas__heading"
              data-test-id="editor-showcase-canvas-heading">{heading}</h2>
          <p className="edsc-canvas__copy">{summary}</p>
        </div>
        <div className="edsc-inspector">
          <strong className="edsc-card__title">Block inspector</strong>
          <label className="edsc-field">
            <span>Heading</span>
            <input className="edsc-input"
                   data-test-id="editor-showcase-heading-input"
                   value={heading}
                   onChange={(event) => setHeading(event.target.value)} />
          </label>
          <label className="edsc-field">
            <span>Description</span>
            <input className="edsc-input"
                   value={summary}
                   onChange={(event) => setSummary(event.target.value)} />
          </label>
        </div>
      </div>
    </section>
  );
}

export default defineComponentSide<IEditorShowcaseSettings>({
  private: true,
  Component() {
    const styler = useStyler();
    const settings = useSettings<IEditorShowcaseSettings>();
    const addToHead = useAddToHead();
    const isPreview = useIsPreviewMode();
    const { theme, toggleTheme } = usePlatformTheme({
      defaultTheme: 'dark',
      scope: 'site',
      storageKey: 'mosetta.site.editor.theme',
      isolated: isPreview || undefined,
    });

    if (!isPreview) {
      addToHead('nc-theme-boot', 'script', {}, PlatformTheme.bootstrapScript({
        defaultTheme: 'dark',
        scope: 'site',
        storageKey: 'mosetta.site.editor.theme',
      }));
    }

    const cabinetOrigin = settings.cabinetOrigin || DEFAULT_SETTINGS.cabinetOrigin;
    const docsOrigin = settings.docsOrigin || DEFAULT_SETTINGS.docsOrigin;
    const projectOrigin = settings.projectOrigin || DEFAULT_SETTINGS.projectOrigin;
    const installHref = installHrefOf(cabinetOrigin, projectOrigin);

    return (
      <div {...styler.part('root')}
           className="dui-root edsc-page"
           data-theme={theme}
           data-test-id="editor-showcase">
        <header className="edsc-topbar">
          <div className="edsc-topbar__inner">
            <a className="edsc-brand"
               href="#top">
              <span className="edsc-brand__mark"
                    aria-hidden="true">M</span>
              <span>Mosetta Editor</span>
              <span className="edsc-brand__tag">@mosetta/editor</span>
            </a>
            <nav className="edsc-nav"
                 aria-label="Editor showcase navigation">
              <a className="edsc-nav__link"
                 href={cabinetOrigin}
                 rel="noreferrer">Cabinet</a>
              <a className="edsc-nav__link"
                 href={docsOrigin}
                 rel="noreferrer">Docs</a>
              <ThemeToggle theme={theme}
                           onToggle={toggleTheme}
                           testId="editor-showcase-theme-toggle" />
            </nav>
          </div>
        </header>

        <main id="top"
              className="edsc-main">
          <section className="edsc-hero">
            <span className="edsc-eyebrow">Official Mosetta Palette · Visual Workbench</span>
            <h1 className="edsc-title">The visual Workbench for every Mosetta site.</h1>
            <p className="edsc-lead">
              Edit pages, reusable prefabs, palettes, domains, roles, and project memory directly inside your site
              with isolated draft previews and explicit release consent.
            </p>
            <div className="edsc-actions">
              <a className="edsc-btn edsc-btn--primary"
                 data-test-id="palette-showcase-install"
                 href={installHref}>Connect to my site</a>
              <a className="edsc-btn edsc-btn--ghost"
                 href={docsOrigin}
                 rel="noreferrer">Read documentation</a>
            </div>
            <ul className="edsc-pills"
                aria-label="Included Workbench routes">
              <li className="edsc-pill">/workbench/pages</li>
              <li className="edsc-pill">/workbench/prefabs</li>
              <li className="edsc-pill">/workbench/palettes</li>
              <li className="edsc-pill">/workbench/domains</li>
              <li className="edsc-pill">/workbench/roles</li>
            </ul>
          </section>

          <EditorCanvasPreview />

          <section className="edsc-grid"
                   aria-label="Key capabilities">
            {HIGHLIGHTS.map((item) => (
              <article key={item.title}
                       className="edsc-card">
                <h2 className="edsc-card__title">{item.title}</h2>
                <p className="edsc-card__body">{item.body}</p>
              </article>
            ))}
          </section>

          <footer className="edsc-footer">
            <span>@mosetta/editor · Published from its own independent project catalog</span>
            <a className="edsc-nav__link"
               href={installHref}>Connect via Install Deep-link</a>
          </footer>
        </main>
      </div>
    );
  },
  defaultSettings() {
    return DEFAULT_SETTINGS;
  },
});
