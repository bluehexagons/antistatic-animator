# Antistatic Animator

Animation and stage editor for Antistatic. Built with Electron + React.

## Quick Start

```bash
nvm use             # Select the committed .nvmrc when using NVM
npm ci
npm run build
npm start
```

1. Pick a source: open your game directory (Electron), pick a folder (browser
   File System Access), or drag-and-drop your `data` files onto the window
2. Use the Characters tab to choose a character and animation, or use Stages
   to open/create a stage scene
3. Edit hurtbubbles by dragging on the stage or nudging with WASD / arrows
   (marquee-drag to multi-select). Both move in whole units, or tenths with Alt;
   Shift nudges by five. Add, duplicate or delete animations under the list, and
   rename the open one in the inspector. Step keyframes with `,` / `.`; save with
   Ctrl/Cmd+S, or enable **Live sync** for a local Antistatic checkout
4. In stage mode, add collision, models, lights, fog, particles, and animations
   from the scene list. Drag positioned objects in the viewport and edit exact
   values in the inspector/timeline. Select a collision to set its friction
   override or author a damage/launch or instant-KO contact hazard.

Standalone stage JSON/JSONC files are recognized when uploaded or dropped.
Browser upload sources save by downloading a file; upload that download again
to reopen the saved stage. Folder and Electron sources save to their source.

For the stage editor and game-runtime acceptance pass, see
[`docs/stage-authoring-qa.md`](docs/stage-authoring-qa.md).
For local game hot reload and conflict handling, see
[`docs/live-updates.md`](docs/live-updates.md).

## Development

In VS Code, install the recommended [TypeScript 7 extension](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview).
The workspace settings enable its native language service using the installed
`typescript` package; TypeScript 7 no longer includes `lib/tsserver.js`.

```bash
npm run dev          # Vite dev server (hot reload)
npm run build        # Build all
npm start            # Run Electron app
npm run check        # Full local validation gate
npm run type-check   # TypeScript validation
npm run lint         # Code quality checks
npm test             # Run the Vitest suite once (test:run is an alias)
npm run test:watch   # Watch tests during interactive development
```

Tests use two workers and compact dots, with failure details and final counts.
Pass a file or `-t` name filter to narrow a rerun; use `--reporter=verbose`
for every case name, or `--maxWorkers=1` to serialize files. To retain timings
and failure context alongside the compact output:

```bash
npm test -- src/test/stage-editor.test.tsx -t 'collision' --reporter=verbose
npm test -- --reporter=dot --reporter=json --outputFile=local-artifacts/tests.json
```

Set `ANTISTATIC_ANIMATOR_DEVTOOLS=1` when launching Electron to install React
Developer Tools. Normal source builds skip the network-dependent extension
installation.

