// THE HELP MANIFEST of the Workbench: every concept a "?" help point explains, in one place — its
// name, two lines of what it is, and the section of the public documentation that tells the whole
// story. A section carries no words of its own: it names a topic (`<HelpPoint topic="pages" />`)
// and reads them here. `node scripts/checkHelpLinks.mjs` proves every target against the guides of
// mosetta/docs, so a renamed section there or a mistyped anchor here fails before a release.
//
// This file is data with types only: Node reads it as it is (it strips the types), which is how the
// documentation's own check runs it without installing anything.

export type THelpTopicId
  = | 'pages'
    | 'prefabs'
    | 'canvas'
    | 'tile-palettes'
    | 'managed-pages'
    | 'capabilities'
    | 'extensions'
    | 'upgrades'
    | 'secrets'
    | 'domains'
    | 'scopes'
    | 'roles'
    | 'mcp';

export interface IHelpTopic {
  /** the name of the section as the sidebar spells it; the button is announced as "About <title>" */
  readonly title: string;
  /** two lines: what it is and when to care */
  readonly summary: string;
  /** where "Read guide →" goes: the slug of the guide and the anchor written above its section */
  readonly guide: {
    readonly slug: string;
    readonly anchor: string;
  };
}

export const HELP_TOPICS = {
  pages: {
    title: 'Pages',
    summary: 'Versioned trees of blocks: you edit a draft, Publish makes the revision visitors see.',
    guide: { slug: 'the-workbench', anchor: 'pages' },
  },
  prefabs: {
    title: 'Prefabs',
    summary: 'Saved pieces of a page that many pages place as one block; edit the prefab once.',
    guide: { slug: 'the-workbench', anchor: 'prefabs' },
  },
  canvas: {
    title: 'Canvas',
    summary: 'The page as visitors get it, beside its block tree: select, edit, insert, undo, preview.',
    guide: { slug: 'the-workbench', anchor: 'canvas' },
  },
  'tile-palettes': {
    title: 'Tile palettes',
    summary: 'The block sets this site draws from, with their versions and where each server runs.',
    guide: { slug: 'the-workbench', anchor: 'tile-palettes' },
  },
  'managed-pages': {
    title: 'Managed pages',
    summary: 'Pages that arrive with a palette and update with it; unlock one or make a copy.',
    guide: { slug: 'the-workbench', anchor: 'managed-pages' },
  },
  capabilities: {
    title: 'Capabilities',
    summary: 'The grants a palette’s server actions run with; a project owner grants or withholds each.',
    guide: { slug: 'the-workbench', anchor: 'capabilities' },
  },
  extensions: {
    title: 'Extensions',
    summary: 'Places where a palette adds to another — a UI slot, MCP tools, a data point.',
    guide: { slug: 'the-workbench', anchor: 'extensions' },
  },
  upgrades: {
    title: 'Upgrades',
    summary: 'Pages keep their palette versions; an upgrade is planned first and can be rolled back.',
    guide: { slug: 'the-workbench', anchor: 'upgrades' },
  },
  secrets: {
    title: 'Secrets',
    summary: 'Values the server code asks for by name; sealed on the server, never shown again.',
    guide: { slug: 'the-workbench', anchor: 'secrets' },
  },
  domains: {
    title: 'Domains',
    summary: 'The site’s address and the custom domains that lead to it; proving ownership takes DNS records.',
    guide: { slug: 'the-workbench', anchor: 'domains' },
  },
  scopes: {
    title: 'Scopes',
    summary: 'Named groups of pages and addresses; roles are granted per scope.',
    guide: { slug: 'the-workbench', anchor: 'scopes' },
  },
  roles: {
    title: 'Roles',
    summary: 'Named sets of permissions, granted per scope and assigned to people.',
    guide: { slug: 'the-workbench', anchor: 'roles' },
  },
  mcp: {
    title: 'API and MCP',
    summary: 'Addresses that answer with code instead of a page: the MCP connector, a webhook, a feed.',
    guide: { slug: 'the-workbench', anchor: 'mcp' },
  },
} as const satisfies Readonly<Record<THelpTopicId, IHelpTopic>>;

export const HELP_TOPIC_IDS = Object.keys(HELP_TOPICS) as readonly THelpTopicId[];
