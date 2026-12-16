import { useMemo, useState, type ReactElement } from 'react';
import { isOutletReference, unitOf, type ICatalogEntry } from '@mosetta/content';
import { parseBlueprintRef } from '@mosetta/runtime/naming';
import type { ICatalogVersions } from '../content/catalogVersions';
import { canonicalTileRef } from '../content/formRoot';

// Catalog icons are file URLs. Keep even SVG in the browser's image context.
function imageUrl(value: string | undefined): string | undefined {
  if (typeof value !== 'string' || !value || /[<>"'\\\s]/.test(value) || value.startsWith('//')) return undefined;
  const url = URL.parse(value, 'https://editor.invalid/');
  return url && (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
    ? value
    : undefined;
}

/** Shares the existing versioned catalog across tree rows, including expanded prefab parts. */
export class TreeIconResolver {
  private readonly tiles = new Map<string, string>();

  constructor(components: readonly ICatalogEntry[], private readonly versions: ICatalogVersions) {
    for (const component of components) {
      const url = imageUrl(component.iconUrl);
      if (url) this.tiles.set(canonicalTileRef(component.id), url);
    }
  }

  urls(reference: string): string[] {
    const parsed = parseBlueprintRef(reference);
    if (!parsed) return [];
    const tile = this.tiles.get(canonicalTileRef(reference));
    const version = parsed.version === 'live' ? this.versions.latest(parsed.pkg) : parsed.version;
    const palette = version && imageUrl(this.versions.distribution(parsed.pkg, version)?.iconUrl);
    const urls = tile ? [tile] : [];
    if (palette && palette !== tile) urls.push(palette);
    return urls;
  }
}

const GLYPHS = {
  block: 'M3 2.5h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM2 6h12',
  prefab: 'M1.5 5 8 1.5 14.5 5 8 8.5ZM1.5 8 8 11.5 14.5 8M1.5 11 8 14.5 14.5 11',
  slot: 'M2 5v6h12V5M8 1.5v6m-2.5-2.5L8 7.5 10.5 5',
};

function IconImage({ urls, fallback }: {
  readonly urls: readonly string[];
  readonly fallback: keyof typeof GLYPHS;
}): ReactElement {
  const [index, setIndex] = useState(0);
  const url = urls[index];
  return url ? (
    <img key={url}
         className="tree-view__icon"
         data-test-id="tree-icon"
         alt=""
         draggable={false}
         referrerPolicy="no-referrer"
         src={url}
         onError={() => setIndex(index + 1)} />
  ) : (
    <svg className="tree-view__icon"
         data-test-id="tree-icon"
         data-glyph={fallback}
         viewBox="0 0 16 16"
         aria-hidden="true"
         stroke="currentColor"
         strokeWidth="1.35"
         strokeLinecap="round"
         strokeLinejoin="round"
         fill="none">
      <path d={GLYPHS[fallback]} />
    </svg>
  );
}

export function TreeIcon({ icons, reference = '', slot = false }: {
  readonly icons?: TreeIconResolver;
  readonly reference?: string;
  readonly slot?: boolean;
}): ReactElement {
  const urls = useMemo(() => icons?.urls(reference) ?? [], [icons, reference]);
  const fallback = slot || isOutletReference(reference) ? 'slot' : unitOf(reference) ? 'prefab' : 'block';
  return <IconImage key={urls.join(' ')} urls={urls} fallback={fallback} />;
}

// Each visible row paints exactly its ancestors. A folded node or an empty slot adds no guide.
export function TreeGuides({ depth, active }: {
  readonly depth: number;
  readonly active?: boolean;
}): ReactElement | null {
  if (!depth) return null;
  return <span className="tree-view__guides"
               data-test-id="tree-guides"
               data-active={active || undefined}
               aria-hidden="true"
               style={{ width: depth * 14 }} />;
}
