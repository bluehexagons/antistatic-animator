/** How a viewport lines its outlines up with the models under them. */

import { vec3, type mat4 } from 'gl-matrix';
import type { ModelPart } from './obj';

export interface ModelView {
  width: number;
  height: number;
  /** Pixels to a unit, and where the origin is on screen. */
  scale: number;
  originX: number;
  originY: number;
  /** Draw depth as the game's camera does. Otherwise everything lines up with its outline. */
  perspective: boolean;
}

/** The game's vertical field of view, in degrees. */
export const fieldOfView = 60;
/** Models closer than this are not drawn. */
export const nearest = (distance: number): number => Math.min(5, distance / 10);

/** Far enough back that the plane fighters stand on keeps its size. */
export const cameraDistance = ({ height, scale }: ModelView): number =>
  height / 2 / scale / Math.tan(((fieldOfView / 2) * Math.PI) / 180);

/** The flat view that things at this depth appear in, or null behind the camera. */
export const viewAt = (view: ModelView, z: number): ModelView | null => {
  if (!view.perspective || z === 0) return view;
  const distance = cameraDistance(view);
  if (z <= nearest(distance) - distance) return null;
  const closer = distance / (distance + z);
  const [middleX, middleY] = [view.width / 2, view.height / 2];
  return {
    ...view,
    scale: view.scale * closer,
    originX: middleX + (view.originX - middleX) * closer,
    originY: middleY + (view.originY - middleY) * closer,
  };
};

const boxes = new WeakMap<ModelPart, vec3[]>();

/** Corners of the box around a model, in its own space. */
const corners = (part: ModelPart): vec3[] => {
  let found = boxes.get(part);
  if (!found) {
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    part.positions.forEach((value, index) => {
      const axis = index % 3;
      low[axis] = Math.min(low[axis], value);
      high[axis] = Math.max(high[axis], value);
    });
    found = [];
    if (part.positions.length > 0) {
      for (const x of [low[0], high[0]])
        for (const y of [low[1], high[1]])
          for (const z of [low[2], high[2]]) found.push(vec3.fromValues(x, y, z));
    }
    boxes.set(part, found);
  }
  return found;
};

/** The rectangle around a placed model on screen, or null when none of it is in front. */
export const screenBounds = (
  view: ModelView,
  part: ModelPart,
  matrix: mat4
): { x: number; y: number; width: number; height: number } | null => {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const corner of corners(part)) {
    const [x, y, z] = vec3.transformMat4(vec3.create(), corner, matrix);
    const at = viewAt(view, z);
    if (!at) continue;
    left = Math.min(left, at.originX + x * at.scale);
    right = Math.max(right, at.originX + x * at.scale);
    top = Math.min(top, at.originY + y * at.scale);
    bottom = Math.max(bottom, at.originY + y * at.scale);
  }
  return left <= right ? { x: left, y: top, width: right - left, height: bottom - top } : null;
};
