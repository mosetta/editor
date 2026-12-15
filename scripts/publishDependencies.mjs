import { entityArtifactPath } from '@mosetta/core/naming';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const batchSize = 12;

async function copyArtifact(dest, side, path) {
  const relative = join(side, path);
  await mkdir(join(dest, dirname(relative)), { recursive: true });
  await copyFile(join('dist', relative), join(dest, relative));
}

async function copyModule(dest, [id, entity]) {
  const type = entity.reference.type === 'css' ? 'css' : 'js';
  const code = entityArtifactPath(id, type);
  const files = new Set([code, entityArtifactPath(id, 'json')]);
  for (const asset of entity.assets ?? []) files.add(join(dirname(code), asset));
  for (const file of files) await copyArtifact(dest, 'public', file);
  const map = entityArtifactPath(id, 'js.map');
  try {
    await copyArtifact(dest, 'private', map);
  } catch (error) {
    // Source maps are optional.
    if (error.code !== 'ENOENT') throw error;
  }
}

// Keep a fresh SDK release below the per-request budget on both stage adapters.
export async function publishDependencies(push) {
  const { entries } = JSON.parse(await readFile('dist/public/deps/index.json', 'utf8'));
  const all = Object.entries(entries);
  if (all.length <= batchSize) return;
  for (let start = 0; start < all.length; start += batchSize) {
    const dir = await mkdtemp(join(tmpdir(), 'editor-deps-'));
    const dist = join(dir, 'dist');
    try {
      await copyFile('package.json', join(dir, 'package.json'));
      for (const side of ['private', 'public']) {
        await mkdir(join(dist, side), { recursive: true });
        await writeFile(join(dist, side, 'index.json'), JSON.stringify({ version: 1, palettes: {} }));
      }
      const chunk = all.slice(start, start + batchSize);
      for (const entry of chunk) await copyModule(dist, entry);
      await writeFile(join(dist, 'public/deps/index.json'), JSON.stringify({ version: 1, entries: Object.fromEntries(chunk) }));
      await push(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
