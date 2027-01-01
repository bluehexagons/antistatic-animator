# Author a single-player adventure

Open a current Antistatic source checkout in the desktop Animator. It must
contain `app/assets/adventure.json`, `app/assets/adventure.schema.json`, stages
and character data. Build the game before playtesting. Save pending character
and stage changes first. The adventure workspace reads the selected project's
files and saves its own document.

Choose **Adventure** in the toolbar. Try **Encounters → path**, select Silicon
and **Run right**, enter 44 frames, then click **Playtest path**. A private
game worker runs through the countdown, applies the input and returns an
in-game capture with the result. Use this only with a trusted game checkout.
**Save + test** validates and writes changes before launching. **Retry**
starts a fresh attempt with the same settings and seed. This never advances
your ordinary save.

## Make an encounter

1. Enter a permanent ID and choose **Duplicate** to start with an existing
   battle. **New** starts a survival scenario scored by damage taken, even
   when the selected encounter is a mini-game. Replace the inherited title,
   goal description and HUD label with Fluent message keys. Add translations
   in the game's translation project. The inspector's **Fight → Goal**
   selects the actual win condition.
2. Pick a stage or assemble a level from pieces. Drag markers to position actors, entrances, pickups, targets,
   a friendly NPC or a beacon. Positions are world units with positive Y down.
   Auto markers are suggestions. Drag to pin one or remove **At** to leave
   placement to the game. Stage outlines show initial collision geometry.
3. Mark at least one fighter or NPC for **defeat**. Use **break** with targets,
   **reach** with a beacon, **survive** with a timer, or **protect** with a
   timer and an ally. Add **Player** to set starting equipment, shield energy,
   damage and powers. Each rival has separate level, stocks and behavior.
4. Add a wave, then adjust its delay on the timeline. Each delay is relative
   to the preceding wave at 60 ticks per second. **Left** adds an enemy count
   threshold after the first wave. The timeline shows earliest times.
5. **Scale** expands eligible values to Easy, Normal and Hard. **+ Co-op**
   adds three cells for parties of two or more. An **Enabled** cell of zero
   omits that object. The footer's party and difficulty choose the preview
   and which scaled positions respond to dragging.
6. **Validate** checks the schema, references and all six configurations.
   Save writes by atomic replacement and refuses stale revisions. Reopen to
   read external edits. Undo and redo keep the last 80 edits in this session.
   The stage picker uses playable `.json` stages with nonnegative order.
   Character pairs must have the filenames the game loads and a matching
   registration when the checkout includes the TypeScript registries.
   The desktop validates file structure before opening the inspector. To
   fix a schema error, edit the reported field in the file or preview a
   corrective CLI patch.

## Assemble a level

Duplicate a modular event such as **relay** or **gallery**. Keep exactly one
of **Level** and **Stage** on the encounter. In **Level**, choose a site for
lighting and scenery. **Add to Pieces** adds a solid deck. Choose **Girder**
or **Pier** for solid ground, **Walk** for a drop-through platform, or
**Lift** for a moving one. Choose **Scaffold** for a solid wall with a
grabbable top and a tapered base. Give it 60–168 units of width and 120–480
units of **Height**. Drag the colored edge on the map, then set its
exact left, right and Y coordinates in the inspector. Long decks tile
automatically. One continuous edge keeps the run free of internal ledges.
Choose a **Landmark** for the background. The **Decking** setting on a
walk switches between grating, a suspended rack and a pipe run.

Choose **Bay** to form a corner. Set **Wall** to the closed side and
give the piece at least 164 units of width. **Y** sets the top of the
wall. **Height** (144–480) measures down to the floor. Add **Roof** to
extend the top over the floor by 164 units or more, measured from the
outside of the wall. Keep it within the piece width. Drag either gold
edge to move the room. A walk can meet the inside wall, continue from
the exposed end of the floor or join a roof edge. Check that moving
platforms clear the 56-unit wall and 36-unit roof throughout their travel.

