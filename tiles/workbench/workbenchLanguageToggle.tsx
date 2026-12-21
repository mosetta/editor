// Compact language selector (Auto / EN / RU) rendered next to ThemeToggle and in StudioNav.
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import {
  useWorkbenchLanguage,
  WORKBENCH_LANGUAGE_OPTIONS,
} from './workbenchLanguage';
import type { TWorkbenchLanguagePref } from './workbenchLanguage';

const GlobeIcon = (
  <svg viewBox="0 0 16 16"
       width={15}
       height={15}
       aria-hidden="true">
    <circle cx="8"
            cy="8"
            r="6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35" />
    <path d="M2.4 8h11.2M8 2c1.6 1.7 2.4 3.7 2.4 6S9.6 12.3 8 14C6.4 12.3 5.6 10.3 5.6 8S6.4 3.7 8 2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round" />
  </svg>
);

export function WorkbenchLanguageToggle({ placement = 'up', testId = 'workbench-language-toggle' }: {
  readonly placement?: 'up' | 'down';
  readonly testId?: string;
}): ReactElement {
  const { preference, resolved, setPreference } = useWorkbenchLanguage();
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOutside = (event: PointerEvent): void => {
      const menu = menuRef.current;
      if (menu?.open && !event.composedPath().includes(menu)) menu.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  const current = WORKBENCH_LANGUAGE_OPTIONS.find((opt) => opt.value === preference) ?? WORKBENCH_LANGUAGE_OPTIONS[0];
  const select = (next: TWorkbenchLanguagePref): void => {
    setPreference(next);
    if (menuRef.current) menuRef.current.open = false;
  };

  return (
    <details className={`workbench__lang workbench__lang--${placement}`}
             ref={menuRef}
             data-language-pref={preference}
             data-language-resolved={resolved}
             onBlur={(event) => {
               if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
             }}
             onKeyDown={(event) => {
               if (event.key !== 'Escape' || !event.currentTarget.open) return;
               event.stopPropagation();
               event.currentTarget.open = false;
               event.currentTarget.querySelector('summary')?.focus();
             }}>
      <summary className="workbench__lang-trigger"
               data-test-id={testId}
               aria-label={`Language: ${current.label}`}
               data-tooltip={`Assistant language: ${current.label}`}>
        {GlobeIcon}
        <span className="workbench__lang-code">{current.shortLabel}</span>
      </summary>
      <div className="workbench__lang-panel"
           role="menu"
           aria-label="Assistant language">
        {WORKBENCH_LANGUAGE_OPTIONS.map((opt) => (
          <button key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={preference === opt.value}
                  data-test-id={`workbench-language-option-${opt.value}`}
                  className={`workbench__lang-option${preference === opt.value ? ' workbench__lang-option--active' : ''}`}
                  onClick={() => select(opt.value)}>
            <span>{opt.label}</span>
            {preference === opt.value ? <span className="workbench__lang-check"
                                              aria-hidden="true">✓</span> : null}
          </button>
        ))}
      </div>
    </details>
  );
}
