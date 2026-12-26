import { mirroredCollision, stageUnits } from './view';
import type { StageCollisionFlag, StageDocument, StageAnimationTrack } from './types';
import { isStageRotationTrack, isStageMaterialTrack } from './types';

const flips: Partial<Record<StageCollisionFlag, StageCollisionFlag>> = {
  left: 'right',
  right: 'left',
  leftGrabbable: 'rightGrabbable',
  rightGrabbable: 'leftGrabbable',
};

/** Replace a static generated copy with a second authored segment and motion track. */
export function mirrorMotion(stage: StageDocument, track: StageAnimationTrack) {
  if (
    isStageRotationTrack(track) ||
    isStageMaterialTrack(track) ||
    track.target.kind !== 'collision'
  )
    return;
  const collision = stage.scene.collision?.find((c) => c.id.trim() === track.target.id.trim());
  if (!collision || collision.model) return;
  const positions = mirroredCollision(stage, collision);
  if (!positions) return;
  const id = collision.id.trim() + (collision.from[0] <= stage.pivot! ? '-right' : '-left');
  if (stage.scene.collision!.some((c) => c.id.trim() === id)) return;
  const [sx, sy] = stageUnits(stage);
  const dx = (collision.to[0] - collision.from[0]) * sx;
  const dy = (collision.to[1] - collision.from[1]) * sy;
  const pivot = stage.pivot! * sx;
  return () => {
    collision.flags = collision.flags.filter((f) => f !== 'symmetric' && f !== 'asymmetric');
    collision.flags.push('asymmetric');
    const copy = {
      ...structuredClone(collision),
      id,
      ...positions,
      flags: collision.flags.map((f) => flips[f] ?? f),
    };
    if (copy.hazard && 'angle' in copy.hazard && copy.hazard.angle !== undefined)
      copy.hazard.angle = (540 - copy.hazard.angle) % 360;
    stage.scene.collision!.splice(stage.scene.collision!.indexOf(collision) + 1, 0, copy);
    // The generated copy is shared by all animations that move the source.
    for (const animation of stage.scene.animations ?? []) {
      for (const original of animation.tracks.slice()) {
        if (
          isStageMaterialTrack(original) ||
          isStageRotationTrack(original) ||
          original.target.kind !== 'collision' ||
          original.target.id.trim() !== collision.id.trim()
        )
          continue;
        const paired = structuredClone(original);
        paired.target.id = id;
        for (const key of paired.keyframes)
          key.position = [2 * pivot - key.position[0] - dx, key.position[1] + dy];
        animation.tracks.push(paired);
      }
    }
  };
}
