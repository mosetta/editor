// The help manifest of the Workbench and where its links lead: the documentation of the stage in
// use, never a production address that does not exist, and sections that the guides really have.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HELP_TOPIC_IDS, HELP_TOPICS } from '../tiles/content/helpManifest';
import { helpDocsOrigin, helpDocsOriginNow, helpUrlOf } from '../tiles/content/helpLinks';
import { guidesDirectory, helpLinkProblems } from '../scripts/helpLinks.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const DEV = 'https://docs.mosetta.dev';
const LINK = 'https://docs.mosetta.link';

/** every topic a `<HelpPoint … />` of the Workbench names, by the file it stands in */
function placedPoints(): Map<string, string[]> {
  const placed = new Map<string, string[]>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx')) {
        for (const tag of readFileSync(full, 'utf8').match(/<HelpPoint\b[^>]*>/g) ?? []) {
          // the Pages panel and the Prefabs panel share one toolbar: its point follows the kind of the panel
          const named = /topic="([a-z-]+)"/.exec(tag)?.[1];
          const topics = named ? [named] : (/topic=\{words\.kind\}/.test(tag) ? ['pages', 'prefabs'] : []);
          for (const topic of topics) placed.set(topic, [...placed.get(topic) ?? [], path.relative(REPO, full)]);
        }
      }
    }
  };
  walk(path.join(REPO, 'tiles'));
  return placed;
}