Y is the height at the left edge, increasing downward. Add **Rise** to a
walk, girder or pier to raise the right edge. A negative value makes a
downhill run. Use at most half the width on a walk and a quarter on a solid
deck. Walks can meet at a shared endpoint to form a continuous climbing or
descending path. The map follows the grade and outlines solid undersides.

Give lifts **Travel** with an X and Y offset and the duration of one leg in
ticks. The dashed outline marks the far end. Leave the entire path clear.
Use four entrances with fixed surfaces below them. Set a grounded pad's Y to
the flat supporting surface. Check every difficulty and try the jump in game.

## Make a mini-game

Duplicate **burst**, **gallery**, **pads** or **path** in a checkout with
mini-game support. Set **Kind** to **minigame** to list it under **Arcade →
Mini-Games**. Keep it out of the chapter. Choose **Time** for scoring and set
a time limit in ticks. Solo times are stored separately for each fighter.

- Choose **break** for destructible targets. **route** offers **+ Ring** for
  contact anywhere on the fighter and **+ Pad** for grounded feet. Drag pads
  onto collision surfaces. The gold bar shows the landing span.
- Set **Round** on each target. All markers in a round appear together.
  Omitted numbers default to 1. The next nonempty group appears when the
  last marker clears. Give every ring a different number for a race.
- Use **Preview round** to isolate a group. The map keeps the same scale,
  shows glide offsets as dashed lines and adds new markers to that group.
  The number after T, Ring or Pad identifies its position in the full list.
  Switch difficulty and party size to check for gaps and unreachable jumps.
  Playtest always starts at the first active round.

For a sport, use **Level**. The game mounts boards, the net or a runway
according to the event. Keep the deck clear and set it from −220 to 220 at
Y = 0. Egg Training can use a wider deck and **Walk** shelves above it.
New drops allow reaction time above the highest shelf under the egg.

## Build a puzzle or a rematch

Use **Adventure → Encounters** with a game checkout that includes these fields.
Start with a duplicate, then try each difficulty and party size before saving.

- In a **break** encounter, set **Shot** on a target to require that projectile.
  Hover over the target marker to see the restriction. Supply a source of the
  shot in every difficulty cell. **Repeat** on the final wave sends it again
  after all wave NPCs leave and its delay runs again. Keep that wave unmarked
  and omit **Left**. Defeat encounters have a fixed enemy count.
- For **repair**, place an **Ally**, set **Time Limit**, and choose a holdable
  item under **Player → Equip**. Set **Repair → Ticks** for the required work.
  The dashed ring shows **Radius** at the ally's starting point. The zone
  follows the ally when knocked away. An idle partner holding the tool advances
  the shared meter. Starting with a consumable cannot work.
- Set a rival's **Character** to **Mirror** to copy the corresponding player
  in roster order. Leave **Variant** empty. Set **Stocks** on an ability to
  the number of lives its user must have left. Use separate abilities for
  each life. The countdown for **After** still starts with the encounter
  or the granting phase.

## Build and test a mini-game

In **Encounters**, select a **New encounter template** from the open game,
enter a unique ID and choose **New**. Change the title, help and label keys
before shipping. Templates copy all difficulty cells. The placement board
shows the chosen lead fighter's markers. Check its warnings for overlapping
starts, shooting lanes through collision, unsupported pads and distant
markers. These are geometric hints. Rehearse the course to verify reach.

Under **Medal goals**, choose the default or the selected solo fighter.
The four percentages decrease for time limits and increase for target points
or distance. Switch difficulty to check the resulting seconds, points or
meters. A rounding tie moves the next goal one tick, point or meter harder.
For a launch, allow 14 ticks between hits and leave at least 80 ticks after
charging. The editor checks both the target and the highest medal against
the maximum flight distance. Use the
game's [event guide](https://github.com/bluehexagons/antistatic/blob/main/docs/engine/challenges.md#mini-games)
for scoring rules and examples.

