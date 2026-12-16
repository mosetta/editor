import { useEffect, useMemo, useState } from 'react';
import { compareVersions } from '@mosetta/content';
import type { ICatalogEntry, IDistributionEntry, ILibraryPrefabEntry } from '@mosetta/content';
import { DI_CONTAINER_TOKEN } from '@mosetta/di';
import { useDi } from '@mosetta/react';
import { useServerAction } from '@mosetta/react/server-action';
import { BlockPickerModel, PREFABS_BRANCH } from './blockPickerModel';
import type { IPickItem } from './blockPickerModel';
import { latestIn } from './blockVariants';
import { publishVocabulary } from './blockVocabulary';
import { catalogVersions } from './catalogVersions';
import { listComponentsToken } from './contentCommon';
import { useDisabledDistributions } from './disconnected';
import { useProjectPrefabs } from './projectPrefabs';

const EMPTY: readonly IDistributionEntry[] = [];

function usePickerCatalog(): {
  readonly components: readonly ICatalogEntry[];
  readonly distributions: readonly IDistributionEntry[];
  readonly libraryPrefabs: readonly ILibraryPrefabEntry[];
  readonly loading: boolean;
  readonly failure: string | null;
} {
  const catalog = useServerAction({ token: listComponentsToken, input: {} });
  const di = useDi(DI_CONTAINER_TOKEN);
  useEffect(() => {
    if (catalog.isSuccess() && catalog.serverData.ok) publishVocabulary(di, catalog.serverData.components);
  }, [catalog, di]);
  const disabled = useDisabledDistributions();
  const ok = catalog.isSuccess() && catalog.serverData.ok;
  const entries = ok ? catalog.serverData.components : undefined;
  const components = useMemo(() => entries?.filter((c) => !disabled.includes(c.reference.namespace)) ?? [], [entries, disabled]);
  const distributions = ok ? catalog.serverData.distributions ?? EMPTY : EMPTY;
  const prefabs = ok ? catalog.serverData.prefabs : undefined;
  const libraryPrefabs: readonly ILibraryPrefabEntry[] = useMemo(() => {
    const all = prefabs ?? [];
    const internal = new Set(distributions.filter((d) => d.internal).map((d) => d.namespace));
    return all.filter((p) => !disabled.includes(p.namespace) && !internal.has(p.namespace));
  }, [prefabs, disabled, distributions]);
  const loading = catalog.isLoading();
  const failure = catalog.isError() ? catalog.serverError.code
    : catalog.isSuccess() && !catalog.serverData.ok ? catalog.serverData.code : null;
  return { components, distributions, libraryPrefabs, loading, failure };
}

export interface IPickerPalette {
  readonly namespace: string;
  readonly title: string;
  readonly iconUrl?: string;
  readonly description?: string;
  readonly version?: string;
  readonly versions: readonly string[];
  readonly items: readonly IPickItem[];
}

export interface IPickerCatalog {
  readonly loading: boolean;
  readonly failure: string | null;
  readonly latest: ReturnType<typeof latestIn>;
  readonly roots: ReadonlyMap<string, string>;
  readonly palettes: readonly IPickerPalette[];
  readonly offered: readonly IPickItem[];
  readonly choose: (namespace: string, version: string) => void;
}

/** One offer list for the grid, search and history. The canvas only opens for slots with room. */
export function useInsertCatalog(editingPrefab: boolean): IPickerCatalog {
  const { components, distributions, libraryPrefabs, loading, failure } = usePickerCatalog();
  const project = useProjectPrefabs();
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const versions = useMemo(() => catalogVersions(components, distributions), [components, distributions]);
  const latest = useMemo(() => latestIn(components.map((c) => c.id)), [components]);
  const current = useMemo(() => new Map(versions.namespaces().map((ns) => [
    ns, chosen[ns] ?? versions.latest(ns),
  ])), [versions, chosen]);
  const roots = useMemo(() => new Map(components.filter((c) => c.isRoot)
    .map((c) => [c.reference.namespace + '@' + c.reference.version, c.id])), [components]);
  const offered = useMemo(() => {
    const items = BlockPickerModel.buildItems({
      components, libraryPrefabs, projectPrefabs: project.prefabs, projectNamespace: project.namespace,
      specimen: false, editingPrefab,
    });
    const unique = new Map<string, IPickItem>();
    for (const item of items) {
      const version = current.get(item.branch);
      if (item.component && version && compareVersions(item.component.reference.version, version) !== 0) continue;
      if (version && versions.distribution(item.branch, version)?.internal) continue;
      if (!unique.has(item.key)) unique.set(item.key, item);
    }
    return [...unique.values()];
  }, [components, libraryPrefabs, project, editingPrefab, current, versions]);
  const palettes = useMemo(() => {
    const groups = BlockPickerModel.buildGroups(offered, offered, []);
    return [...groups].map(([namespace, items]): IPickerPalette => {
      if (namespace === PREFABS_BRANCH) {
        return { namespace, items, versions: [], title: 'Prefabs', description: 'Reusable blocks published in this project.' };
      }
      const version = current.get(namespace);
      const entry = version ? versions.distribution(namespace, version) : undefined;
      return {
        namespace, items, version, versions: versions.versions(namespace),
        title: entry?.title || namespace, iconUrl: entry?.iconUrl, description: entry?.description,
      };
    });
  }, [offered, versions, current]);
  function choose(namespace: string, version: string): void {
    setChosen({ ...chosen, [namespace]: version });
  }
  return { loading, failure, latest, palettes, roots, offered, choose };
}
