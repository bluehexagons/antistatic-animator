# Codebase Sync

## Current baseline

Checked 2026-12-24 against:

- Antistatic repository: `7c4ac7e50` (`main`, package `0.11.0`)
- Easing dependency: `v0.5.1` (the immutable version used by both packages)
- Reference paths: `../antistatic/app/src/game/animation.ts`,
  `../antistatic/app/src/game/bubbles.ts`, `../antistatic/app/src/game/stage.ts`,
  and `../antistatic/docs/schemas/stage.schema.json`

The Animator maintains Antistatic's schema-v2 stage authoring contract.
Animation enum names, hurtbubble states, hitbubble types, and hitbubble flag
bits match the current game sources. Recent animation lifecycle and stage
runtime changes do not change these authoring contracts.

## Parity Implemented

- Character playback treats the final keyframe as a terminal destination and
  excludes its duration from the playable timeline.
- Pose preview resolves omitted poses and interpolates across intervening
  keyframes using the runtime sample offset and easing.
- Hitbubble preview converts authored Y coordinates, expands `smear: true`,
  respects active `start` / `end` windows, and previews continuation / `next`
  hitbubbles without changing source data.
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
Validation checks model IDs and the known primitive slot. Imported mesh slot
inventories are not loaded, and sparse `materialSlots`/`paletteSlots` overrides
cannot establish that a source slot is absent; the game validates those assets.

Linked lights remain selectable in the sidebar, but their viewport handles are
hidden and the inspector explains why. The SVG proxy does not evaluate exact
mesh transforms, material emission, or illumination.

## Known Gaps

- The viewport is intentionally an SVG authoring proxy. A 3D renderer is not on
  the project roadmap; in-game feedback should come from live updates instead.
- Audio fields can be edited but audio assets are not discovered or played.
- Runtime handler functions are not executed in the editor. Handler validation
  remains advisory because character-specific handlers are loaded by the game.
- Live stage previews update visuals only. Collision, hazards and wind need a
  game restart; see [live updates](live-updates.md).
- Stage `autoplay`, `randomStart`, and some runtime lighting/material transforms
  are preserved but not fully simulated. The preview does not move the mirrored
  copy of an animated segment on a symmetric stage.
- Stage wind zones remain JSON-authored and preserved; dedicated inspector and
  viewport controls remain future work.
- JSONC saves preserve untouched document structure. Adding, removing, or
  reordering array entries can still rewrite comments inside that array;
  character saves can rewrite comments inside a changed animation.

## Maintenance

When Antistatic changes animation or stage authoring data:

1. Compare the relevant runtime loader and schema files with this repository.
2. Copy only small, clearly separated MIT/Apache-compatible helpers when needed.
3. Add a focused test for each changed runtime rule and update this document's
   baseline and date.
4. Run `npm run type-check`, `npm run lint`, `npm run test:run`, and
   `npm run build`.