Open **Controller route** and press **Record**. Use WASD for movement,
J to attack, K to jump, L for special and I to shield. The editor records
P1 input at 60 Hz from the moment recording begins. Stop within one minute,
then use **Playtest** to run the sequence from the start signal. **Save
route** exports a rehearsal JSON file. Load it on the matching encounter
to restore the players, difficulty and inputs. Check the route frame count
next to **Playtest**. Changing to a different tab restores the single input
for that tab. **Clear** removes the selected encounter's route. The desktop
accepts solo and pair files. Use the CLI for larger parties.

## Customize fighters

In **Variants**, choose a base, then add just the overrides you need.
The left preview is a reference fighter. The right preview uses the edited
costume, pose, model attachments and finish. Choose a lighting environment,
edit the base color or a numbered slot, fill a gradient, or set four seed
words. **Look → Slots** follows the fighter's palette rule order. Model
sockets use bone names. An omitted **Replace** appends an accessory. Otherwise
the number is the zero-based index of the replaced model.

The WebGL comparison approximates colors and lighting. Use the game capture
to see the exact procedural palette, seeded effects and surface detail.
Assign an existing move to an input slot under **Moves**. Follow the outgoing
transition buttons. The jump estimate uses full jump speed, gravity, terminal
velocity and air speed. It excludes friction, jumps in midair and recovery moves.

Select the variant on a matching rival, or add it under **Player → Variants**.
Only players who pick that base fighter receive the override. At most one
variant per base is allowed there. **Share or paste preset** exposes the
selected variant or ability as JSON. Copy the text, then paste into a new
preset in the destination project. **Check and apply** validates the whole
adventure before changing the draft. Referenced assets and abilities must exist.

## Connect a chapter

Each checkpoint owns one encounter. Create the encounters first. Choose
**Campaign**, select a predecessor, pick the room under **Link encounter**,
enter a new ID, then click **New**. Assigning a checkpoint moves its encounter
from the ordinary challenge list into the chapter.
Set the encounter and the dialogue key for its introduction. **Any of**
links are alternatives. Dashed **All of** links require every selected
checkpoint. Empty lists make an opening room. Assign gear, variants and
abilities to an unlocked room to make a persistent reward.

Click a node to test it directly. Toggle simulated completions to see which
routes open, or inspect an exported version 1 `challenge-results` JSON file.
The simulation never writes that file. In the game, clearing an encounter on
any difficulty saves its checkpoint under the encounter ID. Keep that ID
stable across releases. Renaming an encounter in the inspector updates the
linked checkpoint. Renaming a checkpoint updates both kinds of route links.
Undo restores the ID and its links together. Existing player scores stay
under the original encounter ID. Restart the game after saving an adventure.

## Compose a power

Choose **Abilities**, enter an ID and select **New**. Set the trigger and add
conditions. All conditions must hold. Actions run in list order. Use **After**
for a delay, **Once** for a one-shot event and **Cooldown** for repeated effects.
Shield energy is normalized to 0–1. Hit, hurt and block triggers consume fresh
contacts. A start trigger is evaluated once at its scheduled tick. Assign
abilities to players, variants, rivals or phases. Increasing damage thresholds
advance a marked boss through its phases. Healing never rolls a phase back.
Delays on phase grants and phase conditions start on entry to the phase.
Range checks count hostile NPCs and fighters. Sound actions use gameplay cues
from the selected project. A move condition can narrow a shared ability to
fighters with that move. Each move action must exist on all eligible fighters,
including generated item moves for fighters with a grip.

## Automate edits and completion checks

Run from the Animator checkout. `author` reads the game as data and emits JSON.
It reports the schema and document on inspection. Pass JSON Patch on stdin
to preview a change. Review the edits and supply that preview's revision to
write. Changing the patch or editing the file invalidates the revision.

```sh
npm run --silent author -- adventure --game ../antistatic
npm run --silent author -- adventure - --game ../antistatic < edits.json
npm run --silent author -- adventure - --game ../antistatic --expect "$REVISION" --write < edits.json
```

Use a `test` operation to verify the target ID before changing an array entry.
For example, this patch checks a checkpoint before tuning its time limit.

