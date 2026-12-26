# Authoring game data with the Animator

Use the Node version in `.nvmrc` and run `npm ci` from this checkout. Open the
game folder in the Animator or use the commands below from the Animator root.
The command line defaults to `../antistatic`. Pass `--game /path/to/checkout`
for a different project. Point at the game root containing
`app/characters/data` and/or `app/assets/stages`.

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
