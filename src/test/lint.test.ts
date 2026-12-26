/**
 * Tests for the animation linter. Mirrors the kind of mistakes the
 * engine would silently downgrade (bad follow refs,
 * mismatched bubble counts).
 */

import { describe, it, expect } from 'vitest';
import { lintAnimation } from '../animator/lint';
import type { Animation, EntityData } from '../animator/types';

const sampleCharacter = (): EntityData => ({
  name: 'Test',
  hurtbubbles: [
    { name: 'foot', i1: 0, i2: 1, z: 0, ik: false },
    { name: 'body', i1: 1, i2: 2, z: 0, ik: false },
    { name: 'head', i1: 2, i2: 3, z: 0, ik: false },
  ],
  // bubble count = max(i1,i2)+1 = 4, so flat array length should be 16
  headbubble: 3,
});

const animationWith = (overrides: Partial<Animation>): Animation => ({
  type: 'movement',
  keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1, 0, 10, 1, 1, 0, 15, 1, 1] }],
  ...overrides,
});

describe('lintAnimation', () => {
  it('accepts a hit continuation based solely on a generated hit', () => {
    const motion = animationWith({
      keyframes: [
        { duration: 2, hitbubbles: [{ radius: 3, next: true }] },
        { duration: 3 },
        { duration: 3, hitbubbles: true },
        { duration: 1 },
      ],
    });
    expect(
      lintAnimation(sampleCharacter(), motion).filter((issue) => issue.severity === 'error')
    ).toEqual([]);
  });
  it('reports nothing on a clean animation', () => {
    const issues = lintAnimation(sampleCharacter(), animationWith({}));
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('requires a preceding pose for repeated hurtbubbles', () => {
    const repeat = { duration: 2, hurtbubbles: true } as const;
    const animation = animationWith({ keyframes: [repeat, repeat, { duration: 3 }, repeat] });
    const issues = lintAnimation(sampleCharacter(), animation);
    expect(
      issues.filter((issue) => /repeated pose/.test(issue.message)).map((issue) => issue.keyframe)
    ).toEqual([0, 3]);
  });

  it('flags wrong hurtbubble count', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1] }],
      })
    );
    expect(issues.some((i) => i.severity === 'error' && /Hurtbubble array/.test(i.message))).toBe(
      true
    );
  });

  it('accepts a point for a held opponent, and asks for one when it is missing', () => {
    const bones = [0, 0, 1, 1, 0, 5, 1, 1, 0, 10, 1, 1, 0, 15, 1, 1];
    const lintHold = (hurtbubbles: number[]) =>
      lintAnimation(
        sampleCharacter(),
        animationWith({ interact: 'holding', keyframes: [{ duration: 5, hurtbubbles }] })
      )
        .filter(({ message }) => /point/.test(message))
        .map(({ severity }) => severity);
    expect(lintHold([...bones, 12, 8, 2, 1])).toEqual([]);
    expect(lintHold(bones)).toEqual(['warn']);
    expect(lintHold([...bones, 12])).toEqual(['error']);
  });

  it('lets only the last keyframe take no time', () => {
    const timing = (durations: number[]) =>
      lintAnimation(
        sampleCharacter(),
        animationWith({ keyframes: durations.map((duration) => ({ duration })) })
      )
        .filter(({ message }) => /duration/.test(message))
        .map(({ keyframe }) => keyframe);
    expect(timing([5, 0])).toEqual([]);
    expect(timing([0, 5])).toEqual([0]);
    expect(timing([5, -1])).toEqual([1]);
  });

  it('flags unknown animation type', () => {
    const issues = lintAnimation(sampleCharacter(), animationWith({ type: 'banana' as never }));
    expect(issues.some((i) => /Unknown animation type/.test(i.message))).toBe(true);
  });

  it('does not treat easing helper functions as tween names', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({ keyframes: [{ duration: 5, tween: 'inOut' }] })
    );
    expect(issues.some((i) => /Unknown tween/.test(i.message))).toBe(true);
  });

  it('flags hitbubbles: true with no predecessor', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [
          {
            duration: 5,
            hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1, 0, 10, 1, 1, 0, 15, 1, 1],
            hitbubbles: true,
          },
        ],
      })
    );
    expect(issues.some((i) => i.severity === 'error' && /first keyframe/.test(i.message))).toBe(
      true
    );
  });

  it('flags next hitbubbles that cannot be expanded safely by the runtime', () => {
    const beforeContinuation = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [
          { duration: 2, hitbubbles: [{ type: 'ground', next: true }] },
          { duration: 2, hitbubbles: true },
        ],
      })
    );
    expect(
      beforeContinuation.some((issue) => /before a `hitbubbles: true`/.test(issue.message))
    ).toBe(true);

    const onFinalKeyframe = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [{ duration: 2, hitbubbles: [{ type: 'ground', next: true }] }],
      })
    );
    expect(onFinalKeyframe.some((issue) => /final keyframe/.test(issue.message))).toBe(true);
  });

  it('flags bad follow target', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [
          {
            duration: 5,
            hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1, 0, 10, 1, 1, 0, 15, 1, 1],
            hitbubbles: [{ type: 'ground', follow: 'notabone', radius: 5 }],
          },
        ],
      })
    );
    expect(issues.some((i) => /follow target/.test(i.message))).toBe(true);
  });

  it('flags non-positive radius', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [
          {
            duration: 5,
            hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1, 0, 10, 1, 1, 0, 15, 1, 1],
            hitbubbles: [{ type: 'ground', follow: 'head', radius: 0 }],
          },
        ],
      })
    );
    expect(issues.some((i) => /non-positive radius/.test(i.message))).toBe(true);
  });

  it('flags non-positive duration', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [
          { duration: 0, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1, 0, 10, 1, 1, 0, 15, 1, 1] },
        ],
      })
    );
    expect(issues.some((i) => /duration/.test(i.message))).toBe(true);
  });

  it('flags animations with no keyframes', () => {
    const issues = lintAnimation(sampleCharacter(), { keyframes: [] });
    expect(issues.some((i) => i.severity === 'error' && /no keyframes/.test(i.message))).toBe(true);
  });

  it('flags model transform continuations without an anchor', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [{ duration: 5, hurtbubbleModelTransforms: true }],
      })
    );
    expect(issues.some((i) => /hurtbubbleModelTransforms: true/.test(i.message))).toBe(true);
  });

  it('flags unknown model transform targets', () => {
    const issues = lintAnimation(
      sampleCharacter(),
      animationWith({
        keyframes: [{ duration: 5, hurtbubbleModelTransforms: { notabone: { x: 1 } } }],
      })
    );
    expect(issues.some((i) => /Model transform target/.test(i.message))).toBe(true);
  });

  describe('game rules', () => {
    const messages = (
      overrides: Partial<Animation>,
      character: Partial<EntityData> = {},
      names?: string[]
    ) =>
      lintAnimation(
        { ...sampleCharacter(), ...character },
        { type: 'movement', keyframes: [{ duration: 5 }, { duration: 1 }], ...overrides },
        names
      ).map(({ severity, message }) => `${severity}: ${message}`);

    it('flags false values that the game reads as true', () => {
      expect(
        messages({
          unbufferable: false,
          keyframes: [{ duration: 5, interpolate: false }, { duration: 1 }],
        })
      ).toEqual([
        expect.stringContaining('warn: The game applies "unbufferable"'),
        expect.stringContaining('warn: The game applies "interpolate"'),
      ]);
    });

    it('checks the animations that fields name', () => {
      const animation = {
        transition: 'fall',
        cancellable: ['jab', 'airjump1', 'missing'],
        slid: 'stop',
      };
      expect(messages(animation, {}, ['jab'])).toEqual([
        'warn: "transition" names a missing animation, "fall".',
        'info: "cancellable" names a missing animation, "missing".',
      ]);
      expect(messages(animation, {}, ['jab', 'fall', 'missing'])).toEqual([]);
      expect(messages(animation)).toEqual([]);
    });

    it('flags hitbubbles the game never shows or cannot place', () => {
      expect(
        messages({
          keyframes: [
            { duration: 5, hitbubbles: [{ follow: 2 }] },
            { duration: 1, hitbubbles: [{ follow: 'head' }] },
          ],
        })
      ).toEqual([
        expect.stringContaining('warn: Hitbox #0 follows point 2 by number'),
        expect.stringContaining('warn: The last keyframe is only a destination'),
      ]);
      expect(messages({ keyframes: [{ duration: 5 }, { duration: 1, hitbubbles: [] }] })).toEqual(
        []
      );
    });

    it('accepts only bones as follow targets and feet', () => {
      expect(
        messages({
          keyframes: [
            {
              duration: 5,
              hitbubbles: [{ follow: 'head2' }, { follow: 'headbubble' }],
              footTransforms: { foot: { x: 1 }, paw: { x: 1 } },
            },
            { duration: 1 },
          ],
        })
      ).toEqual([
        expect.stringContaining('"headbubble" not found on character'),
        'warn: Foot "paw" not found on character.',
      ]);
    });
  });
});
