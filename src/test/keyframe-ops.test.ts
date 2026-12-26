/**
 * Tests for keyframe operations
 */

import { describe, it, expect } from 'vitest';
import { cloneKeyframe, resequenceKeyframes } from '../animator/operations/keyframe-ops';
import type { Keyframe } from '../animator/types';

describe('Keyframe Operations', () => {
  describe('cloneKeyframe', () => {
    it('should clone a simple keyframe', () => {
      const original: Keyframe = {
        duration: 10,
        hurtbubbles: [0, 10, 5, 0],
      };

      const cloned = cloneKeyframe(original);

      expect(cloned.duration).toBe(original.duration);
      expect(cloned.hurtbubbles).toEqual(original.hurtbubbles);
      expect(cloned.hurtbubbles).not.toBe(original.hurtbubbles);
    });

    it('should clone keyframe with hitbubbles', () => {
      const original: Keyframe = {
        duration: 10,
        hurtbubbles: [0, 10, 5, 0],
        hitbubbles: [{ x: 5, y: 10, radius: 8 }],
      };

      const cloned = cloneKeyframe(original);

      expect(cloned.hitbubbles).toBeDefined();
      expect(Array.isArray(cloned.hitbubbles)).toBe(true);
      if (Array.isArray(cloned.hitbubbles)) {
        expect(cloned.hitbubbles[0]).toEqual({ x: 5, y: 10, radius: 8 });
        expect(cloned.hitbubbles).not.toBe(original.hitbubbles);
      }
    });

    it('should handle keyframe with hitbubbles reference (true)', () => {
      const original: Keyframe = {
        duration: 10,
        hurtbubbles: [0, 10, 5, 0],
        hitbubbles: true,
      };

      const cloned = cloneKeyframe(original);

      expect(cloned.hitbubbles).toBe(true);
    });

    it('deep-clones nested hitbubble objects (no aliasing)', () => {
      const original: Keyframe = {
        duration: 10,
        hurtbubbles: [0, 10, 5, 0],
        hitbubbles: [{ x: 5, y: 10, radius: 8, smear: { x: 1, y: 2 }, flags: ['meteor'] }],
      };
      const cloned = cloneKeyframe(original);
      const oHb = (original.hitbubbles as { smear: { x: number }; flags: string[] }[])[0];
      const cHb = (cloned.hitbubbles as { smear: { x: number }; flags: string[] }[])[0];
      expect(cHb.smear).not.toBe(oHb.smear);
      expect(cHb.flags).not.toBe(oHb.flags);
      // Mutating the clone must not touch the original.
      cHb.smear.x = 999;
      cHb.flags.push('wind');
      expect(oHb.smear.x).toBe(1);
      expect(oHb.flags).toEqual(['meteor']);
    });

    it('deep-clones nested keyframe overrides (redirect / cancellable)', () => {
      const original: Keyframe = {
        duration: 10,
        hurtbubbles: [0, 10, 5, 0],
        redirect: { up: 'upsmash' },
        cancellable: ['jump'],
      };
      const cloned = cloneKeyframe(original) as typeof original;
      (cloned.redirect as Record<string, string>).up = 'changed';
      (cloned.cancellable as string[]).push('shield');
      expect((original.redirect as Record<string, string>).up).toBe('upsmash');
      expect(original.cancellable).toEqual(['jump']);
    });

    it('should clone additional properties', () => {
      const original: Keyframe & { tween: string; customProp: string } = {
        duration: 10,
        hurtbubbles: [0, 10, 5, 0],
        tween: 'easeInOut',
        customProp: 'test',
      };

      const cloned = cloneKeyframe(original);

      expect((cloned as typeof original).tween).toBe('easeInOut');
      expect((cloned as typeof original).customProp).toBe('test');
    });
  });
});

describe('timeline changes', () => {
  const body = { name: 'Example', hurtbubbles: [] };
  const opening = { duration: 4, hurtbubbles: [1, 2, 3, 1], hitbubbles: [{ radius: 5 }] };
  const repeat: Keyframe = { duration: 3, hurtbubbles: true, hitbubbles: true };
  const destination = { duration: 0, hurtbubbles: [4, 5, 6, 1] };
  const move = { keyframes: [opening, repeat, destination] };
  it('promotes a zero-length destination without changing the source pose or new destination', () => {
    const copy = cloneKeyframe(destination);
    const frames = resequenceKeyframes(body, move, [...move.keyframes, copy]);
    expect(frames.map((k) => k.duration)).toEqual([4, 3, 1, 0]);
    expect(destination.duration).toBe(0);
  });
  it('preserves inherited poses and hit data when removing the opening keyframe', () => {
    const [first] = resequenceKeyframes(body, move, [repeat, destination]);
    expect(first.hurtbubbles).toEqual(opening.hurtbubbles);
    expect(first.hurtbubbles).not.toBe(opening.hurtbubbles);
    expect(first.hitbubbles).toMatchObject([{ radius: 5 }]);
    expect(repeat.hurtbubbles).toBe(true);
  });
});
