/** Runtime-compatible pose preparation and preview helpers. */

import { easeFn } from '../../easing';
import type { Animation } from '../types';
import { objHas } from '../../utils';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Resolve the authored pose after the engine fills `hurtbubbles: true` gaps. */
export const resolvedPose = (animation: Animation, keyframe: number): number[] | null => {
  for (let i = keyframe; i >= 0; i--) {
    const pose = animation.keyframes[i]?.hurtbubbles;
    if (Array.isArray(pose)) return pose;
  }
  return null;
};

/** A repeated pose is a keyframe boundary, unlike a frame with no pose at all. */
export const keyframePose = (animation: Animation, keyframe: number): number[] | null => {
  const pose = animation.keyframes[keyframe]?.hurtbubbles;
  if (pose === true) return resolvedPose(animation, keyframe - 1);
  return Array.isArray(pose) ? pose : null;
};

const nextPoseIndex = (animation: Animation, keyframe: number): number => {
  for (let i = keyframe + 1; i < animation.keyframes.length; i++) {
    const pose = animation.keyframes[i]?.hurtbubbles;
    if (pose === true || Array.isArray(pose)) return i;
  }
  return -1;
};

const sourcePoseIndex = (animation: Animation, keyframe: number): number => {
  for (let i = keyframe; i >= 0; i--) {
    const pose = animation.keyframes[i]?.hurtbubbles;
    if (pose === true || Array.isArray(pose)) return i;
  }
  return -1;
};

/**
 * Compute the displayed pose using the engine's terminal-frame and omitted
 * keyframe rules. The final keyframe is a destination pose and contributes no
 * playable duration; intermediate keyframes without a pose extend the motion.
 */
export const interpolatedPose = (
  animation: Animation,
  keyframe: number,
  tick: number
): number[] | null => {
  const kf = animation.keyframes[keyframe];
  const source = sourcePoseIndex(animation, keyframe);
  const authoredFrom = resolvedPose(animation, source === -1 ? keyframe : source);
  if (!kf || !authoredFrom || keyframe >= animation.keyframes.length - 1) return authoredFrom;

  // `interpolate` starts from the previous runtime pose, which can be
  // fractionally short of the authored destination because the engine samples
  // with `(frame + 1) / (duration + 1)`.
  const from =
    objHas(kf, 'interpolate') && keyframe > 0
      ? (interpolatedPose(
          animation,
          keyframe - 1,
          Math.max(0, (animation.keyframes[keyframe - 1].duration ?? 1) - 1)
        ) ?? authoredFrom)
      : authoredFrom;

  const next = nextPoseIndex(animation, source === -1 ? keyframe : source);
  if (next === -1) return from;
  const motionDuration = animation.keyframes
    .slice(source, next)
    .reduce((sum, item) => sum + (item.duration ?? 0), 0);
  if (motionDuration <= 0) return from;

  const elapsed =
    animation.keyframes
      .slice(source, keyframe)
      .reduce((sum, item) => sum + (item.duration ?? 0), 0) + Math.max(0, tick);
  const t = Math.max(0, Math.min(1, (elapsed + 1) / (motionDuration + 1)));
  const ease = easeFn((kf as { tween?: string }).tween);
  const u = ease(t);

  const b = keyframePose(animation, next);
  if (!b) return from;
  // Poses can differ in length, as when only one sets a point aside for a held
  // opponent. The game tweens the points both have.
  const out = from.slice();
  const shared = Math.min(from.length, b.length);
  for (let i = 0; i < shared; i++) {
    // Every fourth value is a state, which changes only at the next keyframe.
    if (i % 4 !== 3) out[i] = lerp(from[i], b[i], u);
  }
  return out;
};

/** The pose drawn one frame earlier, or null when another animation decides it. */
export const previousPose = (
  animation: Animation,
  keyframe: number,
  tick: number
): number[] | null => {
  if (tick >= 1) return interpolatedPose(animation, keyframe, tick - 1);
  const previous = animation.keyframes[keyframe - 1];
  return previous
    ? interpolatedPose(animation, keyframe - 1, Math.max(0, (previous.duration ?? 1) - 1))
    : null;
};
