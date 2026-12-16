import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

type TSearchRef = RefObject<HTMLInputElement | null>;

/** The shared dialog portals to body, outside the local theme of an embedded Canvas. */
export function usePickerFocus(origin: RefObject<HTMLElement | null>, search: TSearchRef): void {
  useLayoutEffect(() => {
    const input = search.current;
    const dialog = input?.closest<HTMLElement>('[role="dialog"]');
    if (!input || !dialog) return undefined;
    const theme = origin.current?.closest<HTMLElement>('[data-theme]');
    const backdrop = dialog.parentElement;
    function syncTheme(): void {
      if (backdrop) backdrop.dataset.theme = theme?.dataset.theme ?? 'dark';
    }
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    if (theme) observer.observe(theme, { attributes: true, attributeFilter: ['data-theme'] });
    const trigger = document.activeElement;
    input.focus({ preventScroll: true });
    function containFocus(event: globalThis.KeyboardEvent): void {
      if (!dialog || event.key !== 'Tab' || document.querySelector('[data-select-menu]')) return;
      const stops = dialog.querySelectorAll<HTMLElement>(':is(button:enabled, input:enabled, [tabindex="0"]):not([inert] *)');
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (document.activeElement !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
    dialog.addEventListener('keydown', containFocus);
    return () => {
      observer.disconnect();
      dialog.removeEventListener('keydown', containFocus);
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, [origin, search]);
}
