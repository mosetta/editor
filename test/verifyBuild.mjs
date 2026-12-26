import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const palette = pkg.name + '@' + pkg.version;
const dist = process.argv[2];
// A dependency the target catalog already holds is not built again. The release script names the
// catalog's dependency index so that the checks read such entities from there.
const releasedIndex = process.argv[3];
const released = releasedIndex
  ? Object.keys((await (await fetch(releasedIndex, { signal: AbortSignal.timeout(30000) })).json()).entries ?? {})
  : [];
const read = async (...path) => JSON.parse(await readFile(join(dist, ...path), 'utf8'));
const pages = await read('public', palette, 'site-pages.json');
const client = await read('public', palette, 'manifest.json');
const server = await read('private', palette, 'manifest.json');
const prefab = await read('public', 'prefabs', pkg.name, 'workbench.json');
assert.equal(pages.palette, pkg.name);
assert.equal(pages.version, pkg.version);
const sourcePages = JSON.parse(await readFile(new URL('../site-pages.json', import.meta.url), 'utf8'));
for (const entry of sourcePages.entries) {
  assert.equal(entry.document.reference, palette + '/page', `source site-pages.json ${entry.name} reference version drift`);
  assert.equal(entry.document.fallback, palette + '/hostFallback', `source site-pages.json ${entry.name} fallback version drift`);
  const leaf = entry.document.children?.[0]?.children?.[0];
  assert.ok(leaf?.reference?.startsWith(palette + '/'), `source site-pages.json ${entry.name} leaf version drift: ${leaf?.reference}`);
}
const routes = new Map([
  ['workbench', ['/workbench/{...rest}', 'workbenchHome']],
  ['workbenchEditor', ['/workbench/{kind}/{name}', 'workbenchEditor']],
  ['workbenchList', ['/workbench/{kind}', 'pagesPanel']],
  ['workbenchPalettes', ['/workbench/palettes/{...name}', 'palettes']],
  ['workbenchApi', ['/workbench/api/{...rest}', 'api']],
  ['workbenchActions', ['/workbench/actions', 'actions']],
  ['workbenchDatabase', ['/workbench/database', 'database']],
  ['workbenchMcp', ['/workbench/mcp', 'mcp']],
  ['workbenchDomains', ['/workbench/domains', 'domains']],
  ['workbenchSecrets', ['/workbench/secrets', 'secrets']],
  ['workbenchScopes', ['/workbench/scopes/{...rest}', 'scopes']],
  ['workbenchPeople', ['/workbench/people/{...rest}', 'people']],
  ['workbenchRoles', ['/workbench/roles/{...rest}', 'roles']],
  ['workbenchMemory', ['/workbench/memory', 'memory']],
  ['workbenchAssistant', ['/workbench/assistant', 'workbenchAssistant']],
]);
assert.equal(pages.entries.length, routes.size);
// The "?" help points open a panel of @mosetta/ui: its stylesheet travels with the palette, or the
// panel arrives at the end of the document with no styles at all.
const isHelpPopover = (id) => /^deps\/(@mosetta\/ui@[^/]+\/css\/help-popover\.css)$/.test(id);
assert(client.entities.some(({ id }) => isHelpPopover(id)) || released.some(isHelpPopover),
  'the help popover stylesheet of @mosetta/ui is in neither the client manifest nor the target catalog');
for (const { kind, name, document } of pages.entries) {
  const [pattern, tile] = routes.get(name);
  assert.equal(kind, 'pages');
  assert.equal(document.pattern, pattern);
  assert.equal(document.reference, palette + '/page');
  assert.equal(document.fallback, palette + '/hostFallback');
  const [shell] = document.children;
  assert.equal(shell.reference, pkg.name + '@live/workbench/prefab');
  assert.equal(shell.children[0].reference, palette + '/' + tile);
  assert(client.entities.some(({ id }) => id === palette + '/' + tile + '/component'));
  routes.delete(name);
}
assert.equal(prefab.root.children[0].reference, palette + '/workbench');
assert.equal(prefab.root.children[0].children[0].reference, '@mosetta/ui-kit-react@0.0.17/outlet');

const actionsOf = (tile) => server.entities.find(({ id }) => id === palette + '/' + tile + '/server').offers.actions;
const content = actionsOf('content');
const memory = actionsOf('memory');
const personal = new Set(['listConversations', 'readConversation', 'keepConversation', 'removeConversation', 'takeTask']);
for (const action of [...content, ...memory]) {
  assert.equal(action.capabilities.includes('admin.api'), !personal.has(action.name), action.name);
  assert(!action.capabilities.includes('host.outbound'), action.name);
}
for (const name of ['listPages', 'toolListPages', 'projectConfig', 'loadPage', 'loadPageDraft']) {
  assert(content.find((action) => action.name === name).capabilities.includes('content.read'), name);
}
for (const name of ['createPage', 'savePageDraft', 'planPaletteUpgrade', 'applyPaletteUpgrade', 'listProjectDomains']) {
  assert(content.some((action) => action.name === name), name);
}

// Exercise a compiled action through the request-scoped DI container and delegated host callback.
const bundle = pathToFileURL(join(dist, 'private', palette, 'content/content.server.mjs'));
const { default: contentSide } = await import(bundle.href);
const origin = 'https://project.invalid';
const traceId = '01954199-b984-7000-b000-34abe02d4601';
const member = { may: [{ projectId: 'shop', permission: 'content.read', scopeId: 'common' }] };
const request = (caller) => new Request(origin + '/api/server-action/' + palette + '/content/server/listProjectDomains', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-mosetta-project-access': JSON.stringify({ projectId: 'shop', scopeIds: ['common'] }),
    'x-mosetta-identity': JSON.stringify(caller),
    'x-mosetta-trace-id': traceId,
  },
  body: '{}',
});
const snapshot = { canManage: false, cnameTarget: 'sites.invalid', domains: [] };
const events = [];
const calls = [];
const env = {
  TELEMETRY: { emit(batch) { events.push(...batch); } },
  CALLER_OUTBOUND: {
    async fetch(call) {
      calls.push([call.url, call.method]);
      assert(!call.headers.has('authorization') && !call.headers.has('cookie'));
      return Response.json(snapshot);
    },
  },
};
const granted = await contentSide.fetch(request(member), env);
assert.equal(granted.status, 200);
assert.deepEqual(await granted.json(), snapshot);
assert.equal(granted.headers.get('x-mosetta-trace-id'), traceId);
assert(events.some((event) => event.traceId === traceId && event.tileBrand === pkg.name && event.tileName === 'content' && event.name === 'action.ok'));
assert.equal((await contentSide.fetch(request(null), env)).status, 401);
assert.equal((await contentSide.fetch(request({ may: [{ projectId: 'other', permission: '*', scopeId: '*' }] }), env)).status, 403);
assert.equal((await contentSide.fetch(request(member), {})).status, 403);
assert.deepEqual(calls, [[origin + '/__mosetta__/domains', 'GET']]);
console.log(palette + ' verified ' + pages.entries.length + ' managed pages, ' + (memory.length + content.length) + ' actions and delegated domain access.');
