// Pure URL collection and environment probes for the Workbench background asset prefetcher.
import type { ICatalogEntry, IDistributionEntry } from '@mosetta/content';
import { compareVersions } from '@mosetta/content';
import { depCdnPath, formatTileId, parseBlueprintRef, tileArtifactPath } from '@mosetta/runtime/naming';

const SLOW_NETWORK_TYPES = new Set(['slow-2g', '2g']);

/** Safe fallback delay when `requestIdleCallback` is unavailable. */
export const IDLE_FALLBACK_MS = 1500;
const IDLE_TIMEOUT_MS = 2500;

export interface IPrefetchAsset {
  readonly url: string;
  readonly kind: 'script' | 'style';
  readonly cors?: boolean;
}

export interface IPrefetchCatalogEntry extends ICatalogEntry {
  readonly integrity?: string;
  readonly editorIntegrity?: string;
  readonly editorAssets?: readonly string[];
  readonly editorDependencies?: readonly string[];
}

interface INetworkInformationLike {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

function versionTokenOf(integrity: string | undefined): string | null {
  if (typeof integrity !== 'string' || !integrity) return null;
  const digest = integrity.replace(/^sha\d+-/, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return digest ? digest.slice(0, 16) : null;
}

function versionedUrl(url: string, integrity: string | undefined): string {
  const token = versionTokenOf(integrity);
  if (!token) return url;
  return `${url}${url.includes('?') ? '&' : '?'}v=${token}`;
}

function withSlash(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

function assetUrlFor(base: string, id: string, file: string, integrity: string | undefined): string | null {
  const parsed = parseBlueprintRef(id);
  if (!parsed) return null;
  const dir = parsed.facet === 'distribution' ? `${parsed.pkg}@${parsed.version}` : `${parsed.pkg}@${parsed.version}/${parsed.tile}`;
  try {
    return versionedUrl(new URL(`${dir}/${file}`, base).href, integrity);
  } catch {
    // safe: malformed base URL cannot be prefetched
    return null;
  }
}

function resolveUrl(base: string, rel: string | null, integrity?: string): string | null {
  if (!rel) return null;
  try {
    const href = new URL(rel, base).href;
    return integrity ? versionedUrl(href, integrity) : href;
  } catch {
    // safe: malformed base URL cannot be prefetched
    return null;
  }
}

/** Reads the host distributive base URL stamped into `#pageContent` (or document URL fallback). */
export function primaryHostBaseOf(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): string | null {
  if (!doc) return null;
  const el = doc.getElementById('pageContent');
  if (!el?.textContent) return null;
  try {
    const tree = JSON.parse(el.textContent) as { hostBase?: unknown };
    const raw = typeof tree.hostBase === 'string' && tree.hostBase ? tree.hostBase : '.';
    const baseHref = doc.defaultView?.location?.href ?? doc.baseURI;
    return withSlash(new URL(raw, baseHref).href);
  } catch {
    // safe: missing or unparseable page envelope disables prefetch URL derivation
    return null;
  }
}

/** Detects `navigator.connection?.saveData` or ultra-slow cellular networks where background prefetch must stop. */
export function isDataSaverEnabled(nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  const conn = (nav as (Navigator & { readonly connection?: INetworkInformationLike }) | undefined)?.connection;
  if (!conn) return false;
  if (conn.saveData === true) return true;
  return typeof conn.effectiveType === 'string' && SLOW_NETWORK_TYPES.has(conn.effectiveType);
}

/** True once the browser document has completed initial load (or outside a DOM environment). */
export function isDocumentLoaded(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  if (!doc) return true;
  return doc.readyState === 'complete';
}

/** Runs `onReady` once `document.readyState === 'complete'` or the window `load` event fires. */
export function waitForWindowLoad(
  onReady: () => void,
  win: Window | undefined = typeof window === 'undefined' ? undefined : window,
): () => void {
  if (!win || isDocumentLoaded(win.document)) {
    onReady();
    return () => undefined;
  }
  const onLoad = (): void => {
    win.removeEventListener('load', onLoad);
    onReady();
  };
  win.addEventListener('load', onLoad, { once: true });
  return () => win.removeEventListener('load', onLoad);
}

/** Schedules work in a browser idle slice via `requestIdleCallback`, falling back to `setTimeout(..., 1500)`. */
export function schedulePoliteIdle(
  cb: () => void,
  win: Window | undefined = typeof window === 'undefined' ? undefined : window,
): () => void {
  if (win && typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(() => cb(), { timeout: IDLE_TIMEOUT_MS });
    return () => win.cancelIdleCallback?.(id);
  }
  const timer = setTimeout(cb, IDLE_FALLBACK_MS);
  return () => clearTimeout(timer);
}

/** Defers work until after the next browser paint frame so primary tab render is never delayed. */
export function scheduleAfterPaint(
  cb: () => void,
  win: Window | undefined = typeof window === 'undefined' ? undefined : window,
): () => void {
  if (win && typeof win.requestAnimationFrame === 'function') {
    const id = win.requestAnimationFrame(() => cb());
    return () => win.cancelAnimationFrame?.(id);
  }
  const timer = setTimeout(cb, 0);
  return () => clearTimeout(timer);
}

/** Collects URLs already present in `<script>`, `<link>`, or browser resource timing to avoid duplicate requests. */
export function loadedBrowserUrls(win: Window | undefined = typeof window === 'undefined' ? undefined : window): ReadonlySet<string> {
  const loaded = new Set<string>();
  if (!win) return loaded;
  for (const script of win.document.querySelectorAll<HTMLScriptElement>('script[src]')) {
    if (script.src) loaded.add(script.src);
  }
  for (const link of win.document.querySelectorAll<HTMLLinkElement>('link[href]')) {
    if (link.href) loaded.add(link.href);
  }
  const entries = win.performance?.getEntriesByType?.('resource');
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      if (typeof entry.name === 'string' && entry.name) loaded.add(entry.name);
    }
  }
  return loaded;
}

function addEntryAssets(
  entry: IPrefetchCatalogEntry,
  primaryBase: string,
  seen: Set<string>,
  out: IPrefetchAsset[],
): void {
  const base = withSlash(entry.base ?? primaryBase);
  const push = (url: string | null, kind: 'script' | 'style', cors = false): void => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ url, kind, cors });
  };

  for (const dep of entry.dependencies ?? []) {
    if (dep.endsWith('.css')) push(resolveUrl(base, depCdnPath(dep)), 'style', false);
  }
  for (const asset of entry.assets ?? []) {
    if (asset.endsWith('.css')) push(assetUrlFor(base, entry.id, asset, entry.integrity), 'style', false);
  }
  push(resolveUrl(base, tileArtifactPath(entry.id), entry.integrity), 'script', Boolean(entry.integrity));

  if (!entry.hasEditor) return;
  const parsed = parseBlueprintRef(entry.id);
  if (!parsed) return;
  const editorId = formatTileId({ ...parsed, facet: 'editor' });
  for (const dep of entry.editorDependencies ?? []) {
    if (dep.endsWith('.css')) push(resolveUrl(base, depCdnPath(dep)), 'style', false);
  }
  for (const asset of entry.editorAssets ?? []) {
    if (asset.endsWith('.css')) push(assetUrlFor(base, editorId, asset, entry.editorIntegrity), 'style', false);
  }
  push(resolveUrl(base, tileArtifactPath(editorId), entry.editorIntegrity), 'script', Boolean(entry.editorIntegrity));
}

