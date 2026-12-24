import { describe, expect, it } from 'vitest';
import {
  addAnimation,
  animationsMentioning,
  defaultPose,
  freeAnimationName,
  removeAnimation,
  renameAnimation,
} from '../animator/operations/animation-map';
import type { AnimationMap } from '../animator/types';

const map = (): AnimationMap => ({
  idle: { type: 'movement', keyframes: [] },
  jab: { type: 'attack', transition: 'idle', keyframes: [] },
  land: { keyframes: [{ duration: 1, cancellable: ['jab'] }], redirect: { up: 'jab' } },
});

describe('animation list edits', () => {
  it('keeps file order and leaves the original map alone', () => {
    const parsed = map();
    const hop = { keyframes: [] };
    expect(Object.keys(addAnimation(parsed, 'hop', hop, 'idle'))).toEqual([
      'idle',
      'hop',
      'jab',
      'land',
    ]);
    expect(Object.keys(addAnimation(parsed, 'hop', hop))).toEqual(['idle', 'jab', 'land', 'hop']);
    const renamed = renameAnimation(parsed, 'jab', 'poke');
    expect(Object.keys(renamed)).toEqual(['idle', 'poke', 'land']);
    expect(renamed.poke).toBe(parsed.jab);
    expect(Object.keys(removeAnimation(parsed, 'jab'))).toEqual(['idle', 'land']);
    expect(parsed).toEqual(map());
  });

  it('finds a free name', () => {
    expect(freeAnimationName(map(), 'hop')).toBe('hop');
    expect(freeAnimationName({ ...map(), 'jab-2': { keyframes: [] } }, 'jab')).toBe('jab-3');
    // Names every object inherits are free.
    expect(freeAnimationName(map(), 'constructor')).toBe('constructor');
  });

  it('lists animations that name another, ignoring unrelated fields', () => {
    expect(animationsMentioning(map(), 'jab')).toEqual(['land']);
    expect(animationsMentioning(map(), 'idle')).toEqual(['jab']);
    // The animation type "movement" is not a reference.
    expect(animationsMentioning({ ...map(), movement: { keyframes: [] } }, 'movement')).toEqual([]);
  });

  it('builds a pose with every bubble the character uses', () => {
    const bones = [
      { name: 'body', i1: 0, i2: 2, z: 0 },
      { name: 'head', i1: 1, i2: 1, z: 0 },
    ];
    expect(defaultPose({ name: 'Rig', hurtbubbles: bones } as never)).toHaveLength(12);
  });
});
