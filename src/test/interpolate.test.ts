/**
 * Tests for pose interpolation between keyframes.
 */

import { describe, it, expect } from 'vitest';
import { interpolatedPose, previousPose } from '../animator/operations/interpolate';
import type { Animation, Keyframe } from '../animator/types';

const animationWithInterpolate = (interpolate: boolean, tween?: string): Animation => ({
  type: 'movement',
  keyframes: [
    { duration: 10, interpolate, tween, hurtbubbles: [0, 0, 1, 1, 0, 0, 1, 1] },
    { duration: 10, hurtbubbles: [10, 20, 5, 1, 20, 30, 6, 1] },
  ],
});

describe('interpolatedPose', () => {
  it('matches engine interpolation when interpolate is unset', () => {
    const anim = animationWithInterpolate(false);
    const pose = interpolatedPose(anim, 0, 5)!;
    expect(pose[0]).toBeCloseTo(10 * (6 / 11));
  });

  it('uses the engine first-sample offset at tick 0', () => {
    const anim = animationWithInterpolate(true);
    const pose = interpolatedPose(anim, 0, 0)!;
    expect(pose[0]).toBeCloseTo(10 / 11);
  });

  it('lerps x/y/r at the midpoint with linear easing', () => {
    const anim = animationWithInterpolate(true);
    const pose = interpolatedPose(anim, 0, 5)!;
    expect(pose[0]).toBeCloseTo(10 * (6 / 11));
    expect(pose[1]).toBeCloseTo(20 * (6 / 11));
    expect(pose[2]).toBeCloseTo(1 + 4 * (6 / 11));
    expect(pose[3]).toBe(1); // state stays discrete
    expect(pose[4]).toBeCloseTo(20 * (6 / 11));
    expect(pose[5]).toBeCloseTo(30 * (6 / 11));
    expect(pose[6]).toBeCloseTo(1 + 5 * (6 / 11));
  });

  it('respects the next keyframe pose at tick == duration', () => {
    const anim = animationWithInterpolate(true);
    const pose = interpolatedPose(anim, 0, 10)!;
    expect(pose[0]).toBeCloseTo(10);
    expect(pose[1]).toBeCloseTo(20);
    expect(pose[2]).toBeCloseTo(5);
  });

  it('falls back to the keyframe pose if there is no next keyframe', () => {
    const anim: Animation = {
      type: 'movement',
      keyframes: [{ duration: 10, interpolate: true, hurtbubbles: [0, 0, 1, 1] }],
    };
    const pose = interpolatedPose(anim, 0, 5);
    expect(pose).toBe(anim.keyframes[0].hurtbubbles);
  });

  it('tweens the points two poses share when their lengths differ', () => {
    const short = [0, 0, 1, 1];
    const long = [11, 22, 12, 2, 15, 25, 6, 1];
    const halfway = (from: number[], to: number[]) =>
      interpolatedPose(
        {
          keyframes: [
            { duration: 10, interpolate: true, hurtbubbles: from },
            { duration: 10, hurtbubbles: to },
          ],
        },
        0,
        4.5
      );
    expect(halfway(short, long)).toEqual([5.5, 11, 6.5, 1]);
    expect(halfway(long, short)).toEqual([5.5, 11, 6.5, 2, 15, 25, 6, 1]);
  });

  it('starts from the previous frame whenever `interpolate` is present', () => {
    const animation = (second: Partial<Keyframe>): Animation => ({
      keyframes: [
        { duration: 1, hurtbubbles: [0, 0, 1, 1] },
        { duration: 1, hurtbubbles: [10, 0, 1, 1], ...second },
        { duration: 1, hurtbubbles: [20, 0, 1, 1] },
      ],
    });
    expect(interpolatedPose(animation({}), 1, 0)?.[0]).toBe(15);
    expect(interpolatedPose(animation({ interpolate: false }), 1, 0)?.[0]).toBe(12.5);
  });

  it('finds the pose one frame earlier across keyframes', () => {
    const animation: Animation = {
      keyframes: [
        { duration: 3, hurtbubbles: [0, 0, 1, 1] },
        { duration: 3, hurtbubbles: [8, 0, 1, 1] },
        { duration: 1, hurtbubbles: [8, 0, 1, 1] },
      ],
    };
    expect(previousPose(animation, 0, 0)).toBeNull();
    expect(previousPose(animation, 0, 1)).toEqual(interpolatedPose(animation, 0, 0));
    expect(previousPose(animation, 1, 0)).toEqual(interpolatedPose(animation, 0, 2));
  });

  it('holds repeated poses before tweening from the last repeat', () => {
    const animation: Animation = {
      keyframes: [
        { duration: 2, hurtbubbles: [0, 12, 1, 1] },
        { duration: 3, hurtbubbles: true },
        { duration: 1, hurtbubbles: true },
        { duration: 1, hurtbubbles: [6, 4, 2, 2] },
      ],
    };
    expect(interpolatedPose(animation, 0, 1)).toEqual([0, 12, 1, 1]);
    expect(interpolatedPose(animation, 1, 2)).toEqual([0, 12, 1, 1]);
    expect(interpolatedPose(animation, 2, 0)).toEqual([3, 8, 1.5, 1]);
  });

  it('holds omitted poses and uses the terminal keyframe as the destination', () => {
    const anim: Animation = {
      keyframes: [
        { duration: 2, hurtbubbles: [0, 0, 1, 1] },
        { duration: 3 },
        { duration: 1, hurtbubbles: [10, 0, 1, 1] },
      ],
    };
    expect(interpolatedPose(anim, 1, 0)?.[0]).toBeCloseTo(5);
    expect(interpolatedPose(anim, 2, 0)).toBe(anim.keyframes[2].hurtbubbles);
  });

  it('uses the previous runtime pose for an interpolated keyframe', () => {
    const anim: Animation = {
      keyframes: [
        { duration: 10, hurtbubbles: [0, 0, 1, 1] },
        { duration: 10, interpolate: true, hurtbubbles: [10, 0, 1, 1] },
        { duration: 1, hurtbubbles: [20, 0, 1, 1] },
      ],
    };
    const previousEnd = 10 * (10 / 11);
    expect(interpolatedPose(anim, 1, 0)?.[0]).toBeCloseTo(previousEnd + (20 - previousEnd) / 11);
  });
});
