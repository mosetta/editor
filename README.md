# @mosetta/editor

The visual editor of mosetta, itself an ordinary tile palette: the workbench (pages, prefabs, tile
palettes), the canvas with an isolated preview of the draft, the block picker, the page tree, the
settings inspector, undo, publishing — and the content API behind them, a server side of its own.
The canvas preview has a viewport switch: Desktop (as wide as the canvas), Tablet (768px) or Mobile
(390px). The page is rendered at that real width, so its own media queries answer as they would on
the device, and the inspector's frames stay on the blocks; the choice is remembered in the browser.
The editor delegates project operations through the Admin SDK. The host applies the intersection of
the palette grant and the caller’s permissions. Personal conversations stay bound to the current
person. Server actions retain the block and trace context of the initiating tile.

## Installation

The palette ships three managed pages in `site-pages.json`. Their routes are
`/workbench/{...rest}`, `/workbench/{kind}` and `/workbench/{kind}/{name}`. The Workbench
prefab uses the outlet from `@mosetta/ui-kit-react`. Install both palettes in the project catalog.
The host can update managed pages on upgrade. Duplicating or detaching a page keeps your
customizations independent of later releases.

If the editor fails to load or was disabled, the project owner can open
`/__mosetta__/distributions/recovery` on a host that supports editor recovery. This page runs independently of the
palette. Choose a trusted release and restore its grants and managed routes.

## Development

Use Node 24 and pnpm 9.15.9. Run `pnpm install --frozen-lockfile`, `pnpm check`,
`pnpm build --standalone --out /tmp/editor-build` and `node test/verifyBuild.mjs /tmp/editor-build`.
The build test checks the managed routes, registered actions, local delegation and telemetry
on the compiled server module.

The sections of the Workbench carry `?` help points. `tiles/content/helpManifest.ts` names each
concept with two lines and the section of the documentation that explains it; a section reads its
point from there (`<HelpPoint topic="pages" />`). `pnpm check` proves every target against the
guides of [mosetta/docs](https://github.com/mosetta/docs), read from `MOSETTA_DOCS_DIR`, from the
sibling checkout `../docs`, or from a shallow clone of that repository;
`node scripts/checkHelpLinks.mjs [path]` runs the same check alone. The link follows the stage the
Workbench is served from, and production reads the stage documentation until its own is published.

To publish a reviewed release, run `node scripts/stage.mjs prepare stage-cf` and
`node scripts/stage.mjs publish stage-cf`. Repeat both steps for `stage-vps`.
The CLI needs an authenticated operator who can release code to the platform catalog.

## Access

When the host declares the `scopes` capability, the workbench offers a Scopes page and a scope
selector. Each scope has its own settings page. Creation requires project-wide `scopes.create`;
changing its title or description requires `scopes.manage` in that scope. Creating a scope does
not assign a role or give its creator additional content access.

The selected scope filters page, prefab and API lists and supplies the target for new resources.
Common is the initial selection. Navigation preserves an explicit selection; opening an existing
document never moves it into that scope. Published prefabs remain available for reuse across scopes.
If scope settings or access changed while a form was open, reload its current state before saving.

When the host declares the `members` capability, People and Roles have separate lists and settings
pages. Roles define capabilities and may include other whole roles; their editor previews the
resulting capabilities and blocks circular inclusions. Assigning a role gives its complete
definition, independently of the selected resource scope. Open forms keep the revision they
displayed during background refreshes; a conflict requires an explicit reload before another
change. The system Owner definition is protected, and a project must retain a human with universal
access.
