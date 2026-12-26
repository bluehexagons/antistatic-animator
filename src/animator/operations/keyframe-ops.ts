/**
 * Keyframe Utility Functions
 *
 * Pure functions for cloning and manipulating keyframe data.
 * State management and UI updates are handled by React components.
 */

import type { Animation, EntityData, Keyframe } from '../types';
import { defaultPose } from './animation-map';
import { interpolatedPose, keyframePose, resolvedPose } from './interpolate';
import { hitbubblesForKeyframe } from '../../app/stage/stage-utils';

/**
 * Recursive deep clone for plain JSON authoring data (arrays, objects,
 * primitives). Keyframes never hold class instances or functions in the
 * editor, so this is sufficient and avoids aliasing nested structures.
 */
const deepClone = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map((v) => deepClone(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
      out[key] = deepClone((value as Record<string, unknown>)[key]);
    }
    return out as T;
  }
  return value;
};

/**
 * Clone a keyframe (deep copy).
 *
 * Must be a *deep* copy: hitbubbles carry nested objects (`smear`, `audio`)
 * and keyframes carry nested overrides (`redirect`, `cancellable`, …) that
 * would otherwise alias between a clone and its source, so editing one would
 * silently mutate the other.
 */
export const cloneKeyframe = (keyframe: Keyframe): Keyframe => deepClone(keyframe);

/** Keep destination-only timing and inherited poses valid when their neighbours change. */
export function resequenceKeyframes(body: EntityData, animation: Animation, order: Keyframe[]) {
  const result = order.slice();
  const next = { keyframes: result };
  for (let i = 0; i < result.length; i++) {
    const original = result[i];
    let frame = original;
    if (i < result.length - 1 && frame.duration === 0) frame = { ...frame, duration: 1 };
    const needsPose =
      i === 0
        ? !Array.isArray(frame.hurtbubbles)
        : frame.hurtbubbles === true && !result[i - 1].hurtbubbles;
    const needsHits =
      frame.hitbubbles === true && (i === 0 || !hitbubblesForKeyframe(next, i - 1).length);
    if (needsPose || needsHits) {
      const source = animation.keyframes.indexOf(original);
      if (needsPose) {
        const pose =
          source < 0
            ? resolvedPose(next, i)
            : (keyframePose(animation, source) ?? interpolatedPose(animation, source, 0));
        frame = { ...frame, hurtbubbles: pose?.slice() ?? defaultPose(body) };
      }
      if (needsHits) {
        const hits = source < 0 ? [] : hitbubblesForKeyframe(animation, source);
        frame = { ...frame };
        if (hits.length) frame.hitbubbles = deepClone(hits);
        else delete frame.hitbubbles;
      }
    }
    result[i] = frame;
  }
  return result;
}
