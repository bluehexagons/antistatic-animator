# Live Updates

Use the editor's 3D preview while authoring and live updates to check the same
edits with Antistatic's renderer and gameplay. The animator writes the same
character and stage files that Antistatic loads.
The game can replace live character entities or preview stage visuals when
those files change.

## Setup

1. Run Antistatic from a development checkout.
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
- Writes made by another tool are detected by the Electron backend. The
  animator shows **Reload changed** instead of silently replacing the editor's
  in-memory work. Live autosave pauses until the changed source is reloaded.
- Reloading while dirty asks for confirmation because it discards local edits.
  It keeps the open animation, keyframe or stage object where it still exists.
- Selecting another Electron project changes native filesystem authorization only
  after discard confirmation. A failed switch restores the previous project's root.
- Browser folder saves compare the original file again after staging content and
  abort on a conflict or read failure. This detects edits during asynchronous
  writing; the File System Access API does not offer an atomic compare-and-swap
  against edits arriving during the final close.
- Stage preview runs only in offline Training with Live Reload enabled. It
  replaces visual models, emission animation and lighting; collision, hazards,
  wind and gameplay state keep their loaded values. Restart the game to load
  gameplay edits. Disabling Live Reload or leaving Training restores the loaded
  visuals. Malformed or oversized saves keep the last valid preview.

## Implementation

- `src/storage/electron.ts` watches source directories through the preload
  bridge, so atomic same-directory replacements remain observable.
- `src/storage/library.ts` debounces backend events and filters out writes that
  already match the library cache.
- `src/app/App.tsx` schedules live saves and guards external replacements.
- Antistatic's `app/src/utils/utils.ts` owns the `WatchedFile` path and
  `app/src/engine.ts` reloads and replaces matching entities when Live Reload
  is enabled. `app/src/game/stage-visual-preview.ts` watches and validates the
  current stage file, then publishes an isolated visual projection.

The live-update contract is filesystem-based and deliberately has no network
protocol. That keeps the editor useful with a normal local checkout and avoids
adding a development-only socket to the shipped game.
