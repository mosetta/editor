import { ContentRepository, ManagedContentSnapshot } from '@mosetta/content';
import type { IContentTransport, TContentKind } from '@mosetta/content';
import type { IPageDraftListItem, IPageListEntry } from './contentCommon';

/** Both Workbench and MCP ask for the same host projection. File-backed stores may lack it. */
export async function listWorkbenchEntries(transport: IContentTransport, kind: TContentKind): Promise<IPageListEntry[]> {
  const projection = await transport.read(`_workbench/${kind}.json`) as { pages: IPageListEntry[] } | null;
  if (projection !== null) return projection.pages;
  const snapshot = new ManagedContentSnapshot(transport);
  const content = new ContentRepository(snapshot);
  const [entities, live] = await Promise.all([
    content.list(kind),
    kind === 'pages' ? content.livePatterns().catch(() => new Map<string, string>()) : Promise.resolve(new Map<string, string>()),
  ]);
  return entities
    .map((entity) => ({
      name: entity.name,
      target: snapshot.target(kind, entity.name),
      meta: entity.meta,
      managed: (entity.meta as { managed?: IPageListEntry['managed'] }).managed,
      drafts: entity.drafts.map(({ pattern, ...draft }): IPageDraftListItem => ({ ...draft, pattern: kind === 'pages' ? pattern ?? null : null })),
      livePattern: kind === 'pages' && entity.meta.live != null ? live.get(entity.name) ?? null : null,
    }));
}
