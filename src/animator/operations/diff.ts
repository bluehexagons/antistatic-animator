/** Find which keyframes differ from the saved animation, for the timeline's markers. */

import type { Keyframe } from '../types';

/**
 * One flag per keyframe: true when it was edited or added since the save.
 * Keyframes match by content, so moving one does not mark it. A copy of a saved
 * keyframe is an addition, so each saved keyframe accounts for one match.
 */
export const modifiedKeyframes = (
  saved: readonly Keyframe[] | undefined,
  keyframes: readonly Keyframe[]
): boolean[] => {
  const unmatched = new Map<string, number>();
  for (const keyframe of saved ?? []) {
    const content = JSON.stringify(keyframe);
    unmatched.set(content, (unmatched.get(content) ?? 0) + 1);
  }
  return keyframes.map((keyframe) => {
    const content = JSON.stringify(keyframe);
    const count = unmatched.get(content) ?? 0;
    if (count > 0) unmatched.set(content, count - 1);
    return count === 0;
  });
};
