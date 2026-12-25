/**
 * Stage utilities — pure rendering helpers for the SVG stage viewer.
 */

import { hbmap } from '../../animator/rendering/bubble-finder';
import type { Animation, EntityData, Hitbubble } from '../../animator/types';

/**
 * Build a capsule polygon from two circle centres and a shared radius.
 * Returns SVG points-attribute string for a 9-vertex approximation.
 */
export function getCapsulePoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number
): string {
  const points: number[] = [];
  const rads = 2 * Math.PI - Math.atan2(x2 - x1, y2 - y1);
  let perp = rads - Math.PI;
  const step = Math.PI / 4;
  for (let i = 0; i < 4; i++) {
    points.push(x1 + Math.cos(perp) * r, y1 + Math.sin(perp) * r);
    perp += step;
  }
  perp = rads + Math.PI * 2;
  for (let i = 0; i < 5; i++) {
    points.push(x2 + Math.cos(perp) * r, y2 + Math.sin(perp) * r);
    perp += step;
  }
  return points.map((n) => n.toFixed(2)).join(' ');
}

export interface ResolvedHitbubble {
  x: number;
  y: number;
  /** The point it follows, if any. */
  anchor: { x: number; y: number } | null;
  /** Where the area it hits starts, when it covers more than its circle. */
  trail: { x: number; y: number } | null;
}

const samePoint = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

/**
 * Resolve a hitbubble's position and the trail it sweeps, in the pose's units.
 *
 * The game hits along the line from where the hitbubble was one frame earlier.
 * A keyframe's first frame starts from the authored `smear` instead, and so does
 * the animation's second. The smear's own `follow` point is read one frame earlier.
 */
export function resolveHitbubble(
  hb: Hitbubble,
  character: EntityData,
  pose: readonly number[] | null,
  previousPose: readonly number[] | null = null,
  keyframe = 0,
  tick = 0
): ResolvedHitbubble {
  const names = hbmap(character.hurtbubbles);
  const pointAt = (follow: unknown, from: readonly number[] | null) => {
    const index = typeof follow === 'number' ? follow : names.get(String(follow));
    const bone = index && character.hurtbubbles[Math.abs(index) - 1];
    if (!bone || !from) return null;
    const base = 4 * (index > 0 ? bone.i1 : bone.i2);
    return { x: from[base] ?? 0, y: from[base + 1] ?? 0 };
  };
  // Y points up, as it does in the pose. The game negates both while loading.
  const place = (anchor: { x: number; y: number } | null, x = 0, y = 0) => ({
    x: (anchor?.x ?? 0) + x,
    y: (anchor?.y ?? 0) + y,
  });

  // Only a smear can follow a point by number. The game looks this one up by name.
  const follow = typeof hb.follow === 'string' ? hb.follow : undefined;
  const anchor = pointAt(follow, pose);
  const at = place(anchor, hb.x, hb.y);
  let trail: { x: number; y: number } | null = null;
  const sweepsFrom = Math.max(keyframe === 0 ? 2 : 1, (hb.start ?? 0) + 1);
  if (tick >= sweepsFrom && previousPose) {
    trail = place(pointAt(follow, previousPose), hb.x, hb.y);
  } else if (hb.smear) {
    const smear = hb.smear === true ? { follow: hb.follow, x: hb.x, y: hb.y } : hb.smear;
    trail = smear.follow
      ? place(pointAt(smear.follow, previousPose ?? pose), smear.x, smear.y)
      : place(anchor, smear.x ?? hb.x, smear.y ?? hb.y);
  }
  return { ...at, anchor, trail: trail && !samePoint(trail, at) ? trail : null };
}

/**
 * Resolve the editor-visible hitbubble list without mutating authored data.
 * The game expands continuations, `smear: true`, and `next` hitbubbles while
 * loading an animation; previews need those same forms to be useful.
 */
export function hitbubblesForKeyframe(animation: Animation, keyframe: number): Hitbubble[] {
  const current = animation.keyframes[keyframe];
  if (!current || keyframe >= animation.keyframes.length - 1) return [];

  let source: Hitbubble[] | undefined;
  if (Array.isArray(current.hitbubbles)) {
    source = current.hitbubbles;
  } else if (current.hitbubbles === true) {
    for (let i = keyframe - 1; i >= 0; i--) {
      if (Array.isArray(animation.keyframes[i]?.hitbubbles)) {
        source = animation.keyframes[i].hitbubbles as Hitbubble[];
        break;
      }
    }
  }

  const result = source ? source.map((hb) => ({ ...hb })) : [];
  if (current.hitbubbles === true) {
    // A continuation lasts its whole keyframe, whatever window it continues.
    for (const hb of result) {
      delete hb.start;
      delete hb.end;
      hb.smear = { follow: hb.follow, x: hb.x, y: hb.y };
    }
  }
  if (current.hitbubbles !== true && keyframe > 0) {
    const previous = animation.keyframes[keyframe - 1]?.hitbubbles;
    if (Array.isArray(previous)) {
      for (const hb of previous) {
        if (!hb.next) continue;
        const generated: Hitbubble = {
          ...hb,
          start: 0,
          end: 1,
          smear: { follow: hb.follow, x: hb.x, y: hb.y },
        };
        delete (generated as Record<string, unknown>).next;
        result.push(generated);
      }
    }
  }
  return result;
}

/**
 * Bone-z to tint nudge for the bones' capsule color (front warmer / back cooler).
 */
export function zTint(z: number | undefined): { fill: string; stroke: string } {
  if (z === undefined || z === 0) {
    return { fill: 'rgba(205, 210, 220, 0.32)', stroke: 'rgba(20, 23, 28, 0.85)' };
  }
  if (z > 0) {
    return { fill: 'rgba(255, 215, 180, 0.34)', stroke: 'rgba(60, 30, 20, 0.85)' };
  }
  return { fill: 'rgba(170, 200, 230, 0.30)', stroke: 'rgba(20, 30, 50, 0.85)' };
}
