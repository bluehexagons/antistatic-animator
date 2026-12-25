/**
 * Tests for finding pose points
 */

import { describe, it, expect } from 'vitest';
import { hbmap, pickPoint } from '../animator/rendering/bubble-finder';
import type { HurtbubbleData } from '../animator/types';

describe('Bubble Finder', () => {
  describe('pickPoint', () => {
    // [x, y, radius, state] for each point. The last has no radius.
    const pose = [0, 20, 10, 1, 0, 0, 8, 1, 0, 12, 4, 1, 40, 0, 0, 0];

    it('picks the nearest point whose circle covers the position', () => {
      expect(pickPoint(pose, 0, 1)).toBe(1);
      expect(pickPoint(pose, 0, 13)).toBe(2);
      expect(pickPoint(pose, 0, 17)).toBe(0);
      expect(pickPoint(pose, -30, 0)).toBe(-1);
      expect(pickPoint([], 0, 0)).toBe(-1);
    });

    it('extends points smaller than the reach', () => {
      expect(pickPoint(pose, 42, 0)).toBe(-1);
      expect(pickPoint(pose, 42, 0, 3)).toBe(3);
      expect(pickPoint(pose, 9, 0, 3)).toBe(-1);
    });
  });

  describe('hbmap', () => {
    it('should create a map of hurtbubble names to indices', () => {
      const hurtbubbles: HurtbubbleData[] = [
        { name: 'head', i1: 0, i2: 1, z: 0, ik: false },
        { name: 'body', i1: 1, i2: 2, z: 0, ik: false },
        { name: 'arm', i1: 2, i2: 3, z: 0, ik: false },
      ];

      const map = hbmap(hurtbubbles);

      expect(map.get('head')).toBe(1);
      expect(map.get('body')).toBe(2);
      expect(map.get('arm')).toBe(3);
    });

    it('should handle negative indices for i2', () => {
      const hurtbubbles: HurtbubbleData[] = [{ name: 'test', i1: 0, i2: 1, z: 0, ik: false }];

      const map = hbmap(hurtbubbles);

      // hbmap creates entries for both i1 and i2
      expect(map.get('test')).toBe(1);
      // The i2 key is created with "2" suffix
      expect(map.get('test2')).toBe(-1);
    });

    it('should handle empty hurtbubbles array', () => {
      const map = hbmap([]);
      expect(map.size).toBe(0);
    });
  });
});
