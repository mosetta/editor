// Three-tier catalog (`index.json` + `<pkg>@<ver>/manifest.json`) and draft pool loaders for CatalogService.
import type { IModuleDescriptor } from '@mosetta/content';
import { parsePreviewOverride } from '@mosetta/content/preview';
import {
  parseReleaseManifest,
  parseStoreIndex,
  releaseManifestKeyOf,
  STORE_INDEX_KEY,
} from '@mosetta/runtime/catalog';
import type { IStoreIndex } from '@mosetta/runtime/catalog';
import { isValidPackageName, parseBlueprintRef, tileArtifactPath } from '@mosetta/runtime/naming';
import type { ITileHostBase } from '@mosetta/server-action/server';
import { EditorRequestError } from '../../src/errors';
import type { IPaletteDraft, IPaletteDrafts } from './contentCommon';

export type TManifestCache = Map<string, Promise<readonly IModuleDescriptor[] | null>>;

export interface IDraftBlockDescription {
  readonly reference: string;
  readonly schema: unknown | null;
  readonly draft: string;
}

function readCachedManifest(
  url: string,
  fetchImpl: typeof fetch,
  cache: TManifestCache,
): Promise<readonly IModuleDescriptor[] | null> {
  let pending = cache.get(url);
  if (!pending) {
    pending = (async () => {
      const res = await fetchImpl(url);
      if (res.status === 404) {
        await res.body?.cancel();
        return [];
      }
      if (!res.ok) {
        await res.body?.cancel();
        return null;
      }
      return parseReleaseManifest<IModuleDescriptor>(await res.json())?.entities ?? null;
    })().catch(() => null);
    cache.set(url, pending);
    void pending.then((v) => {
      if (v === null) cache.delete(url);
    });
  }
  return pending;
}

function manifestKeysFromIndex(
  storeIndex: IStoreIndex,
  allowed: ReadonlySet<string> | null,
  needed: ReadonlyMap<string, ReadonlySet<string>> | null,
): string[] {
  const keys: string[] = [];
  for (const [pkg, entry] of Object.entries(storeIndex.palettes)) {
    if (allowed && !allowed.has(pkg)) continue;
    const versions = new Set<string>();
    if (entry.latest) versions.add(entry.latest);
    for (const ver of needed?.get(pkg) ?? []) {
      if (entry.versions.includes(ver)) versions.add(ver);
    }
    for (const ver of versions) keys.push(releaseManifestKeyOf(pkg, ver));
  }
  return keys;
}

function mergeManifestLists(
  lists: readonly (readonly IModuleDescriptor[] | null)[],
  storeIndex: IStoreIndex,
  allowed: ReadonlySet<string> | null,
): IModuleDescriptor[] {
  const byId = new Map<string, IModuleDescriptor>();
  for (const entity of lists.flat()) {
    if (entity?.id && !byId.has(entity.id)) byId.set(entity.id, entity);
  }
  for (const prefab of Object.values(storeIndex.prefabs ?? {})) {
    const ns = prefab?.reference?.namespace;
    if (allowed && ns && !allowed.has(ns)) continue;
    if (prefab?.id && !byId.has(prefab.id)) {
      byId.set(prefab.id, { id: prefab.id, reference: prefab.reference, assets: [], dependencies: [] });
    }
  }
  return [...byId.values()];
}

/** Loads a single tile host's `index.json` and matching release manifests. */
export async function loadHostThreeTierCatalog(options: {
  readonly host: ITileHostBase;
  readonly index: number;
  readonly needed: ReadonlyMap<string, ReadonlySet<string>> | null;
  readonly fetchImpl: typeof fetch;
  readonly manifestCache: TManifestCache;
}): Promise<{ readonly key: string; readonly public: IModuleDescriptor[]; readonly private: IModuleDescriptor[] }> {
  const { host, index, needed, fetchImpl, manifestCache } = options;
  const res = await fetchImpl(`${host.publicBase}${STORE_INDEX_KEY}`);
  if (!res.ok) {
    await res.body?.cancel();
    if (index === 0) throw new EditorRequestError(`catalog fetch failed: ${res.status}`, res.status);
    if (res.status !== 404) console.warn(`[mosetta editor] tile host ${host.key} answered ${res.status} — its tiles are not offered`);
    return { key: host.key, public: [], private: [] };
  }
  const storeIndex = parseStoreIndex(await res.json());
  if (!storeIndex) {
    if (index === 0) throw new EditorRequestError('catalog index is malformed', 502);
    return { key: host.key, public: [], private: [] };
  }
  const allowed = host.palettes?.length ? new Set(host.palettes) : null;
  const keys = manifestKeysFromIndex(storeIndex, allowed, needed);
  const lists = await Promise.all(keys.map((k) => readCachedManifest(`${host.publicBase}${k}`, fetchImpl, manifestCache)));
  return { key: host.key, public: mergeManifestLists(lists, storeIndex, allowed), private: [] };
}

function collectDraftsInto(
  pool: { drafts?: unknown },
  host: { readonly key: string; readonly allowed: ReadonlySet<string> },
  byPalette: Map<string, IPaletteDraft[]>,
): void {
  const fallback = host.allowed.size === 1 ? [...host.allowed][0] : host.key;
  const raw = Array.isArray(pool.drafts) ? (pool.drafts as (IPaletteDraft & { pkg?: string })[]) : [];
  for (const item of raw) {
    if (typeof item?.id !== 'string' || !item.id.length || typeof item.version !== 'string' || !Array.isArray(item.blocks)) continue;
    const brand = typeof item.pkg === 'string' && item.pkg ? item.pkg : fallback;
    if (host.allowed.size > 0 && !host.allowed.has(brand)) continue;
    const list = byPalette.get(brand) ?? [];
    list.push(item);
    byPalette.set(brand, list);
  }
}

