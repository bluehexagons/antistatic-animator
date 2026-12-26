import { describe, expect, it } from 'vitest';
import type { Animation, EntityData, Hitbubble } from '../animator/types';
import { hitbubblesForKeyframe, resolveHitbubble } from '../app/stage/stage-utils';

const character: EntityData = {
  name: 'fixture',
  hurtbubbles: [{ name: 'head', i1: 0, i2: 0, z: 0 }],
};

describe('character hitbubble preview helpers', () => {
  it('places a hitbubble above its bone for a positive Y, as the game does', () => {
    const resolved = resolveHitbubble({ follow: 'head', x: 3, y: 4 }, character, [10, 20, 5, 1]);
    expect(resolved).toEqual({ x: 13, y: 24, anchor: { x: 10, y: 20 }, trail: null });
  });

  it('sweeps from where the hitbubble was one frame earlier', () => {
    const trailAt = (keyframe: number, tick: number, start?: number) =>
      resolveHitbubble(
        { follow: 'head', x: 3, y: 4, start },
        character,
        [10, 20, 5, 1],
        [6, 18, 5, 1],
        keyframe,
        tick
      ).trail;
    expect(trailAt(1, 1)).toEqual({ x: 9, y: 22 });
    expect(trailAt(0, 2)).toEqual({ x: 9, y: 22 });
    // Nothing was there one frame earlier.
    expect(trailAt(1, 0)).toBeNull();
    expect(trailAt(1, 3, 3)).toBeNull();
  });

  it('starts from the authored smear on the first frame of a keyframe', () => {
    const trailOf = (smear: Hitbubble['smear']) =>
      resolveHitbubble(
        { follow: 'head', x: 3, y: 4, smear },
        character,
        [10, 20, 5, 1],
        [6, 18, 5, 1],
        1,
        0
      ).trail;
    expect(trailOf(true)).toEqual({ x: 9, y: 22 });
    expect(trailOf({ x: -2 })).toEqual({ x: 8, y: 24 });
    expect(trailOf({ follow: 'head' })).toEqual({ x: 6, y: 18 });
  });

  it('expands continuation and next hitbubbles without mutating source data', () => {
    const hitbubble = { x: 2, y: 3, radius: 4, next: true };
    const animation: Animation = {
      keyframes: [
        { duration: 2, hitbubbles: [hitbubble] },
        { duration: 1, hitbubbles: [] },
        { duration: 1, hurtbubbles: [0, 0, 1, 1] },
      ],
    };

    expect(hitbubblesForKeyframe(animation, 1)).toHaveLength(1);
    expect(hitbubblesForKeyframe(animation, 1)[0]).toMatchObject({ start: 0, end: 1 });
    animation.keyframes[1].hitbubbles = true;
    expect(hitbubblesForKeyframe(animation, 1)).toHaveLength(1);
    expect(hitbubble.next).toBe(true);
    expect(hitbubblesForKeyframe(animation, 2)).toEqual([]);
  });

  it('keeps a continuation active for its whole keyframe', () => {
    const animation: Animation = {
      keyframes: [
        { duration: 4, hitbubbles: [{ x: 2, y: 3, radius: 4, start: 1, end: 2 }] },
        { duration: 5, hitbubbles: true },
        { duration: 1 },
      ],
    };
    const [continued] = hitbubblesForKeyframe(animation, 1);
    expect(continued.start).toBeUndefined();
    expect(continued.end).toBeUndefined();
    expect(hitbubblesForKeyframe(animation, 0)[0]).toMatchObject({ start: 1, end: 2 });
  });

  it('places a hitbubble that follows a number at the origin, as the game does', () => {
    expect(resolveHitbubble({ follow: 1, x: 1, y: 2 }, character, [10, 20, 5, 1])).toMatchObject({
      x: 1,
      y: 2,
      anchor: null,
    });
  });

  it('ignores invalid numeric follow references instead of crashing the preview', () => {
    expect(() => resolveHitbubble({ follow: 99, x: 1 }, character, [0, 0, 1, 1])).not.toThrow();
    expect(() =>
      resolveHitbubble({ smear: { follow: -99 }, x: 1 }, character, [0, 0, 1, 1])
    ).not.toThrow();
  });
});

it('continues the resolved hit list, including generated hits, without crossing an empty gap', () => {
  const animation: Animation = {
    keyframes: [
      { duration: 2, hitbubbles: [{ damage: 1, next: true }, { damage: 3 }] },
      { duration: 3, hitbubbles: [{ damage: 2 }] },
      { duration: 4, hitbubbles: true },
      { duration: 3 },
      { duration: 4, hitbubbles: true },
      { duration: 1 },
    ],
  };
  expect(hitbubblesForKeyframe(animation, 2).map((hit) => hit.damage)).toEqual([2, 1]);
  expect(hitbubblesForKeyframe(animation, 4)).toEqual([]);
  delete animation.keyframes[1].hitbubbles;
  expect(hitbubblesForKeyframe(animation, 2).map((hit) => hit.damage)).toEqual([1]);
});