Linux development supports CachyOS workstations and Debian hosts. Keep this
checkout beside `antistatic` under `~/repos`, or the workspace root selected
with Basaltwater's `--agent-workspace`. See the game's
[workspace guide](https://github.com/bluehexagons/antistatic/blob/main/docs/sister-repositories.md).
Each worktree needs its own dependencies. With Basaltwater, `basaltw node install`
installs a missing project pin (preparing NVM on demand on CachyOS), and
`basaltw node exec -- npm run check` selects it per command. Ordinary NVM or
compatible system Node works independently of Basaltwater.

On npm 12, `package.json` permits the reviewed, pinned esbuild install script.
After upgrading esbuild, review its install script and update that approval
with `npm install-scripts approve esbuild` using npm 12. Keep approvals pinned;
other dependency install scripts remain blocked by default.

On native Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`. Basaltwater's
Linux `node`/`agent` commands do not apply there; see its
[Windows game tools](https://github.com/bluehexagons/basaltwater/blob/main/docs/workstations/windows-game-development.md).
To use fnm, install the reviewed Node version required by the adjacent game,
then launch Animator with `fnm exec --using=VERSION -- npm.cmd start` after
building. Source Launch Game and Agent Play use external Node from PATH,
including that selection, rather than Electron's embedded runtime or an npm
shell shim. Source Launch Game uses the game's `scripts/run-local.mjs` to
prepare missing build output. Each checkout still needs its own dependencies
and native game bootstrap.

Keep Vite on loopback. Prefer available T3 Code collaborative preview tools and
open the preview before navigating; the connected client must reach the URL.
Its environment-port target does not tunnel to a remote host's loopback.
Debian's managed Playwright is another option when T3 preview is unavailable
and `basaltw agent doctor --capability browser --json` succeeds. CachyOS does
not install that managed browser bundle. Routine managed
browser evidence stays in Basaltwater's private storage; put requested captures
under ignored `local-artifacts/`.

The meta CSP covers packaged `file:` and static web rendering. Vite development
and preview responses add `frame-ancestors 'none'`; production web hosts should
send the same directive as an HTTP response header.

## Features

- Visual character editor for hurtbubbles (drag, marquee multi-select, group
  nudge) and hitbubbles (full schema: damage/knockback/flags/follow/smear)
- Scene-schema-v2 stage authoring with draggable collision, model/effect
  previews, structured inspection, stable-ID renaming, validation, and
  position-animation tracks
- Guided collision friction and contact-hazard controls, with runtime units,
  inherited defaults, and validation before saving
- Knockback + smear gizmos, hurtbubble state colouring, z-depth tint
- Onion-skin, bone-name labels, and a shield overlay
- Engine-compatible terminal-frame playback, omitted-pose interpolation,
  loop / ping-pong, scrubbing, keyframe copy/paste, and a flip-X mirror tool
- Per-keyframe / per-animation property editing for every engine field,
  including array/object values, with schema-aware dropdowns and lint
- JSONC-preserving animation and stage saves (keeps untouched comments and
  formatting; character metadata is read-only)
- Undo for every edit, including console scripts, and unsaved markers on each
  animation and keyframe
- Electron live sync with external-change detection and reload protection
- Console API (`window.Tools`) for batch operations

## Architecture

- **React** for UI components and state management
- **SVG** for the stage and timeline-thumbnail rendering
- **TypeScript** for type safety
- **Electron** (with browser/File System Access and upload fallbacks) for file access

The character and stage viewports are 2D authoring proxies. They preview engine
coordinates, hitbox windows, continuations, smears, and stage animation tracks,
but do not render Antistatic's 3D meshes, materials, lighting, particles, or
audio assets. See [`docs/codebase-sync.md`](docs/codebase-sync.md) for the
current parity audit and known gaps.

## Contributing

- Use conventional commits (`feat:`, `fix:`, `refactor:`, etc.)
- Run `npm run check` before committing
- Pre-commit hooks run Oxlint and Oxfmt on staged source files

## Releases

Automated via GitHub Actions:

- `CI` workflow runs type-check, lint, tests, and build on Linux and Windows
  for maintainer pushes to `main` or version tags and for maintainer dispatches.
- `Release` workflow publishes packages on maintainer pushes of `v*` tags.
- `GitHub Pages` builds the renderer on maintainer pushes to `main` and on
  maintainer dispatches. Only the deployment job has Pages write access.

Use the [desktop release QA checklist](docs/desktop-release-qa.md) to validate
the extracted app, native dialogs, and filesystem integration.

## Tools API

Power users can access the console API:

```javascript
// Iterate all keyframes
for (const kf of window.Tools.iterateKeyframes()) { ... }

// Insert bubble at index
for (const [kf, slice] of window.Tools.insertBubble(3)) {
  slice[0] = 10;  // x
  slice[1] = 20;  // y
  slice[2] = 5;   // radius
  slice[3] = 0;   // state
}

// Save current animation; resolves to true on success, false on failure
await window.Tools.save();
```

See `AGENTS.md` for detailed architecture and development guidance.

Packaging temporarily overrides `@electron/asar`'s `glob` and `minimatch`
dependencies to patched releases for
[GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) and
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
Remove these overrides when an upstream Asar release uses patched ranges.
After changing them, run `npm run check` and package a Linux ASAR build with
`npm run dist -- --platform linux --arch x64 --overwrite`.
