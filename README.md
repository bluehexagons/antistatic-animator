# Antistatic Animator

Animation, stage and [single-player adventure editor](docs/adventure.md) for Antistatic. Built with Electron + React.

## Quick Start

```bash
nvm use             # Select the committed .nvmrc when using NVM
npm ci
npm run build
npm start
```

1. Open a detected Antistatic checkout or installation in Electron, or
   browse to the game folder. In the browser, open or import the game folder,
   or drop it onto the window. A full game folder includes the models.
2. Choose a fighter, item, NPC or projectile under **Characters**. Use **Body**
   to tune its settings or choose a move to edit the animation. **Stages**
   opens the scene editor. **Ctrl/Cmd+K** searches across the whole project.
3. Edit hurtbubbles by dragging on the stage or nudging with WASD / arrows
   (marquee-drag to multi-select). Both move in whole units, or tenths with Alt;
   Shift nudges by five. Add, duplicate or delete animations under the list, and
   rename the open one in the inspector. Step keyframes with `,` / `.`; save with
   Ctrl/Cmd+S, or enable **Live sync** for a local Antistatic checkout
4. In stage mode, add collision, models, lights, fog, particles, and animations
   from the scene list. Drag positioned objects in the viewport and edit exact
   values in the inspector/timeline. Select a collision to set its friction
   override or author a damage/launch or instant-KO contact hazard.

For a walkthrough of search, hit windows, cloning, safe renames and the
command-line interface, see [Authoring game data](docs/authoring.md).

Standalone stage JSON/JSONC files are recognized when uploaded or dropped.
Browser upload sources save by downloading a file; upload that download again
to reopen the saved stage. Folder and Electron sources save to their source.
The bundled examples are original fixtures. To edit Antistatic's content, open
the files from your own installation or checkout.

## 3D preview

Open the game root containing `app/characters/data` and `app/assets`. The
desktop folder picker, browser folder picker, and full-folder drop can all
read the game’s OBJ and MTL files locally. **3D preview** toggles the models
under the editing overlay. Stages also offer perspective and stage lighting
controls. The SVG editor remains available for standalone animation or stage
files and on devices without WebGL.

Open an item, NPC, or projectile from the same list as fighters when the game
provides its body and animation JSON files. Edit and save poses and hitbubbles
there. The body file keeps the model, physics, and behavior settings.

For a separate 3D preview in Electron, select **Load items & NPCs** and
confirm to load item and NPC models and game-generated fighter moves. The import runs selected modules from the game
folder you opened. Confirm for game copies you trust. The result is held in the
open editor session. **Refresh previews** reads the current files again.

For the browser, use a game source with a prepared preview file. The command
below makes one in your game folder from an Animator checkout with dependencies
installed:

```bash
npm run export:preview -- /path/to/antistatic
```

The command executes the same modules and saves the data as
`app/assets/models/animator-preview.json`. Reopen the folder after exporting.
Use **Preview** to inspect those assets and animations or **Held item** to
attach a prop to the open fighter's grip.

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
npm run build        # Build all: Vite for the renderer, Rolldown for Electron
npm start            # Run Electron app
npm run --silent author -- help  # Inspect, validate and edit game data as JSON
npm run --silent play -- help    # Run a trusted checkout in Training
npm run check:live   # Verify reload and recovery with a disposable copy
npm run check        # Full local validation gate
npm run type-check   # TypeScript validation
npm run lint         # Code quality checks
npm test             # Run the Vitest suite once (test:run is an alias)
npm run test:watch   # Watch tests during interactive development
```

Run `npm run check:game` to check compatibility against the neighboring
Antistatic checkout. This executes selected game modules. Use
`npm run --silent author -- check --strict` for a data-only scan.

Tests use two workers and compact dots, with failure details and final counts.
They run in plain Node. Start a file that needs a DOM with
`// @vitest-environment happy-dom`.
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
[workspace guide](https://github.com/bluehexagons/antistatic/blob/main/docs/development/dependencies.md#related-repositories).
Each worktree needs its own dependencies. With Basaltwater, `basaltw node install`
installs a missing project pin (preparing NVM on demand on CachyOS), and
`basaltw node exec -- npm run check` selects it per command. Ordinary NVM or
compatible system Node works independently of Basaltwater.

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
- Wind zones, simultaneous stage playback and mirrored collision tracks
- Original material slot and procedural surface validation against game assets
- Opt-in move and keyframe sound effects from the local game in Electron
- Knockback + smear gizmos, hurtbubble state colouring, z-depth tint
- Onion-skin, bone-name labels, and a shield overlay
- Engine-compatible terminal-frame playback, omitted-pose interpolation,
  loop / ping-pong, scrubbing, keyframe copy/paste, and a flip-X mirror tool
- Per-keyframe / per-animation property editing for every engine field,
  including array/object values, with schema-aware dropdowns and lint
- Search across moves, callbacks, references, models, stage objects and issues
- Jump from frame data to an active hit or follow links between moves
- Frame-by-frame [Training playtests](docs/authoring.md), regression assertions,
  contact sheets, pinned baselines and grounded pose overlays in Electron
- Move comparisons, hit coverage, event timing and links across entities
- Templates, registry edits and asset checks for new entity variants
- Body field editing with per-field restore, entity cloning, and move renames
  that update local references
- JSONC-preserving edits to bodies, animations and stages
- [Command-line authoring](docs/authoring.md) with JSON output, dry runs,
  validation and revision checks for scripts and agents
- Undo for every edit, including console scripts, and unsaved markers on each
  animation and keyframe
- Electron live sync with external-change detection and reload protection
- Console API (`window.Tools`) for batch operations

## Architecture

- **React** for UI components and state management
- **SVG** for the stage and timeline-thumbnail rendering
- **TypeScript** for type safety
- **Electron** (with browser/File System Access and upload fallbacks) for file access

The character and stage viewports use Three.js for project meshes and SVG for
editing hitboxes, collision, and scene handles. See
[`docs/codebase-sync.md`](docs/codebase-sync.md) for the current parity audit and
preview limits.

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

// Save moves and any pending body edits. Resolves to false on failure.
await window.Tools.save();
```

See `AGENTS.md` for detailed architecture and development guidance.
