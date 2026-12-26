# Authoring game data with the Animator

Use the Node version in `.nvmrc` and run `npm ci` from this checkout. Open the
game folder in the Animator or use the commands below from the Animator root.
The command line defaults to `../antistatic`. Pass `--game /path/to/checkout`
for a different project. Point at the game root containing
`app/characters/data` and/or `app/assets/stages`.

Use [Adventure](adventure.md) in the desktop editor to place encounters,
create fighter variants, connect campaign checkpoints and test abilities.
The same guide covers the data-only `author adventure` and offline
`play encounter` commands.

## Find the owner of a behavior

Press **Ctrl/Cmd+K** or click **Find in project**. Type a callback, move, entity,
bone model or scene object ID. Every space-separated term must match the same
result. Filter by kind or switch to **Issues**. Arrow keys and Enter open a result.
Esc closes the dialog. Search includes unsaved edits in open documents.
Opening a different file can discard edits after confirmation.

The same index works in a terminal without starting Electron or running game
code. Each command prints a single JSON object. Use `--silent` to suppress npm
banners. Errors return a nonzero exit status and `ok: false`. Read `problems`
for file, move, field and keyframe diagnostics, or `error` for a command failure.

```sh
npm run --silent author -- help
npm run --silent author -- list --kind npc
npm run --silent author -- find fireShot
npm run --silent author -- find PingerPulse
npm run --silent author -- inspect Pinger attack
npm run --silent author -- frame Rock thrown 1
npm run --silent author -- list --kind stage
npm run --silent author -- inspect stages/boombox
npm run --silent author -- check --strict
```

Use a body's name, filename or file stem. Stages use `stages/<stem>`.
`inspect ENTITY` includes body data, required moves and summaries. Adding a move
name returns its authored data, callbacks, incoming and outgoing references,
timing and hit windows. `list`, `find` and `inspect` can still return useful
results for a project with issues. Use `check` as the validation gate.
`check ENTITY` and `check stages/NAME` scope diagnostics to that target.
Warnings fail the gate with `--strict`.

### Read frame data

The timeline, **Frame data** panel and `frame` command count playable frames
from **1**. Click a hit range to jump to its first active frame. The end pose
is a destination and contributes no frames. Windup counts frames before the
first hit, recovery counts through the last playable frame after the last
hit, and interruptibility from `iasa` is shown separately.

The timeline keeps at least two poses. Moving a zero-duration destination
into the playable part of a move gives it one frame. If removing or moving
a keyframe breaks a repeated pose, the editor fills in the pose it used.

The display numbers keyframes from 1. JSON indices, the `keyframe` and `tick`
fields in command output, and JSON Pointer paths start at **0**. A keyframe
of `-1` means a move-level or document-level result. The sample includes
an interpolated pose and active hit centers, scaled radii and trails in pose
coordinates with Y up. Continuations and generated `next` hits are included.
Conditional hits describe potential windows. Runtime callbacks, movement,
collisions and controller decisions still require in-game testing.

## Edit, review and save

Open **Body** to filter existing numeric, text and checkbox values, including
nested values. **Changed fields only** compares against the last save. Use
the reset arrow on one value or undo the whole edit. Identity, rig structure
and behavior kinds stay out of this form. Use **Move** to edit a selected
animation. Follow **From** and **To** links to navigate local references.
Click a keyframe in the issues list to inspect the source.

A rename updates known local references, including self-loops, redirect
destinations, the default animation and item grip poses, in one undo step.
Controller request names, opponent moves, callback strings and other entities
are outside its scope. Review references in game code separately. Use
`inspect ENTITY` to see protected moves. These include `idle` on fighters
without a default animation and `idle`, `airborne` and `crouched` for fighter
item grips. Check references before deleting other moves.

Use `<lowercase-name>.json` and `<lowercase-name>_anim.json` in the game.
Stages also need the `.json` extension. Both loaders accept comments inside
the files. The editor and CLI can edit standalone `.jsonc` files, but
`check --strict` flags filenames the game skips. Resolve duplicate names,
competing files and parse errors on disk and reload.

For projectiles, `projectileKind`
distinguishes a `shot` fired by a move from a `burst` used by a trap or bomb.
The CLI checks the opening hit on bursts. Older pairs without this field
still open, but require a game check to distinguish the two roles.

**Clone entity** copies a saved file pair into two new files. Upload sources
download both files. A clone still needs registration in the game. Review
display names, models, callback implementations, spawned entities and
game-specific behavior. Some item actions have dedicated templates in game
code and need changes there before another item can use them.

### Trace a move and its dependencies

Expand **Move analysis** to compare timing and reach with a second move.
Click an event to jump to it. Defense windows, hit callbacks and timed
effects use the same one-based frame numbers as the timeline. Conditional
events show when they can run. The overlay combines hit paths at a fixed
origin, with the comparison in blue. Select **Linked entities** in Body
or the move inspector to follow a spawn or find the move that creates it.
Save first when changing entities.