/**
 * Derives the deduplicated list of JS/CSS static assets strictly for connected, non-internal
 * palettes of the current project (latest deployed version of each connected palette).
 */
export function collectConnectedPaletteAssets(options: {
  readonly components: readonly IPrefetchCatalogEntry[];
  readonly distributions: readonly IDistributionEntry[];
  readonly disabledDistributions: readonly string[];
  readonly primaryBase: string;
}): IPrefetchAsset[] {
  const { components, distributions, disabledDistributions, primaryBase } = options;
  const disabled = new Set(disabledDistributions);
  const latestByPalette = new Map<string, string>();
  for (const dist of distributions) {
    if (dist.internal || disabled.has(dist.namespace)) continue;
    const prev = latestByPalette.get(dist.namespace);
    if (!prev || compareVersions(dist.version, prev) > 0) latestByPalette.set(dist.namespace, dist.version);
  }
  if (latestByPalette.size === 0) return [];

  const connected = components
    .filter((entry) => {
      if (entry.internal) return false;
      const version = latestByPalette.get(entry.reference.namespace);
      return version !== undefined && compareVersions(entry.reference.version, version) === 0;
    })
    .sort((a, b) => Number(Boolean(b.isRoot)) - Number(Boolean(a.isRoot))
      || a.reference.namespace.localeCompare(b.reference.namespace)
      || a.reference.name.localeCompare(b.reference.name));

  const seen = new Set<string>();
  const assets: IPrefetchAsset[] = [];
  for (const entry of connected) addEntryAssets(entry, primaryBase, seen, assets);
  return assets;
}
