# Live Updates

Use the editor's 3D preview while authoring and live updates to check the same
edits with Antistatic's renderer and gameplay. The animator writes the same
character and stage files that Antistatic loads.
The game can update live entities in place or preview stage visuals when
those files change.

## Setup

1. Launch the source game from **Game tools** for reload status in Electron.
   The notice reports the target, outcome, frame, reason and any cleared
   Training slot. Independently launched games log to their own console.
2. In Antistatic, enable **Settings → Tools → Live Reload**. This checks for
   character files changed while Live Reload was off.
3. Open that Antistatic checkout as the animator's **Local** source.
4. Enable **Live sync** in the animator toolbar.
5. Enter Training in Antistatic. Edit a fighter, item, NPC or projectile and
   pause briefly for the save. Even in frozen Training, the reloaded move's
   opening pose appears before you step the game. For stage previews, edit the
   active stage's visuals and keep its name and order unchanged.

Live sync is intentionally available only for the Electron local source. The
browser File System Access and upload backends cannot reliably identify the
running game's data directory.

## Safety

- Live sync writes every changed document after edits pause; **Save** remains
  available for an explicit write.
- Invalid stages, invalid body fields and new move or reference errors
  pause Live sync. Review **Body** or **Find in project** → **Issues** before
  saving. A partial import can already have missing dependencies.
- The editor checks both files of a pair before writing either, even for
  a move-only edit. A rename that updates the body writes moves first.
  If the body write fails, the editor tries to restore the previous moves
  when the file still matches its write. Review both files after an
  interrupted save. See [Authoring game data](authoring.md) for dry runs and
  revision checks when another tool is editing the same project.
- The desktop editor checks for external edits when you open a file and
  while it stays open. If a file changes or disappears, **Reload changed**
  appears and Live autosave pauses. Restore a deleted file before reloading
  if you still need it in the project.
- Reloading while dirty asks for confirmation because it discards local edits.
  It keeps the open animation, keyframe or stage object where it still exists.
- Selecting another Electron project changes native filesystem authorization only
  after discard confirmation. A failed switch restores the previous project's root.
- Browser folder saves compare the original file again after staging content and
  abort on a conflict or read failure. This detects edits during asynchronous
  writing; the File System Access API does not offer an atomic compare-and-swap
  against edits arriving during the final close.
- Antistatic keeps the fighter's controller, damage, motion, shield energy
  and held items. Training clears a saved state if it contains a reloaded
  entity, including a body waiting for reuse. Save a fresh state after editing.
- Stage preview runs only in offline Training with Live Reload enabled. It
  replaces visual models, emission animation and lighting; collision, hazards,
  wind and gameplay state keep their loaded values. Use
  [Playtest](authoring.md#test-a-stage) for a fresh Training run after
  gameplay edits, or restart the running game. Disabling Live Reload or leaving Training restores the loaded
  visuals. Malformed or oversized saves keep the last valid preview.

## Implementation

- `src/storage/electron.ts` watches source directories through the preload
  bridge, so atomic same-directory replacements remain observable.
- `src/storage/library.ts` debounces backend events and filters out writes that
  already match the library cache.
- `src/app/App.tsx` schedules live saves and guards external replacements.
- Antistatic's `app/src/utils/utils.ts` owns the `WatchedFile` path and
  `app/src/engine.ts` queues updates for matching entities when Live Reload
  is enabled. `app/src/game/stage-visual-preview.ts` watches and validates the
  current stage file, then publishes an isolated visual projection.

The live-update contract is filesystem-based and deliberately has no network
protocol. That keeps the editor useful with a normal local checkout and avoids
adding a development-only socket to the shipped game.

Launch the **source** game through **Game tools** to receive applied frame
numbers, Training save-slot invalidation, deferred edits and rejection
reasons. Stage acknowledgements cover visuals only. A pending save is not
confirmation of application. Check that Live Reload is enabled and both
programs have the same checkout open. Reports use the launcher's local
parent/child IPC, with no socket. Independently launched games and packaged
copies do not report back. See [Playtest](authoring.md#run-a-reproducible-playtest)
for repeatable offline runs.