In Electron, choose **Ground preview**, set a slope, right edge and facing
and click **Preview ground**. This runs the trusted checkout's grounded pose
solver on the open edit. Green shows the solved rig and gold shows hits.
Refresh after editing. For conditional hits, stage movement, attached items
and throw trajectories use Playtest on the saved files.

```sh
npm run --silent author -- analyze Silicon jab
npm run --silent author -- references PingerPulse
npm run --silent author -- audit
```

### Create and register a variant

In **Body → Clone entity**, pick a saved template of the desired kind.
The editor supplies missing required poses and validates the pair. Replace
placeholder poses before playtesting. The CLI clone copies the files as-is.

```sh
npm run --silent author -- clone Rock PracticeRock
# Review and apply the clone before previewing registration.
npm run --silent author -- register PracticeRock Rock
# Review and apply registration before auditing.
npm run --silent author -- audit PracticeRock
```

Use the guarded write procedure below for both steps. Only `register`
changes TypeScript. It parses the selected registry declarations, reuses
template visuals and hooks, and increments item rules for nonfighters.
Fighter variants share the original character module and handler table.
Choose the original fighter as the template. Review the entire diff.
Registration requires the game's lowercase `.json` filenames and static
registry entries. Resolve conflicting menu or appearance entries first.
`audit` checks roster declarations, model names, menu icons, NPC looks and
installed item/NPC translation keys. It cannot verify custom callbacks.
Give distinct content its own labels and assets in the sister projects.
Build the game, run `npm run check:game` here and test the new entity in
Training before committing.

### Use a guarded command-line edit

All mutations preview by default. Read `changes`, `summary`, `problems` and
`revision`. Pass the preview's `revision` as `--expect` with **the same
arguments** and `--write` to apply it. The revision covers the exact source
pair or stage, including comments. A stale revision, failed test or validation
error stops the edit. A no-op has `written: false`. After writing, inspect the
diff in the game checkout.

```sh
edit='[{"op":"replace","path":"/thrown/keyframes/0/hitbubbles/0/damage","value":12}]'
npm run --silent author -- patch Rock moves "$edit" --strict
# After reviewing the preview, set REVISION to its revision string.
npm run --silent author -- patch Rock moves "$edit" --strict --expect "${REVISION:?}" --write
npm run --silent author -- check Rock --strict
```

For related edits, `batch` accepts an ordered array of objects with
`target` (entity name or stage path such as `stages/NAME` or `stages/NAME.jsonc`), `field` (`body`, `moves`,
`stage`) and `patch` (the same operation array as above). Use
`npm run --silent author -- batch - --strict < edits.json`. The editor
validates the combined result. Both batch and registration bind the
revision to the project and proposed edits. File writes attempt rollback on
failure. Pause live reload across multi-file changes, since a watcher can
observe intermediate files.

More dry runs, including a patch from standard input

```sh
printf '%s\n' '[{"op":"replace","path":"/width","value":10}]' |
  npm run --silent author -- patch Rock body -
npm run --silent author -- patch stages/boombox stage '[{"op":"replace","path":"/order","value":4}]'
npm run --silent author -- clone Rock PracticeStone
npm run --silent author -- rename Carbon jab practiceJab
```

- `patch` takes an ordered array of JSON Patch operations. It supports
  `test`, `replace`, `add` and `remove` with non-root JSON Pointer paths.
  Escape a literal slash as `~1` and a tilde as `~0`. Use `/-` to append.
  Parents must exist. A test can assert the old value before changing it.
- Body patches preserve `name`, `type`, `projectileKind`, `npc` and `category`. Move paths start
  with the move name. Use `rename` for reference updates.
- Cloning requires a new ASCII identifier starting with a letter. Letters,
  digits and underscores are allowed. The suffix `_anim` is reserved.
- Files are edited as JSONC. Scalar edits preserve nearby comments. Replacing
  or resizing an array can rewrite that array. The CLI reads regular files
  in the game data directories and refuses linked data paths. Writes are
  guarded per file. A pair spans two filesystem operations, so check both
  files after an interrupted save.

## Validate the result

Run `npm run --silent author -- check --strict` against the full project to
check pairs, animations, item and NPC fields, spawn targets and stage data.
A partial import can report missing dependencies. For a trusted game
checkout, also run `npm run check:game` to execute the game compatibility
checks, including handler registration and preview comparisons. Complete
the relevant gameplay tests in the game checkout for changed behavior.

## Preview sound effects

