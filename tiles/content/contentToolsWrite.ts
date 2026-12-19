// Draft mutation MCP tools: create, edit, save, publish, and discard page or prefab drafts.
import {
  CONTENT_MUTATIONS_TOKEN,
  CONTENT_TRANSPORT_TOKEN,
  ContentError,
  ContentRepository,
  TContentSchemas,
  isEndpointDoc,
  ManagedContentSnapshot,
  mutationValue,
} from '@mosetta/content';
import type { IContentMutationPort, IContentMutationTarget, IContentTransport } from '@mosetta/content';
import { PageEditEngine, PageEditError } from '@mosetta/content/pageEdits';
import { parsePreviewOverride, previewOverrideKey } from '@mosetta/content/preview';
import { parseBlueprintRef } from '@mosetta/runtime/naming';
import { DiInject, DiServerAction, ICreateSchema } from '@mosetta/server-action/server';
import type { ZodType } from 'zod';
import {
  CATALOG_TOKEN,
  CatalogService,
  ContentMutationAction,
  editedFormOf,
  endpointIssues,
  mutationTargetSchema,
  pageReferences,
  referenceIssues,
  storedFormOf,
} from './contentBase';
import { ContentToolsSupport, TKindArg, TToolArgs } from './contentToolsSupport';

type TCreateDraftArgs = { target: IContentMutationTarget; name: string; fromRev?: number } & TKindArg;
type TEditArgs = { target: IContentMutationTarget; name: string; draftId: string; seq: number; ops: TToolArgs[]; previewOverride?: string | null } & TKindArg;
type TPublishArgs = { target: IContentMutationTarget; name: string; draftId: string; title?: string } & TKindArg;
type TDiscardArgs = { target: IContentMutationTarget; name: string; draftId: string } & TKindArg;
type TSaveArgs = { target: IContentMutationTarget; name: string; draftId: string; seq: number; page: TToolArgs } & TKindArg;

const createDraftToken = ContentToolsSupport.token<TCreateDraftArgs, unknown>('toolCreateDraft');
const editToken = ContentToolsSupport.token<TEditArgs, unknown>('toolEditDraft');
const publishToken = ContentToolsSupport.token<TPublishArgs, unknown>('toolPublishPage');
const discardToken = ContentToolsSupport.token<TDiscardArgs, unknown>('toolDiscardDraft');
const saveToken = ContentToolsSupport.token<TSaveArgs, unknown>('toolSaveDraft');

const EDIT_WORDS = [
  'Changes a draft by operations applied in order, all or none, as one step of its history (the workbench can undo it). Blocks are named by their ids as the outline shows them. Operations:',
  '{"op":"set","node":id,"path":[keys],"value":v} — a setting at a path in the block\'s settings, e.g. ["text"], or ["values","t51"] on a translation block with value {"en":…,"ru":…};',
  '{"op":"unset","node":id,"path":[keys]};',
  '{"op":"insert","parent":id,"block":{reference, settings?, children?, id?},"slot"?:name,"index"?:n} — ids are made when not given;',
  '{"op":"remove","node":id}; {"op":"move","node":id,"parent":id,"slot"?:name,"index"?:n};',
  '{"op":"reference","node":id,"reference":fullId} — the block takes another version of its tile, its settings kept;',
  '{"op":"upgrade","palette":name,"version":"x.y.z"} — every block of that palette on the page takes that version at once;',
  '{"op":"meta","meta":{title?, description?, image?, icon?, date?, category?, noindex?}} — null removes a field; {"op":"route","pattern":"/path"};',
  '{"op":"ssr","node"?:id,"value":true|false|null} — whether the server renders: on the page\'s root (no node) true puts the page\'s words in its HTML, for search engines and for links to a part of it (a new page starts with it); false on a block leaves its branch to the browser; null — the block says nothing;',
  '{"op":"fields","fields":[{node, setting, label?}]} — a prefab\'s open fields, all of them.',
  'Optional `previewOverride` ("palette:draftId", or null to clear) saves draft block overrides from build_draft onto the draft so Canvas renders them.',
  '`seq` is the one last read; the edit is refused when somebody saved after it.',
].join(' ');

