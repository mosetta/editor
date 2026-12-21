// Cross-subdomain Workbench & Assistant language preference (Auto / EN / RU),
// modeled after @mosetta/ui PlatformTheme cookie + localStorage sync.
import { useCallback, useEffect, useState } from 'react';
import { PlatformTheme } from '@mosetta/ui';

export type TWorkbenchLanguagePref = 'auto' | 'en' | 'ru';
export type TResolvedLanguage = 'en' | 'ru';

export const WORKBENCH_LANGUAGE_COOKIE = 'mosetta_lang';
export const WORKBENCH_LANGUAGE_STORAGE_KEY = 'mosetta.platform.language';

export interface ILanguageOption {
  readonly value: TWorkbenchLanguagePref;
  readonly shortLabel: string;
  readonly label: string;
}

export const WORKBENCH_LANGUAGE_OPTIONS: readonly ILanguageOption[] = [
  { value: 'auto', shortLabel: 'Auto', label: 'Auto (browser)' },
  { value: 'en', shortLabel: 'EN', label: 'English' },
  { value: 'ru', shortLabel: 'RU', label: 'Русский' },
];

type TLanguageListener = (pref: TWorkbenchLanguagePref) => void;
const LISTENERS_SYMBOL = Symbol.for('mosetta.workbench.languageListeners');

function listeners(): Set<TLanguageListener> {
  const host = globalThis as Record<symbol, Set<TLanguageListener> | undefined>;
  let set = host[LISTENERS_SYMBOL];
  if (!set) {
    set = new Set<TLanguageListener>();
    host[LISTENERS_SYMBOL] = set;
  }
  return set;
}

export class WorkbenchLanguage {
  static parse(raw: unknown): TWorkbenchLanguagePref | null {
    if (typeof raw !== 'string') return null;
    const norm = raw.trim().toLowerCase();
    if (norm === 'auto' || norm === 'en' || norm === 'ru') return norm;
    return null;
  }

  static resolve(pref: TWorkbenchLanguagePref, navigatorLangs?: readonly string[]): TResolvedLanguage {
    if (pref === 'en' || pref === 'ru') return pref;
    const langs = navigatorLangs
      ?? (typeof navigator !== 'undefined'
        ? [...(navigator.languages ?? []), navigator.language].filter((l): l is string => typeof l === 'string' && l.length > 0)
        : []);
    for (const lang of langs) {
      const lowered = lang.trim().toLowerCase();
      if (lowered === 'ru' || lowered.startsWith('ru-')) return 'ru';
      if (lowered === 'en' || lowered.startsWith('en-')) return 'en';
    }
    return 'en';
  }

  static readCookie(cookieHeader?: string): TWorkbenchLanguagePref | null {
    let raw = cookieHeader;
    if (raw === undefined) {
      if (typeof document === 'undefined') return null;
      try {
        raw = document.cookie;
      } catch {
        return null;
      }
    }
    for (const part of (raw ?? '').split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() === WORKBENCH_LANGUAGE_COOKIE) {
        return WorkbenchLanguage.parse(decodeURIComponent(part.slice(eq + 1).trim()));
      }
    }
    return null;
  }

  static readStorage(): TWorkbenchLanguagePref | null {
    if (typeof window === 'undefined') return null;
    try {
      return WorkbenchLanguage.parse(window.localStorage.getItem(WORKBENCH_LANGUAGE_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  static read(): TWorkbenchLanguagePref {
    return WorkbenchLanguage.readCookie() ?? WorkbenchLanguage.readStorage() ?? 'auto';
  }

  static buildCookieString(pref: TWorkbenchLanguagePref, hostname: string, secure: boolean): string {
    const domain = PlatformTheme.cookieDomainFor(hostname);
    const parts = [
      `${WORKBENCH_LANGUAGE_COOKIE}=${encodeURIComponent(pref)}`,
      'Path=/',
      'Max-Age=31536000',
      'SameSite=Lax',
    ];
    if (domain) parts.push(`Domain=${domain}`);
    if (secure) parts.push('Secure');
    return parts.join('; ');
  }

  static write(pref: TWorkbenchLanguagePref): void {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(WORKBENCH_LANGUAGE_STORAGE_KEY, pref);
      } catch {
        // safe: storage may be blocked in private contexts
      }
      if (typeof document !== 'undefined') {
        try {
          document.cookie = WorkbenchLanguage.buildCookieString(
            pref,
            window.location.hostname,
            window.location.protocol === 'https:',
          );
        } catch {
          // safe: sandboxed frames may disallow document.cookie
        }
      }
    }
    for (const listener of listeners()) listener(pref);
  }

  static subscribe(listener: TLanguageListener): () => void {
    const set = listeners();
    set.add(listener);
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== WORKBENCH_LANGUAGE_STORAGE_KEY) return;
      const next = WorkbenchLanguage.parse(event.newValue);
      if (next) listener(next);
    };
    if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
    return () => {
      set.delete(listener);
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    };
  }
}

export function useWorkbenchLanguage(): {
  readonly preference: TWorkbenchLanguagePref;
  readonly resolved: TResolvedLanguage;
  readonly setPreference: (next: TWorkbenchLanguagePref) => void;
} {
  const [preference, setPrefState] = useState<TWorkbenchLanguagePref>(() => (
    typeof window === 'undefined' ? 'auto' : WorkbenchLanguage.read()
  ));

  useEffect(() => {
    setPrefState(WorkbenchLanguage.read());
    return WorkbenchLanguage.subscribe(setPrefState);
  }, []);

  const setPreference = useCallback((next: TWorkbenchLanguagePref): void => {
    setPrefState(next);
    WorkbenchLanguage.write(next);
  }, []);

  return {
    preference,
    resolved: WorkbenchLanguage.resolve(preference),
    setPreference,
  };
}