Open the game checkout in Electron and expand **Sound effects** in the move
inspector. Pick a cue and **Listen** before using **Assign** on the selected
keyframe or move start. **Clear** removes the assigned field. Turn on
**Sound** in the preview bar to hear cues during forward playback. The
editor previews the first local gameplay effect in each eligible entry of
`app/assets/audio/sfx.jsonc` at reduced gain. The game handles mixing,
alternate takes, hit-dependent cues and callbacks. Changing sources turns
playback off.

## Test a stage

- In **Stages**, select **wind zone** and **Add**. Drag the outline or a
  corner. The arrow shows direction. Edit strength with the two **wind**
  values. Stage scale changes bounds and can flip direction. Negative Y
  lifts airborne characters. Overlapping zones add.
- Choose **Scene playback** on stages with autoplay tracks. Scrub, play,
  restart or shuffle random starts. A take is repeatable in the editor.
  Use Training to see the game's random stream and resolved physics.
- Generated symmetric segments are static in the game. For a position
  track on an unlinked segment, **Mirror motion** makes the second side
  explicit and mirrors every position track on the source. Both sides can
  then be edited independently. Check grabbable edges and launch angles.
- A project with model assets checks original source slots, overrides,
  linked lights, animated materials and translucent procedural finishes.
  Fix issues before saving. Reopen the project after replacing asset files.
  Run the game's `npm run check:stages` for the complete asset check.
- Save and run **Playtest** with **Show collision** enabled. Inspect the
  **Collision** list for floor indices and hazards. Pick **Start on segment**
  in test conditions to retest at the midpoint. Override Start X for a ledge
  or use Start height to drop onto a hazard. Check both players' damage.
  The game reports up to 256 segments. Larger lists are marked truncated.
- Choose **Capture start, middle and end** for the game's effects, lighting,
  palette and material rendering. Pin the first run as a baseline, change
  one property, save and rerun. Select a capture frame for both images.

## Run a reproducible playtest

Use a trusted **source checkout** with game dependencies and native prerequisites.
Open a saved move, body or stage in Electron and choose **Playtest**. Choose
the stage, facing, target and spacing. **Run test** uses the real Training
worker. **Pin baseline**, edit, save and rerun to compare. **Repeat on save**
works while the panel is hidden for the same selection. It resets when you
change selection. Rebuild the game after TypeScript or native edits. The
panel reuses prepared game output and builds it when missing.

Pin the baseline before editing. The left and right traces share a camera
so you can compare position and reach directly. Use equal run lengths to
count changed frames. After changing a file or test condition, run the test
again before pinning or recording assertions.

Drag the frame slider to inspect ground-adjusted limbs, active hits, motion
and the opponent's launch. The first frame follows one simulation step.
Choose **Start holding the opponent** for a throw, or **Equip** for a prop.
Use a top segment's zero-based index from Agent Play's inspect-world and
set Start X to check a slope or edge. The default floor is the longest top.
Supply up to 12 comma-separated frames for in-game screenshots. Stage tests
start a fresh worker so saved collision, hazard and wind changes take effect.

Use **Scenario JSON** → **Record assertions** to copy the observed test
into a JSON file. **Load setup** accepts the same JSON. For example

```json
{"fighter":"Silicon","opponent":"Carbon","stage":"Plane","frames":12,
 "setup":{"entity":"Silicon","move":"jab","face":-1},
 "expect":{"damage":2,"firstHit":5,"active":[5]}}
```

The separate play CLI executes the selected game's code. Use trusted
checkouts for both paths. Give a JSON filename or `-` for stdin.

```sh
npm run --silent play -- scenario jab.json --game ../antistatic
npm run --silent play -- assert jab.json
npm run --silent play -- compare jab.json --against /path/to/baseline
npm run --silent play -- compare jab.json --against /path/to/baseline --out local-artifacts/pair
npm run --silent play -- capture jab.json --out local-artifacts/jab-take
```

Runs start with a fixed seed and fresh profile. The CLI prepares the game
unless you pass `--no-compile`. Use 1–300 frames. `scenario` returns every
sample. `assert` requires expectations. All modes fail on unmet expectations.
Damage is the final player-two damage minus starting damage, firstHit the first
frame above starting damage or null, active the subject's hit frames and
spawned the unique other non-player names in first-seen order. Compare
reports all frames with different poses, motion, hits or entity state.
Set `geometry` to true to include moving collision and hazard flags.
Capture creates a new directory with PNGs, an SVG contact sheet and run
JSON. Set `captures` to an array of frame numbers to select specific shots.
Compare with `--out` saves paired evidence and reports which PNGs differ
byte for byte. Use the same renderer and graphics settings. Differences are
reported for review. Unmet assertions make the process exit with an error.

For an integration check after building the game, run
`npm run check:live -- ../antistatic`. It copies the game into a temporary
directory, exercises guarded writes, reload, save-slot invalidation, rejection
and repair in Training, then removes the copy.
