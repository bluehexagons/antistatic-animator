import { isStageRotationTrack } from './types';
import type { CameraState } from '../animator/context/AnimatorContext';
import type { StageCollision, StageDocument, StageModel, Vec2, Vec3 } from './types';

/*
 * The viewport draws in the game's world units, with Y pointing down. Lights, fog
 * and particles are authored that way. Collision, camera anchors, spawns and blast
 * bounds use stage units, which the game multiplies by scaleX and scaleY. Models
 * use world units with Y pointing up.
 */

export interface StageWorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const includePoint = (bounds: StageWorldBounds, point: Vec2) => {
  bounds.minX = Math.min(bounds.minX, point[0]);
  bounds.minY = Math.min(bounds.minY, point[1]);
  bounds.maxX = Math.max(bounds.maxX, point[0]);
  bounds.maxY = Math.max(bounds.maxY, point[1]);
};

/** World size of one stage unit on each axis. Either can be negative. */
export const stageUnits = (stage: StageDocument): Vec2 => [stage.scaleX || 1, stage.scaleY || 1];

export const stagePointToWorld = (stage: StageDocument, [x, y]: Vec2): Vec2 => {
  const [unitX, unitY] = stageUnits(stage);
  return [x * unitX, y * unitY];
};

export const modelPositionToWorld = ([x, y, z]: Vec3): Vec3 => [x, 0 - y, z];

/** Approximate half-extents. Imported meshes have no bounds here, so they get a small box. */
export const modelHalfExtents = (model: StageModel): Vec3 =>
  (model.size ?? model.scale ?? [25, 25, 25]).map(Math.abs) as Vec3;

/** The copy the game makes of a segment on the other side of a symmetric stage, in stage units. */
export const mirroredCollision = (
  stage: StageDocument,
  { from, to, flags }: StageCollision
): { from: Vec2; to: Vec2 } | undefined => {
  const { pivot } = stage;
  if (pivot === undefined) return undefined;
  if (!flags.includes('symmetric') && (!stage.symmetric || flags.includes('asymmetric')))
    return undefined;
  const oneSided = (from[0] <= pivot && to[0] <= pivot) || (from[0] >= pivot && to[0] >= pivot);
  return oneSided
    ? { from: [2 * pivot - to[0], to[1]], to: [2 * pivot - from[0], from[1]] }
    : undefined;
};

export const stageWorldBounds = (stage: StageDocument): StageWorldBounds => {
  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };

  for (const zone of stage.scene.windZones ?? []) {
    includePoint(bounds, stagePointToWorld(stage, zone.from));
    includePoint(bounds, stagePointToWorld(stage, zone.to));
  }
  for (const collision of stage.scene.collision ?? []) {
    for (const segment of [collision, mirroredCollision(stage, collision)]) {
      if (!segment) continue;
      includePoint(bounds, stagePointToWorld(stage, segment.from));
      includePoint(bounds, stagePointToWorld(stage, segment.to));
    }
  }
  for (const point of [...stage.anchors, ...stage.entrances, ...stage.spawns]) {
    includePoint(bounds, stagePointToWorld(stage, [point.x, point.y]));
  }
  for (const animation of stage.scene.animations ?? []) {
    for (const track of animation.tracks) {
      if (track.target.kind !== 'collision') continue;
      if (isStageRotationTrack(track)) {
        const target = stage.scene.collision?.find(
          (face) => face.id.trim() === track.target.id.trim()
        );
        const faces =
          stage.scene.collision?.filter(
            (face) =>
              face === target || (target?.model && face.model?.trim() === target.model.trim())
          ) ?? [];
        const radius = Math.max(
          0,
          ...faces
            .flatMap((face) => [face.from, face.to])
            .map((point) => Math.hypot(point[0] - track.pivot[0], point[1] - track.pivot[1]))
        );
        for (const key of track.keyframes) {
          const x = track.pivot[0] + (key.offset?.[0] ?? 0),
            y = track.pivot[1] + (key.offset?.[1] ?? 0);
          includePoint(bounds, [x - radius, y - radius]);
          includePoint(bounds, [x + radius, y + radius]);
        }
        continue;
      }
      const collision = stage.scene.collision?.find(
        (item) => item.id.trim() === track.target.id.trim()
      );
      const offset: Vec2 = collision
        ? stagePointToWorld(stage, [
            collision.to[0] - collision.from[0],
            collision.to[1] - collision.from[1],
          ])
        : [0, 0];
      for (const keyframe of track.keyframes) {
        const point = keyframe.position as Vec2;
        includePoint(bounds, point);
        includePoint(bounds, [point[0] + offset[0], point[1] + offset[1]]);
      }
    }
  }

  if (!Number.isFinite(bounds.minX)) {
    for (const model of stage.scene.models ?? []) {
      const position = modelPositionToWorld(model.position ?? [0, 0, 0]);
      const size = modelHalfExtents(model);
      includePoint(bounds, [position[0] - size[0], position[1] - size[1]]);
      includePoint(bounds, [position[0] + size[0], position[1] + size[1]]);
    }
  }
  if (!Number.isFinite(bounds.minX)) {
    return { minX: -100, minY: -75, maxX: 100, maxY: 75 };
  }
  return bounds;
};

export const cameraForStageBounds = (
  bounds: StageWorldBounds,
  width: number,
  height: number
): CameraState => {
  const safeWidth = Math.max(width, 1);
  const safeHeight = Math.max(height, 1);
  const spanX = Math.max(50, bounds.maxX - bounds.minX);
  const spanY = Math.max(50, bounds.maxY - bounds.minY);
  const scale = Math.min(
    8,
    Math.max(0.05, Math.min((safeWidth * 0.78) / spanX, (safeHeight * 0.72) / spanY))
  );
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    x: (-2 * centerX * scale) / safeWidth,
    y: (-2 * centerY * scale) / safeHeight,
    scale,
  };
};