async function resolveDraftPreviewOverride(options: {
  readonly explicit: string | null | undefined;
  readonly existing: string | undefined;
  readonly kind: string;
  readonly page: Parameters<typeof pageReferences>[0];
  readonly catalog: CatalogService;
}): Promise<string | undefined> {
  if (options.explicit !== undefined) {
    const cleaned = options.explicit?.trim() ?? '';
    return cleaned || undefined;
  }
  if (options.kind !== 'pages' || typeof options.catalog.drafts !== 'function') return options.existing;
  const refs = pageReferences(options.page);
  if (!refs.length) return options.existing;
  const known = await options.catalog.knownReferences();
  const missing = refs.filter((ref) => !known.has(ref));
  if (!missing.length) return options.existing;
  const paletteDrafts = await options.catalog.drafts();
  if (!paletteDrafts.length) return options.existing;
  const palettes = new Set(paletteDrafts.map((entry) => entry.palette));
  const rules = [...(parsePreviewOverride(options.existing, palettes)?.rules ?? [])];
  for (const ref of missing) {
    const parsed = parseBlueprintRef(ref);
    if (!parsed || parsed.facet !== 'component' || parsed.version === 'live') continue;
    const alreadyCovered = rules.some((rule) => rule.namespace === parsed.pkg && (rule.tile === null || rule.tile === parsed.tile));
    if (alreadyCovered) continue;
    const candidates = paletteDrafts.find((entry) => entry.palette === parsed.pkg)?.drafts.filter((d) => d.blocks.includes(parsed.tile)) ?? [];
    const chosen = candidates.find((d) => d.version === parsed.version) ?? candidates[0];
    if (chosen) rules.push({ namespace: parsed.pkg, tile: null, draft: chosen.id });
  }
  return previewOverrideKey(rules) || options.existing;
}

/** @action-case editor.tools.write.create-draft [auth,validation,happy,error] — Fork a published revision into a new draft via MCP tool */
@DiServerAction(createDraftToken, {
  description: 'A new draft of an existing page, copied from its live revision (or another published one). Returns its draft ID and managed target; read_page explicitly if its content is needed. Nothing changes on the site until publish_page.',
  tool: { name: 'create_draft' },
  capabilities: ['admin.api'],
})
class ToolCreateDraft extends ContentMutationAction<TCreateDraftArgs, TToolArgs> {
  constructor(@DiInject(CONTENT_MUTATIONS_TOKEN) private readonly mutations: IContentMutationPort) {
    super();
  }

  protected inputSchema(builder: ICreateSchema['builder'], schemas: TContentSchemas): ZodType<TCreateDraftArgs> {
    return builder.object({ target: mutationTargetSchema(builder), name: schemas.entityName, fromRev: schemas.revision.optional(), kind: schemas.contentKind.optional() });
  }

  protected async run({ name, target, fromRev }: TCreateDraftArgs): Promise<TToolArgs> {
    return { name, target, ...mutationValue(await this.mutations.fork({ target, source: { revision: fromRev } })) };
  }
}

/** @action-case editor.tools.write.edit [auth,validation,happy,error,e2e] — Apply ordered edit operations to a draft with seq check */
@DiServerAction(editToken, { description: EDIT_WORDS, tool: { name: 'edit_draft' }, capabilities: ['content.read', 'admin.api'] })
class ToolEditDraft extends ContentMutationAction<TEditArgs, TToolArgs> {
  constructor(
    @DiInject(CONTENT_MUTATIONS_TOKEN) private readonly mutations: IContentMutationPort,
    @DiInject(CONTENT_TRANSPORT_TOKEN) private readonly transport: IContentTransport,
    @DiInject(CATALOG_TOKEN) private readonly catalog: CatalogService,
  ) {
    super();
  }