describe('the help manifest', () => {
  it('holds the key concepts, each with a name, two lines and one written target', () => {
    expect([...HELP_TOPIC_IDS].sort()).toEqual([
      'canvas', 'capabilities', 'domains', 'extensions', 'managed-pages', 'mcp', 'pages', 'prefabs', 'roles', 'scopes', 'secrets', 'tile-palettes', 'upgrades',
    ]);
    for (const [id, topic] of Object.entries(HELP_TOPICS)) {
      expect(topic.title, id).toMatch(/^\S.{1,24}\S$/);
      // two lines in the panel: a sentence or two that fit about a hundred characters
      expect(topic.summary.length, id).toBeGreaterThan(50);
      expect(topic.summary.length, id).toBeLessThanOrEqual(100);
      expect(topic.summary, id).not.toMatch(/[`*#[\]]/);
      expect(topic.summary.endsWith('.'), id).toBe(true);
      expect(topic.guide.slug, id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(topic.guide.anchor, id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    }
    expect(HELP_TOPICS['tile-palettes'].guide).toEqual({ slug: 'the-workbench', anchor: 'tile-palettes' });
  });

  it('puts one "?" point in the Workbench for every topic, and no point for anything else', () => {
    const placed = placedPoints();
    expect([...placed.keys()].sort()).toEqual([...HELP_TOPIC_IDS].sort());
    for (const id of HELP_TOPIC_IDS) expect(placed.get(id), id).toHaveLength(1);
    // the point of a section stands in the file of that section
    expect(Object.fromEntries(placed)).toMatchObject({
      pages: ['tiles/pagesPanel/pagesPanelList.tsx'],
      prefabs: ['tiles/pagesPanel/pagesPanelList.tsx'],
      canvas: ['tiles/canvas/canvasToolbar.tsx'],
      secrets: ['tiles/content/secretsView.tsx'],
      domains: ['tiles/domains/domainsView.tsx'],
      scopes: ['tiles/content/scopesView.tsx'],
      roles: ['tiles/workbenchHome/rolesView.tsx'],
      mcp: ['tiles/content/apiView.tsx'],
      'tile-palettes': ['tiles/content/distributions.tsx'],
    });
  });
});

describe('where a help link leads', () => {
  it('@ui:workbench.context-help.guide-follows-the-stand reads the documentation of the stage the Workbench is served from', () => {
    expect(helpDocsOrigin('platform.mosetta.dev')).toBe(DEV);
    expect(helpDocsOrigin('my-site.mosetta.dev')).toBe(DEV);
    expect(helpDocsOrigin('mosetta.dev')).toBe(DEV);
    expect(helpDocsOrigin('platform.mosetta.link')).toBe(LINK);
    expect(helpDocsOrigin('my-site.mosetta.link')).toBe(LINK);
    expect(helpDocsOrigin('mosetta.link')).toBe(LINK);
    // a port, a case and a trailing dot change nothing
    expect(helpDocsOrigin('PLATFORM.MOSETTA.LINK.')).toBe(LINK);
    expect(helpDocsOrigin('localhost:3000')).toBe(DEV);
    // a local project, production and a host nobody knows read the stage until production has a documentation of its own
    for (const host of ['localhost', '127.0.0.1', '[::1]', 'platform.mosetta.org', 'mosetta.org', 'www.mosetta.org', 'my-site.mosetta.app', 'docs.example.com', '', '  ']) {
      expect(helpDocsOrigin(host), host).toBe(DEV);
    }
    // The production documentation is not published: no host of any kind leads to an address that does not exist.
    for (const host of ['mosetta.org', 'platform.mosetta.org', 'mosetta.dev', 'mosetta.link', 'example.org', 'localhost']) {
      expect(helpDocsOrigin(host), host).not.toContain('mosetta.org');
    }
    // outside a browser (a server render) the link is not drawn at all; asked for, it names the stage
    expect(helpDocsOriginNow()).toBe(DEV);
    expect(helpUrlOf(HELP_TOPICS.pages, LINK)).toBe(`${LINK}/the-workbench#pages`);
    expect(helpUrlOf(HELP_TOPICS.upgrades, DEV)).toBe(`${DEV}/the-workbench#upgrades`);
  });

  it('@ui:workbench.context-help.targets-exist names a guide and an anchor that the guides of mosetta/docs really have', async () => {
    const problems = await helpLinkProblems({ topics: HELP_TOPICS, guidesDir: guidesDirectory() });
    expect(problems).toEqual([]);
  });

  it('reports a guide that is missing and a section that lost its anchor, reading the guides with the documentation\u2019s own reader', async () => {
    const docs = mkdtempSync(path.join(tmpdir(), 'mosetta-docs-fixture-'));
    const real = guidesDirectory();
    try {
      mkdirSync(path.join(docs, 'tools'));
      mkdirSync(path.join(docs, 'guides'));
      for (const reader of ['guides.mjs', 'markdown.mjs']) copyFileSync(path.join(real, 'tools', reader), path.join(docs, 'tools', reader));
      writeFileSync(path.join(docs, 'guides', 'the-workbench.md'), [
        '---',
        'title: The Workbench',
        'slug: the-workbench',
        '---',
        '',
        '<a id="pages" name="pages"></a>',
        '## Pages',
        '',
        '## Secrets and settings',
        '',
      ].join('\n'));
      const problems = await helpLinkProblems({ topics: HELP_TOPICS, guidesDir: docs });
      // `pages` keeps its written anchor; `secrets` is reworded, so its made anchor is another one now
      expect(problems).toEqual([
        'prefabs: the guide "the-workbench" has no section with the anchor "prefabs"',
        'canvas: the guide "the-workbench" has no section with the anchor "canvas"',
        'tile-palettes: the guide "the-workbench" has no section with the anchor "tile-palettes"',
        'managed-pages: the guide "the-workbench" has no section with the anchor "managed-pages"',
        'capabilities: the guide "the-workbench" has no section with the anchor "capabilities"',
        'extensions: the guide "the-workbench" has no section with the anchor "extensions"',
        'upgrades: the guide "the-workbench" has no section with the anchor "upgrades"',
        'secrets: the guide "the-workbench" has no section with the anchor "secrets"',
        'domains: the guide "the-workbench" has no section with the anchor "domains"',
        'scopes: the guide "the-workbench" has no section with the anchor "scopes"',
        'roles: the guide "the-workbench" has no section with the anchor "roles"',
        'mcp: the guide "the-workbench" has no section with the anchor "mcp"',
      ]);
      // a directory that is no checkout of the documentation is refused, not reported as empty
      const empty = mkdtempSync(path.join(tmpdir(), 'mosetta-empty-'));
      try {
        await expect(helpLinkProblems({ topics: HELP_TOPICS, guidesDir: empty })).rejects.toThrow('is no checkout of mosetta/docs');
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    } finally {
      rmSync(docs, { recursive: true, force: true });
    }
  });

  it('exits with 1 when the check is run as a command against broken guides', () => {
    const docs = mkdtempSync(path.join(tmpdir(), 'mosetta-docs-fixture-'));
    try {
      mkdirSync(path.join(docs, 'tools'), { recursive: true });
      mkdirSync(path.join(docs, 'guides'));
      const real = guidesDirectory();
      for (const reader of ['guides.mjs', 'markdown.mjs']) copyFileSync(path.join(real, 'tools', reader), path.join(docs, 'tools', reader));
      writeFileSync(path.join(docs, 'guides', 'the-workbench.md'), '---\nslug: the-workbench\n---\n\n## Nothing\n');
      let status = 0;
      try {
        execFileSync(process.execPath, [path.join(REPO, 'scripts', 'checkHelpLinks.mjs'), docs], { stdio: 'pipe' });
      } catch (error) {
        status = (error as { status?: number }).status ?? -1;
      }
      expect(status).toBe(1);
    } finally {
      rmSync(docs, { recursive: true, force: true });
    }
  });
});
