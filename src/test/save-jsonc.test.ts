/**
 * Tests for JSONC-preserving save.
 * The save path should leave comments and untouched animations alone,
 * only rewriting the entries that actually changed in memory.
 */

import { describe, it, expect } from 'vitest';
import { renderAnimationFile } from '../animator/operations/file-operations';
import { parseAnimationDocument } from '../animator/parsing';
import type { AnimationMap } from '../animator/types';

const ORIGINAL = `{
  // header comment about this file
  "idle": {
    "type": "movement",
    "keyframes": [
      {
        "duration": 5,
        "hurtbubbles": [
          0, 0, 1, 1,
          0, 5, 1, 1
        ]
      }
    ]
  },
  // about-to-edit anim
  "attack": {
    "type": "attack",
    "keyframes": [
      {
        "duration": 3,
        "hurtbubbles": [
          0, 0, 1, 1,
          0, 5, 1, 1
        ]
      }
    ]
  }
}
`;

describe('renderAnimationFile', () => {
  it('preserves comments when no animation changed', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
      attack: {
        type: 'attack',
        keyframes: [{ duration: 3, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
    };
    const out = renderAnimationFile(ORIGINAL, parsed);
    expect(out).toContain('// header comment about this file');
    expect(out).toContain('// about-to-edit anim');
  });

  it('rewrites only the changed animation entry', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
      attack: {
        type: 'attack',
        keyframes: [{ duration: 99, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
    };
    const out = renderAnimationFile(ORIGINAL, parsed);
    expect(out).toContain('// header comment about this file');
    expect(out).toContain('// about-to-edit anim');
    expect(out).toMatch(/"duration":\s*99/);
    // Idle was unchanged — its block should still look the same:
    expect(out).toMatch(/"idle":\s*{[\s\S]*?"duration":\s*5/);
  });

  it('removes an animation that is no longer present', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
    };
    const out = renderAnimationFile(ORIGINAL, parsed);
    expect(out).not.toContain('"attack"');
    expect(out).toContain('// header comment about this file');
  });

  it('renames an animation without touching the rest of the file', () => {
    const { idle, attack } = parseAnimationDocument(ORIGINAL);
    const out = renderAnimationFile(ORIGINAL, { 'idle "2"': idle, attack });
    expect(out).toBe(ORIGINAL.replace('"idle"', '"idle \\"2\\""'));
  });

  it('adds an animation in place and removes neighbours', () => {
    const { idle, attack } = parseAnimationDocument(ORIGINAL);
    const three = renderAnimationFile(ORIGINAL, { idle, hop: { keyframes: [] }, attack });
    expect(Object.keys(parseAnimationDocument(three))).toEqual(['idle', 'hop', 'attack']);
    expect(three).toContain('// about-to-edit anim');
    expect(parseAnimationDocument(renderAnimationFile(three, { idle }))).toEqual({ idle });
    expect(parseAnimationDocument(renderAnimationFile(three, { attack }))).toEqual({ attack });
    expect(parseAnimationDocument(renderAnimationFile(three, {}))).toEqual({});
  });

  it('falls back to JSON.stringify when there is no original text', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
    };
    const out = renderAnimationFile(undefined, parsed);
    expect(out).toContain('"idle"');
    expect(out).toContain('"duration": 5');
  });

  it('falls back to JSON.stringify when the original text is malformed', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
    };
    const out = renderAnimationFile('{ "idle": ', parsed);
    expect(out).toContain('"idle"');
    expect(out).toContain('"duration": 5');
    expect(out).not.toContain('{ "idle": ');
  });

  it('falls back when JSONC parsing reports an incomplete object', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5 }],
      },
    };
    const out = renderAnimationFile('{ "idle": { "type": "movement"', parsed);
    expect(JSON.parse(out)).toEqual(parsed);
  });

  it('preserves an existing trailing newline and adds one to new files', () => {
    const parsed: AnimationMap = {
      idle: {
        type: 'movement',
        keyframes: [{ duration: 5, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
      attack: {
        type: 'attack',
        keyframes: [{ duration: 3, hurtbubbles: [0, 0, 1, 1, 0, 5, 1, 1] }],
      },
    };
    expect(renderAnimationFile(ORIGINAL, parsed).endsWith('\n')).toBe(true);
    expect(renderAnimationFile(ORIGINAL.trimEnd(), parsed).endsWith('\n')).toBe(false);
    expect(renderAnimationFile(undefined, parsed).endsWith('\n')).toBe(true);
  });
});