```json
[
  { "op": "test", "path": "/encounters/6/id", "value": "relay" },
  { "op": "replace", "path": "/encounters/6/fight/timeLimit", "value": 2400 }
]
```

The separate `play` CLI executes the game. The following check fails if the
fighter misses the objective. For repeated tests on a prepared checkout, add
`--no-compile`. Use one to four fighters, `easy`, `normal` or `hard`, and up to
600 input steps. Each step takes 1–3600 frames, optionally a zero-based
controller port and an agent-play input object. The total limit is 216000
frames. A completed objective stops subsequent steps.

```sh
npm run --silent play -- encounter - --game ../antistatic <<'JSON'
{
  "encounter": "relay",
  "players": ["Silicon"],
  "difficulty": "normal",
  "steps": [
    { "frames": 16, "input": { "hmove": 1 } },
    { "frames": 18, "input": { "hmove": 1, "jump": 1 } },
    { "frames": 84, "input": { "hmove": 1 } }
  ],
  "expect": "won"
}
JSON
```

For simultaneous inputs use a step with `frames` and `controllers`, for
example `[{"port":0,"input":{"attack":1}},{"port":1,"input":{"jump":1}}]`.
Use this in place of the single port and input. Give each participant a
different zero-based port. Use booleans or numbers from 0 to 1 for buttons
and numbers from −1 to 1 for axes. The editor and CLI report the first invalid step before
launching a worker. For sports, inspect
`progress.encounter.sport` for ball velocity, position, power, chain,
right-side score and hit totals.

Run a solo rehearsal across the selected checkout's roster with
`npm run --silent play -- matrix route.json --out NEW_DIRECTORY`.
Supply optional `fighters` to select a subset, `routes` to replace steps
by fighter name and `offsets` to vary the opening wait. The wait consists
of consecutive initial steps without `input` or `controllers`. A negative
offset can remove that wait and cannot shorten an action. Results include
clear counts, per-attempt progress and the min, max, mean and population
variance of successful finish times in ticks. The command exits nonzero
on a missed expectation. The default expectation is a win. Each evidence
folder includes a replayable route and transcript. For example, try a
short volley of Blaster shots with three opening timings.

```sh
npm run --silent play -- matrix - --game ../antistatic <<'JSON'
{
  "encounter": "crossfire", "players": ["Silicon"],
  "fighters": ["Silicon", "Iron"], "offsets": [-2, 0, 2],
  "steps": [
    {"frames": 36},
    {"frames": 5, "input": {"attack": 1}}, {"frames": 16},
    {"frames": 5, "input": {"attack": 1}}, {"frames": 16},
    {"frames": 5, "input": {"attack": 1}}, {"frames": 16},
    {"frames": 5, "input": {"attack": 1}}, {"frames": 16},
    {"frames": 5, "input": {"attack": 1}}, {"frames": 16},
    {"frames": 5, "input": {"attack": 1}}, {"frames": 120}
  ]
}
JSON
```

For mini-games with `break` or `route` goals, compare runs using
`progress.encounter.frames` (60 ticks per second). The desktop playtest
shows this same clock. The top-level `frame` includes the countdown.
Under `progress.encounter.course`, `split` is the elapsed time when the
current round opened, or zero in the first round. `perSlot` gives each
original controller ID's target or marker count. A relay also reports
`runner`, the one-based player number on the HUD. Older games may omit
these fields.

Expect `won`, `lost` or `active`. Set `capture` to true for a PNG data URL in
the report. For a retained run, pass `--out NEW_DIRECTORY` to `play encounter`.
The new directory keeps the game's native `transcript.ndjson` and engine logs,
plus `run.json` with the input and outcome even on an assertion mismatch.
With `capture`, look for `battle.png` and its metadata there instead of inline
image data. Use a fresh directory each time and keep these files private.
Use the [game guide](https://github.com/bluehexagons/antistatic/blob/main/docs/engine/challenges.md)
for encounter rules and rollback invariants.
