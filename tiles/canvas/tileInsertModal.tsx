import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement, RefObject } from 'react';
import type { EditingSession, IInsertionPoint } from '@mosetta/content';
import { useComponent, useDi } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { TILES_HOLDER_TOKEN } from '@mosetta/runtime/client';
import { Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { BlockPickerModel } from '../content/blockPickerModel';
import type { IPickItem } from '../content/blockPickerModel';
import { rankFuzzy } from '../content/fuzzySearch';
import { SearchField } from '../content/searchField';
import { useInsertCatalog } from '../content/usePickerCatalog';
import { RecentTiles } from './recentTiles';
import { PaletteCatalog, PaletteHeading, TileInsertGrid } from './tileInsertGrid';
import './tileInsertModal.css';

type TSearchRef = RefObject<HTMLInputElement | null>;

/** The shared dialog portals to body, outside the local theme of an embedded Canvas. */
function usePickerFocus(origin: RefObject<HTMLSpanElement | null>, search: TSearchRef): void {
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

function useInsert(session: EditingSession, point: IInsertionPoint) {
  const holder = useDi(TILES_HOLDER_TOKEN);
  const pending = useRef(false);
  const [failed, setFailed] = useState(false);
  async function pick(item: IPickItem): Promise<void> {
    if (pending.current || session.snapshot().insertionPoint !== point) return;
    pending.current = true;
    setFailed(false);
    try {
      if (await BlockPickerModel.insertItem(holder, session, item)) RecentTiles.note(window, item.key);
      else setFailed(true);
    } catch {
      // fallback: keep the picker open when a tile or its defaults fail to load.
      setFailed(true);
    } finally {
      pending.current = false;
    }
  }
  return { pick, failed };
}

function moveIndex(event: KeyboardEvent<HTMLInputElement>, active: number, grid: HTMLElement | null): number {
  const count = grid?.childElementCount ?? 0;
  if (!grid || !count || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return active;
  const input = event.currentTarget;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  let step = 0;
  if (event.key === 'ArrowDown') step = columns;
  if (event.key === 'ArrowUp') step = -columns;
  if (event.key === 'ArrowRight' && input.selectionStart === input.value.length) step = 1;
  if (event.key === 'ArrowLeft' && (input.selectionEnd === 0 || (active > 0 && input.selectionStart === input.value.length))) step = -1;
  if (!step) return active;
  event.preventDefault();
  const next = active + step;
  if (next >= count) return active === count - 1 ? 0 : count - 1;
  if (next < 0) return active === 0 ? count - 1 : 0;
  return next;
}

export function TileInsertModal({ session, point }: {
  readonly session: EditingSession;
  readonly point: IInsertionPoint;
}): ReactElement {
  const self = useComponent().reference;
  const search = useRef<HTMLInputElement>(null);
  const origin = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  usePickerFocus(origin, search);
  const catalog = useInsertCatalog(session.snapshot().kind === 'prefabs');
  const { pick, failed } = useInsert(session, point);
  const [history] = useState(() => RecentTiles.read(window));
  const [branch, setBranch] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const searching = Boolean(term.trim());
  const palette = catalog.palettes.find((entry) => entry.namespace === branch);
  const home = !searching && !palette;
  const items = useMemo(() => searching
    ? rankFuzzy(catalog.offered, term, (item) => item.text).map(({ item }) => item)
    : palette?.items ?? RecentTiles.available(history, catalog.offered),
  [catalog.offered, history, palette, searching, term]);
  const index = Math.min(active, items.length - 1);
  function show(namespace: string | null, query = ''): void {
    setTerm(query);
    setBranch(namespace);
    setActive(0);
    if (body.current) body.current.scrollTop = 0;
    search.current?.focus({ preventScroll: true });
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>): void {
    if (home || event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && items[index]) {
      event.preventDefault();
      void pick(items[index]);
      return;
    }
    if (!event.key.startsWith('Arrow')) return;
    const grid = body.current?.querySelector<HTMLElement>('[data-test-id="tile-insert-grid"]') ?? null;
    const next = moveIndex(event, index, grid);
    if (next === index) return;
    setActive(next);
    grid?.children[next]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
  const title = point.label?.replace(/^add\b/, 'Add') ?? `Add into ${point.parentId}`;
  const grid = <TileInsertGrid catalog={catalog} items={items} compact={home} active={home ? -1 : index} onPick={pick} />;
  return (
    <>
      <span ref={origin} hidden />
      <Modal open className="tile-insert" scopeClassName={tileScopeClass(self)}
             title={title} testId="canvas-insert-popover" onClose={() => session.setInsertionPoint(null)}>
        <SearchField className="tile-insert__search">
          <input ref={search} type="search" data-test-id="block-picker-search"
                 placeholder="Search tiles and prefabs across all palettes" aria-label="Search tiles and prefabs"
                 value={term} spellCheck={false} autoComplete="off"
                 onChange={(e) => show(null, e.target.value)} onKeyDown={navigate} />
          {term && <button type="button" aria-label="Clear search" data-test-id="tile-insert-clear"
                           onClick={() => show(null)}>×</button>}
        </SearchField>
        {failed && <div role="alert">Could not insert this block. Please try again.</div>}
        <div ref={body} className="tile-insert__body">
          {catalog.loading && <div role="status">Loading tiles…</div>}
          {catalog.failure && <div role="alert">Could not load tiles ({catalog.failure})</div>}
          {home ? (
            <>
              {items.length > 0 && (
                <section data-test-id="tile-insert-recent"><h3>Recently added</h3>{grid}</section>
              )}
              {catalog.palettes.length > 0 && <PaletteCatalog palettes={catalog.palettes} onOpen={show} />}
            </>
          ) : (
            <>
              {palette && <PaletteHeading palette={palette} choose={catalog.choose} onBack={() => show(null)} />}
              {items.length > 0 && grid}
            </>
          )}
          {!catalog.loading && !catalog.failure && !items.length && (!home || !catalog.palettes.length) && (
            <div role="status">{searching ? `Nothing matches “${term.trim()}”` : 'No tiles available here'}</div>
          )}
        </div>
      </Modal>
    </>
  );
}