  protected inputSchema(builder: ICreateSchema['builder'], schemas: TContentSchemas): ZodType<TEditArgs> {
    return builder.object({
      target: mutationTargetSchema(builder),
      name: schemas.entityName,
      draftId: schemas.draftId,
      seq: builder.number().int().positive(),
      ops: builder.array(builder.record(builder.string(), builder.unknown())).min(1).max(50),
      previewOverride: builder.string().max(2048).nullable().optional(),
      kind: schemas.contentKind.optional(),
    });
  }

  protected async run({ name, target, draftId, seq, ops, previewOverride, kind = 'pages' }: TEditArgs): Promise<TToolArgs> {
    const snapshot = new ManagedContentSnapshot(this.transport);
    const { doc } = await new ContentRepository(snapshot).loadDraft<object>(kind, name, draftId);
    if (JSON.stringify(snapshot.target(kind, name)) !== JSON.stringify(target)) throw new ContentError('CONFLICT', 'Resource changed');
    const stored = editedFormOf(kind, doc);
    const at = (stored as { seq?: number }).seq ?? 1;
    if (at !== seq) throw new ContentError('CONFLICT', 'Draft changed');
    const { page, done } = PageEditEngine.applyEdits(stored, ops, kind);
    const resolvedOverride = await resolveDraftPreviewOverride({
      explicit: previewOverride,
      existing: page.previewOverride,
      kind,
      page,
      catalog: this.catalog,
    });
    const { previewOverride: _old, ...rest } = page;
    const nextPage = resolvedOverride ? { ...rest, previewOverride: resolvedOverride } : rest;
    mutationValue(await this.mutations.save({ target, draftId, document: storedFormOf(kind, { ...nextPage, seq: seq + 1 }) }));
    return {
      name,
      target,
      draftId,
      seq: seq + 1,
      done,
      ...(resolvedOverride ? { previewOverride: resolvedOverride } : {}),
      ...await ContentToolsSupport.newSettingsIssues(this.catalog, stored, nextPage),
    };
  }
}

/** @action-case editor.tools.write.publish [auth,validation,happy,error,e2e] — Publish a draft as the live page via MCP tool */
@DiServerAction(publishToken, {
  description: 'Makes a draft the live page: the site\'s visitors see it at once. Only when the person asked for it. The draft is gone afterwards.',
  tool: { name: 'publish_page' },
  capabilities: ['content.read', 'admin.api'],
})
class ToolPublishPage extends ContentMutationAction<TPublishArgs, TToolArgs> {
  constructor(
    @DiInject(CONTENT_MUTATIONS_TOKEN) private readonly mutations: IContentMutationPort,
    @DiInject(CONTENT_TRANSPORT_TOKEN) private readonly transport?: IContentTransport,
    @DiInject(CATALOG_TOKEN) private readonly catalog?: CatalogService,
  ) {
    super();
  }

  protected inputSchema(builder: ICreateSchema['builder'], schemas: TContentSchemas): ZodType<TPublishArgs> {
    return builder.object({ target: mutationTargetSchema(builder), name: schemas.entityName, draftId: schemas.draftId, title: builder.string().max(80).optional(), kind: schemas.contentKind.optional() });
  }

  protected async run({ name, target, draftId, title, kind = 'pages' }: TPublishArgs): Promise<TToolArgs> {
    await this.clearReleasedOverride({ kind, name, target, draftId });
    return { target, ...mutationValue(await this.mutations.publish({ target, draftId, title })) };
  }

