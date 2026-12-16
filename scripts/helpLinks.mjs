// THE HELP LINKS of the Workbench against the real guides of mosetta/docs: every topic of the help
// manifest must name a guide that exists and an anchor written above one of its headings. The
// guides are read with the documentation's own readers, so what is checked here is what the site
// builds. Nothing here needs `node_modules`: Node reads the manifest and the readers as they are.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPOSITORY = 'mosetta/docs';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const READERS = ['tools/guides.mjs', 'tools/markdown.mjs'];

/** a checkout of mosetta/docs, as far as this check reads it */
function isDocsCheckout(dir) {
  return existsSync(path.join(dir, 'guides')) && READERS.every((reader) => existsSync(path.join(dir, reader)));
}

/**
 * Where the guides of mosetta/docs are read: `MOSETTA_DOCS_DIR` when it is set, else the sibling
 * checkout `../docs` (the workspace layout), else a shallow clone of the repository's `main`.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function guidesDirectory(env = process.env) {
  if (env.MOSETTA_DOCS_DIR) {
    if (!isDocsCheckout(env.MOSETTA_DOCS_DIR)) {
      throw new Error(`MOSETTA_DOCS_DIR (${env.MOSETTA_DOCS_DIR}) holds no guides/ and ${READERS.join(', ')}`);
    }
    return env.MOSETTA_DOCS_DIR;
  }
  const sibling = path.join(REPO_ROOT, '..', 'docs');
  if (isDocsCheckout(sibling)) return sibling;
  const clone = mkdtempSync(path.join(tmpdir(), 'mosetta-docs-'));
  process.on('exit', () => rmSync(clone, { recursive: true, force: true }));
  execFileSync('git', ['clone', '--quiet', '--depth', '1', `https://github.com/${REPOSITORY}.git`, clone], { stdio: ['ignore', 'ignore', 'inherit'] });
  return clone;
}

/** the anchors of every guide of a checkout of mosetta/docs, by the guide's slug */
async function anchorsOfGuides(docsDir) {
  const { gatherGuides } = await import(pathToFileURL(path.join(docsDir, 'tools/guides.mjs')).href);
  const { headingAnchorsOf } = await import(pathToFileURL(path.join(docsDir, 'tools/markdown.mjs')).href);
  const anchors = new Map();
  for (const guide of gatherGuides(path.join(docsDir, 'guides'))) {
    try {
      anchors.set(guide.slug, new Set(headingAnchorsOf(guide.markdown, guide.file).values()));
    } catch {
      // safe: the documentation's own check reports the broken guide; here it counts as a guide no link can trust
      anchors.set(guide.slug, new Set());
    }
  }
  return anchors;
}

/**
 * Every way a help topic misses its target in the guides, each a line a person can act on.
 * @param {{ topics: Record<string, { guide: { slug: string, anchor: string } }>, guidesDir: string }} input
 * @returns {Promise<string[]>}
 */
export async function helpLinkProblems({ topics, guidesDir }) {
  if (!isDocsCheckout(guidesDir)) {
    throw new Error(`${guidesDir} is no checkout of ${REPOSITORY}: it holds no guides/ and ${READERS.join(', ')}`);
  }
  const guides = await anchorsOfGuides(guidesDir);
  const problems = [];
  for (const [id, topic] of Object.entries(topics)) {
    const anchors = guides.get(topic.guide.slug);
    if (!anchors) {
      problems.push(`${id}: the documentation has no guide "${topic.guide.slug}"`);
    } else if (!anchors.has(topic.guide.anchor)) {
      problems.push(`${id}: the guide "${topic.guide.slug}" has no section with the anchor "${topic.guide.anchor}"`);
    }
  }
  return problems;
}
