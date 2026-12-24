import { describe, it, expect, beforeEach } from 'vitest';
import {
  copyKeyframe,
  hasClipboardKeyframe,
  pasteKeyframe,
} from '../animator/operations/clipboard';
import { modifiedKeyframes } from '../animator/operations/diff';
import type { Keyframe } from '../animator/types';

const kf = (over: Partial<Keyframe> = {}): Keyframe => ({
  duration: 3,
  hurtbubbles: [0, 0, 9, 1, 5, 5, 4, 1],
  ...over,
});

describe('clipboard', () => {
  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      /* memory fallback */
    }
  });

  it('round-trips a keyframe through copy/paste', () => {
    expect(hasClipboardKeyframe()).toBe(false);
    const original = kf({ tween: 'sineInOut' });
    copyKeyframe(original);
    expect(hasClipboardKeyframe()).toBe(true);
    const pasted = pasteKeyframe();
    expect(pasted).toEqual(original);
  });

  it('returns a deep clone, not the original reference', () => {
    const original = kf();
    copyKeyframe(original);
    const pasted = pasteKeyframe()!;
    expect(pasted).not.toBe(original);
    (pasted.hurtbubbles as number[])[0] = 999;
    expect((original.hurtbubbles as number[])[0]).toBe(0);
  });

  it('two pastes yield independent copies', () => {
    copyKeyframe(kf());
    const a = pasteKeyframe()!;
    const b = pasteKeyframe()!;
    expect(a).not.toBe(b);
    expect(a).toEqual(b);
  });
});

describe('unsaved keyframe markers', () => {
  it('marks edited and added keyframes', () => {
    const saved = [kf(), kf({ duration: 5 })];
    expect(modifiedKeyframes(saved, structuredClone(saved))).toEqual([false, false]);
    expect(modifiedKeyframes(saved, [kf({ duration: 99 }), kf({ duration: 5 })])).toEqual([
      true,
      false,
    ]);
    expect(modifiedKeyframes(saved, [...saved, kf({ duration: 1 })])).toEqual([false, false, true]);
  });

  it('ignores a new order but marks a copy of a saved keyframe', () => {
    const saved = [kf(), kf({ duration: 5 })];
    expect(modifiedKeyframes(saved, [saved[1], saved[0]])).toEqual([false, false]);
    expect(modifiedKeyframes(saved, [saved[0], kf(), saved[1]])).toEqual([false, true, false]);
  });

  it('marks everything in an animation that was never saved', () => {
    expect(modifiedKeyframes(undefined, [kf()])).toEqual([true]);
  });
});