  private async clearReleasedOverride(input: { readonly kind: 'pages' | 'prefabs'; readonly name: string; readonly target: IContentMutationTarget; readonly draftId: string }): Promise<void> {
    if (input.kind !== 'pages' || !this.transport || !this.catalog) return;
    const snapshot = new ManagedContentSnapshot(this.transport);
    const { doc } = await new ContentRepository(snapshot).loadDraft<object>(input.kind, input.name, input.draftId);
    const edited = editedFormOf(input.kind, doc);
    if (!edited.previewOverride) return;
    const known = await this.catalog.knownReferences();
    if (pageReferences(edited).some((ref) => !known.has(ref))) return;
    const { previewOverride: _cleared, ...rest } = edited;
    const seq = ((edited as { seq?: number }).seq ?? 1) + 1;
    mutationValue(await this.mutations.save({ target: input.target, draftId: input.draftId, document: storedFormOf(input.kind, { ...rest, seq }) }));
  }
}

/** @action-case editor.tools.write.discard [auth,validation,happy,error,e2e] — Discard an unpublished draft via MCP tool */
@DiServerAction(discardToken, { description: 'Throws a draft away. The live page stays as it is.', tool: { name: 'discard_draft' }, capabilities: ['admin.api'] })
class ToolDiscardDraft extends ContentMutationAction<TDiscardArgs, TToolArgs> {
  constructor(@DiInject(CONTENT_MUTATIONS_TOKEN) private readonly mutations: IContentMutationPort) {
    super();
  }

  protected inputSchema(builder: ICreateSchema['builder'], schemas: TContentSchemas): ZodType<TDiscardArgs> {
    return builder.object({ target: mutationTargetSchema(builder), name: schemas.entityName, draftId: schemas.draftId, kind: schemas.contentKind.optional() });
  }

  protected async run({ target, draftId }: TDiscardArgs): Promise<TToolArgs> {
    mutationValue(await this.mutations.discard({ target, draftId }));
    return { target, discarded: draftId };
  }
}

/** @action-case editor.tools.write.save [auth,validation,happy,error] — Replace a draft page document and report warnings */
@DiServerAction(saveToken, {
  description: 'Replaces a draft\'s page with the one given — the whole tree, route and meta — as one step of its history. For a new layout of a small page; to change a part of a page use edit_draft. `seq` is the one last read; the save is refused when somebody saved after it. Unknown references come back as warnings — publishing refuses them.',
  tool: { name: 'save_draft' },
  capabilities: ['admin.api'],
})
class ToolSaveDraft extends ContentMutationAction<TSaveArgs, TToolArgs> {
  constructor(
    @DiInject(CONTENT_MUTATIONS_TOKEN) private readonly mutations: IContentMutationPort,
    @DiInject(CATALOG_TOKEN) private readonly catalog: CatalogService,
  ) {
    super();
  }

  protected inputSchema(builder: ICreateSchema['builder'], schemas: TContentSchemas): ZodType<TSaveArgs> {
    return builder.object({
      target: mutationTargetSchema(builder),
      name: schemas.entityName,
      draftId: schemas.draftId,
      seq: builder.number().int().positive(),
      page: builder.record(builder.string(), builder.unknown()),
      kind: schemas.contentKind.optional(),
    });
  }

  protected async run({ name, target, draftId, seq, page: given, kind = 'pages' }: TSaveArgs): Promise<TToolArgs> {
    const page = { ...ContentToolsSupport.contentOf(given), seq: seq + 1 };
    const shape = this.schemas.pageDoc.safeParse(page);
    if (!shape.success) throw new PageEditError('Invalid page document');
    mutationValue(await this.mutations.save({ target, draftId, document: storedFormOf(kind, page), replacement: true }));
    const warnings = kind === 'pages' && isEndpointDoc(page)
      ? endpointIssues(page)
      : referenceIssues(pageReferences(page), await this.catalog.knownReferences(), kind, name);
    return {
      name,
      target,
      draftId,
      seq: seq + 1,
      ...(warnings.length ? { warnings } : {}),
      ...await ContentToolsSupport.newSettingsIssues(this.catalog, null, page),
    };
  }
}

export const CONTENT_WRITE_TOOLS = [
  ToolCreateDraft,
  ToolEditDraft,
  ToolPublishPage,
  ToolDiscardDraft,
  ToolSaveDraft,
];
