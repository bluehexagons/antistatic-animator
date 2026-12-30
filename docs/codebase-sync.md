# Codebase Sync

## Current baseline

Checked 2026-12-26 against:

- Antistatic repository: `07c45d8ce` (`main`, package `0.11.0`)
- Easing dependency: `v0.6.0` (the immutable version used by both packages)
- Reference paths: `../antistatic/app/src/game/animation.ts`,
  `../antistatic/app/src/game/bubbles.ts`, `../antistatic/app/src/game/stage.ts`,
  and `../antistatic/docs/schemas/stage.schema.json`

The Animator maintains Antistatic's schema-v2 stage authoring contract.
`npm run check:game` compares the two repositories:

- **File format and preview rules.** Enum values, flags, handler fields,
  presence-based fields, Sakurai angles and the stage schema are checked
  against the checkout. Handler references in fighter files are checked
  against the game's registrations.
- **Fighter previews.** It steps the game's own animation code through every
  animation of every fighter, facing right in the air. Bones, radii, hitbubble
  counts, positions and trails must match the animator's on every frame.
  Ground previews also run against the game on flat support and a sloped
  edge with reversed facing.
- **Game files.** Every fighter and stage passes the animator's checks, and saving
  it unchanged gives the same bytes.

## Parity Implemented

- Character playback treats the final keyframe as a terminal destination and
  excludes its duration from the playable timeline.
- Pose preview resolves omitted poses and interpolates across intervening
  keyframes using the runtime sample offset and easing.
- The game places a held or thrown opponent at the last point of the pose. While
  an animation has `interact`, that point is labelled `held`, can be dragged, and
  is asked for when a pose only has the bones' points.
- Hitbubbles use the pose's axes, so a positive `y` is above the bone. Their
  active windows, continuations and `next` copies match the game's without
  changing source data. A continuation lasts its whole keyframe.
- A hitbubble's trail starts where it was one frame earlier. The authored `smear`
  applies on a keyframe's first frame, and on the animation's second.
- Radii are drawn at the size the game gives them, using `skeletonScale` and
  `bubbleScale`. The shield uses its own position and size rules.
- Poses with different numbers of points tween the points they share.
- Model transforms use the same frame offset as poses, and honour `interpolate`.
- The knockback arrow of a `sakurai` hit shows the ground and air angles for its
  damage. A hitbubble's color comes from `color`, `effect` or its type.
- The game applies some flags, such as `interpolate`, whenever they exist, even as
  `false`. Unchecking one removes it, and the linter reports any set to `false`.
- The linter checks the animations a fighter's fields name, and follow targets,
  which must be bones.
- Mirroring an animation swaps `footTransforms` between the feet.
- Easing choices come from the same named-curve registry as the engine.
- Stage collision tracks move linked visual models with the collision segment,
  keeping their authored offset from it.
- The stage viewport uses the game's world units with Y down. Collision, camera
  anchors, spawns and blast bounds are multiplied by `scaleX`/`scaleY`; lights,
  fog, particles and collision-track keyframes already use world units; model
  positions use world units with Y up. Copies the game adds to a symmetric stage
  are drawn dashed.
- Blast bounds are drawn where the game resolves them, after `blastZone`
  collision widens the authored values.
- Stage animation target IDs are encoded without assuming IDs cannot contain
  colons; negative-speed playback starts from the final frame.
- Failed saves no longer update the in-memory library cache.
- Electron source files can be watched for external edits, and live sync can
  debounce-save animator edits for Antistatic's existing debug watcher.
- Collision inspection supports friction overrides and damage/launch or
  instant-KO hazards using the game's existing schema and simulation units.
- Stage saves patch changed nested fields without rewriting the entire scene,
  preserving comments on unrelated fields and stable-ID entries.

## Emission-linked point lights

Point lights can use `emissionSource: { model, materialSlot, localPosition? }` to
follow an emissive model. `model` is its scene ID; `materialSlot` is the original
mesh material slot name, including `PrimitiveDefault` for a primitive, rather
than the name of a replacement material. The optional `localPosition` defaults
to `[0, 0, 0]` and uses exact mesh coordinates transformed by `model.transform`,
without an additional Y/Z conversion. The game derives color from the source
material and multiplies its emission strength by the authored light `intensity`.
`range` and `sourceRadius` remain world units, independent of model scale.
Linked lights forbid top-level `position` and `color`.

The inspector preserves and edits the source object as JSON. Adding a source to
a standalone light clears its world position and color. Model renames update
source references; deleting a source model also deletes its linked lights.
Validation checks model IDs and the known primitive slot. Sparse
`materialSlots`/`paletteSlots` overrides do not describe a complete mesh slot
inventory. The game validates those assets.

Linked lights remain selectable in the sidebar. A loaded mesh lets the 3D
preview evaluate the material slot and transform the light with the model.
The viewport can move the local offset of static models with known bounds.

## Known Gaps

- The viewport reads meshes and material values from the selected game
  directory. The preview uses imported material colors and approximates
  lighting, transparency and attached meshes. Fighter palette scripts,
  procedural surfaces, shadows, fog volumes, particles, and animated game
  effects need the game's renderer. Live updates support that workflow.
- Item and NPC data can be imported in Electron from the selected copy of the
  game. The browser reads a prepared preview file in that copy. The importer
  captures NPC meshes in place and records the game's generated item moves.
  Held items use the selected fighter's grip point and the item's model grip.
- Electron can audition the first local variant of gameplay sound effects.
  Only the game mixes the full set of cues and conditional hit sounds.
- Runtime handler functions are evaluated by the game. The editor suggests the
  names already used in each handler field of the open animation file and
  accepts new names as text.
- Ground preview isolates one move on a fixed support. Playtest runs the game
  with actual stage geometry, movement, grabs and callbacks.
- Live stage previews update visuals only. Collision, hazards and wind need a
  game restart; see [live updates](live-updates.md).
- Scene playback samples autoplay tracks together and uses a repeatable
  editor take for random starts. Use Playtest for the actual random stream.
  Symmetric copies remain static until you generate explicit tracks with
  **Mirror motion**. Rotation tracks still require explicit, unscaled geometry.
- Material checks depend on the selected project's mesh and MTL files.
  Standalone JSON uploads can only validate schema and authored references.
  The game's stage validator covers the full asset pipeline.
- JSONC saves preserve untouched document structure. Adding, removing, or
  reordering array entries can still rewrite comments inside that array;
  character saves can rewrite comments inside a changed animation.

## Maintenance

When Antistatic changes animation or stage authoring data:

1. Use the neighboring game checkout as the reference. Run `npm run check:game`
   or pass another checkout with `npm run check:game -- /path/to/antistatic`.
2. Load game content from the user's installation or checkout. Use original
   fixtures for tests and demos. Keep game data, assets and generated extracts
   out of the animator repository and its builds.
3. Add a focused test for each changed runtime rule and update this document's
   baseline and date.
4. Run `npm run check`.

The checked-in stage types and JSON Schema describe the authoring format and
are shared with the maintainer's permission under MIT (see
[`src/stage/LICENSE.md`](../src/stage/LICENSE.md)). The model transform helper
adapts the game's MIT-licensed `app/src/game/hurtbubble-model-transforms.ts`
for the editor. The rest of the Animator uses Apache 2.0. The web and Electron
builds include these terms in `LICENSE.shared.md` and `LICENSE`, alongside
Vite's `licenses.md` and Easing's separate `NOTICE.easing.txt`.
