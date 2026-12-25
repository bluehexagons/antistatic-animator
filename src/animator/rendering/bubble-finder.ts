/** Finding pose points by name and by position. */

import type { HurtbubbleData } from '../types';

/**
 * Create a map of hurtbubble names to indices
 * Used to resolve hitbubble "follow" property references
 */
export const hbmap = (hbs: readonly HurtbubbleData[]) => {
  const m = new Map<string, number>();
  for (let i = 0; i < hbs.length; i++) {
    m.set(hbs[i].name, i + 1);
    m.set(`${hbs[i].name}2`, -i - 1);
  }
  return m;
};

/** Index of the pose point nearest to (x, y) whose circle covers it, or -1.
 *  `reach` keeps points with little or no radius large enough to grab. */
export const pickPoint = (
  pose: readonly number[],
  x: number,
  y: number,
  reach = 0,
  radiusScale = 1
): number => {
  let best = -1;
  let nearest = Infinity;
  for (let i = 0; i + 2 < pose.length; i += 4) {
    const distance = (x - pose[i]) ** 2 + (y - pose[i + 1]) ** 2;
    if (distance <= Math.max(pose[i + 2] * radiusScale, reach) ** 2 && distance < nearest) {
      nearest = distance;
      best = i / 4;
    }
  }
  return best;
};
