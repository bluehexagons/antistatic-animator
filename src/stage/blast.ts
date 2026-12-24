import type { StageDocument } from './types';
import { mirroredCollision, stagePointToWorld } from './view';

export interface BlastBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room the game keeps between a `blastZone` segment and each bound. */
const ROOM: BlastBounds = { left: 590, top: 730, right: 590, bottom: 425 };

/** The authored bounds in world units, or null when the stage has none. */
export const authoredBlastBounds = (stage: StageDocument): BlastBounds | null => {
  const { blastLeft, blastTop, blastRight, blastBottom } = stage;
  if (
    blastLeft === undefined ||
    blastTop === undefined ||
    blastRight === undefined ||
    blastBottom === undefined
  )
    return null;
  const [left, top] = stagePointToWorld(stage, [blastLeft, blastTop]);
  const [right, bottom] = stagePointToWorld(stage, [blastRight, blastBottom]);
  return { left, top, right, bottom };
};

/**
 * Where fighters are knocked out, in world units.
 *
 * Authored bounds are only a starting point: the game widens them until every
 * `blastZone` segment has its usual room. Returns null when nothing sets them.
 */
export const resolveBlastBounds = (stage: StageDocument): BlastBounds | null => {
  const authored = authoredBlastBounds(stage);
  const points = (stage.scene.collision ?? [])
    .filter((collision) => collision.flags.includes('blastZone'))
    .flatMap((collision) => [collision, mirroredCollision(stage, collision) ?? collision])
    .map(({ from, to }) => ({
      from: stagePointToWorld(stage, from),
      to: stagePointToWorld(stage, to),
    }));
  if (!authored && points.length === 0) return null;

  const bounds = authored ?? { left: 0, top: 0, right: 0, bottom: 0 };
  for (const { from, to } of points) {
    bounds.left = Math.min(bounds.left, from[0] - ROOM.left);
    bounds.right = Math.max(bounds.right, to[0] + ROOM.right);
    bounds.top = Math.min(bounds.top, from[1] - ROOM.top, to[1] - ROOM.top);
    bounds.bottom = Math.max(bounds.bottom, from[1] + ROOM.bottom, to[1] + ROOM.bottom);
  }
  return bounds;
};