/** Loads draft pools across deduplicated project stores and groups entries by palette `pkg`. */
export async function loadGroupedDraftPools(
  hosts: readonly ITileHostBase[],
  fetchImpl: typeof fetch,
): Promise<IPaletteDrafts[]> {
  const uniqueHosts = new Map<string, { readonly key: string; readonly publicBase: string; readonly allowed: Set<string> }>();
  for (const host of hosts) {
    const held = uniqueHosts.get(host.publicBase) ?? { key: host.key, publicBase: host.publicBase, allowed: new Set<string>() };
    for (const brand of host.palettes?.length ? host.palettes : [host.key]) held.allowed.add(brand);
    uniqueHosts.set(host.publicBase, held);
  }
  const byPalette = new Map<string, IPaletteDraft[]>();
  await Promise.all([...uniqueHosts.values()].map(async (host) => {
    try {
      const res = await fetchImpl(`${host.publicBase}drafts/pool.json`);
      if (!res.ok) {
        await res.body?.cancel();
        return;
      }
      collectDraftsInto((await res.json()) as { drafts?: unknown }, host, byPalette);
    } catch {
      // fallback: a palette host without a readable draft pool contributes no drafts
    }
  }));
  return [...byPalette.entries()].map(([palette, drafts]) => ({
    palette,
    drafts: drafts.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0)),
  }));
}

function parseAskedBlock(asked: string): { readonly pkg: string; readonly tile: string; readonly version: string | null } | null {
  const bp = parseBlueprintRef(asked);
  if (bp && bp.version !== 'live') return { pkg: bp.pkg, tile: bp.tile, version: bp.version };
  let slash = asked.indexOf('/');
  if (asked.startsWith('@') && slash > 0) slash = asked.indexOf('/', slash + 1);
  if (slash <= 0) return null;
  const pkg = asked.slice(0, slash);
  const tile = asked.slice(slash + 1);
  if (!isValidPackageName(pkg) || !/^[a-zA-Z0-9][A-Za-z0-9_-]*(?:\/[a-zA-Z0-9][A-Za-z0-9_-]*)*$/.test(tile)) return null;
  if (tile.split('/').some((part) => part === '.' || part === '..')) return null;
  return { pkg, tile, version: null };
}

async function candidateDraftIds(
  asked: { readonly pkg: string; readonly tile: string; readonly version: string | null },
  override: string | undefined,
  drafts: () => Promise<IPaletteDrafts[]>,
): Promise<string[]> {
  const seen = new Set<string>();
  const add = (id: string): void => {
    if (id) seen.add(id);
  };
  if (override) {
    const parsed = parsePreviewOverride(override, new Set([asked.pkg]));
    for (const rule of parsed?.rules ?? []) {
      if (rule.namespace === asked.pkg && (rule.tile === null || rule.tile === asked.tile)) add(rule.draft);
    }
  }
  const paletteDrafts = (await drafts()).find((entry) => entry.palette === asked.pkg)?.drafts ?? [];
  const matching = paletteDrafts.filter((item) => item.blocks.includes(asked.tile));
  const exact = asked.version ? matching.filter((item) => item.version === asked.version) : [];
  for (const item of [...exact, ...matching]) add(item.id);
  return [...seen];
}

function hostsOwningPalette(hosts: readonly ITileHostBase[], pkg: string): ITileHostBase[] {
  const ordered = [...hosts.slice(1), ...hosts.slice(0, 1)];
  const matching = ordered.filter((host) => (host.palettes?.length ? host.palettes.includes(pkg) : host.key === pkg));
  return matching.length ? matching : ordered;
}

/** Resolves a block's descriptor and optional settings schema from a palette draft build. */
export async function findDraftBlock(options: {
  readonly asked: string;
  readonly override?: string;
  readonly hosts: readonly ITileHostBase[];
  readonly drafts: () => Promise<IPaletteDrafts[]>;
  readonly fetchImpl: typeof fetch;
  readonly manifestCache: TManifestCache;
  readonly fetchSettings: (url: string) => Promise<unknown>;
}): Promise<IDraftBlockDescription | null> {
  const parsed = parseAskedBlock(options.asked);
  if (!parsed) return null;
  const draftIds = await candidateDraftIds(parsed, options.override, options.drafts);
  if (!draftIds.length) return null;
  const candidateHosts = hostsOwningPalette(options.hosts, parsed.pkg);
  for (const draftId of draftIds) {
    const folder = `drafts/${parsed.pkg}/${draftId}/`;
    for (const host of candidateHosts) {
      const entities = await readCachedManifest(`${host.publicBase}${folder}manifest.json`, options.fetchImpl, options.manifestCache);
      const match = (entities ?? []).find((desc) => desc.reference.type === 'component'
        && desc.reference.namespace === parsed.pkg
        && desc.reference.name === parsed.tile
        && (!parsed.version || desc.reference.version === parsed.version));
      if (!match) continue;
      let schema: unknown = match.settings ?? null;
      if (schema === null && match.hasSettings === true) {
        const jsonKey = tileArtifactPath(match.id, 'json');
        if (jsonKey) schema = (await options.fetchSettings(`${host.publicBase}${folder}${jsonKey}`)) ?? null;
      }
      return { reference: match.id, schema, draft: `${parsed.pkg}:${draftId}` };
    }
  }
  return null;
}
