/**
 * Tools API
 * Console utilities for batch operations on animations
 * Exposed as window.Tools for power users
 */

import type { Keyframe, AnimationMap, Animation } from '../types';
import { save } from '../operations/file-operations';

export interface ToolsOptions {
  onEdited?: () => void;
  saveAnimations?: (animFile: string, parsed: AnimationMap) => Promise<void>;
}

const bubbleOffset = (hurtbubbles: readonly number[], index: number): number | null => {
  const bubbleCount = Math.floor(hurtbubbles.length / 4);
  if (!Number.isInteger(index)) return null;
  if (index === -1) return bubbleCount * 4;
  if (index < 0 || index > bubbleCount) return null;
  return index * 4;
};

const deleteBubbleOffset = (hurtbubbles: readonly number[], index: number): number | null => {
  const bubbleCount = Math.floor(hurtbubbles.length / 4);
  if (!Number.isInteger(index) || bubbleCount === 0) return null;
  if (index === -1) return (bubbleCount - 1) * 4;
  if (index < 0 || index >= bubbleCount) return null;
  return index * 4;
};

/**
 * Create the Tools API object with references to state.
 *
 * Tools hands out live keyframes for scripts to change. `onEdited` runs once a
 * script has finished with them, so that the editor can redraw and record an
 * undo step for whatever changed.
 */
export const createTools = (
  getParsed: () => AnimationMap | null,
  getLoadedAnimation: () => Animation | null,
  getAnimFile: () => string,
  { onEdited = () => {}, saveAnimations = save }: ToolsOptions = {}
) => {
  const Tools = {
    /**
     * Iterate all keyframes across all animations
     */
    *iterateKeyframes(): Generator<Keyframe, void, void> {
      const parsed = getParsed();
      if (!parsed) return;
      try {
        for (const a of Object.getOwnPropertyNames(parsed)) {
          for (const kf of parsed[a].keyframes) {
            yield kf;
          }
        }
      } finally {
        onEdited();
      }
    },

    /**
     * Iterate keyframes of currently loaded animation only
     */
    *iterateCurrentKeyframes(): Generator<Keyframe, void, void> {
      const loadedAnimation = getLoadedAnimation();
      if (!loadedAnimation) return;
      try {
        for (const kf of loadedAnimation.keyframes) {
          yield kf;
        }
      } finally {
        onEdited();
      }
    },

    /**
     * Iterate all animations
     */
    *iterateAnimations(): Generator<Animation, void, void> {
      const parsed = getParsed();
      if (!parsed) return;
      try {
        for (const a of Object.getOwnPropertyNames(parsed)) {
          yield parsed[a];
        }
      } finally {
        onEdited();
      }
    },

    /**
     * Insert a new bubble at the specified index across all keyframes
     * Yields [keyframe, slice] for each keyframe, allowing customization before insertion
     *
     * @param index Bubble index to insert at (-1 = end)
     */
    *insertBubble(index = -1): Generator<[Keyframe, number[]], void, void> {
      for (const kf of Tools.iterateKeyframes()) {
        if (!kf.hurtbubbles || !Array.isArray(kf.hurtbubbles)) {
          continue;
        }
        const j = bubbleOffset(kf.hurtbubbles, index);
        if (j === null) continue;
        const slice = [0, 0, 0, 0];
        yield [kf, slice];
        kf.hurtbubbles.splice(j, 0, ...slice);
      }
    },

    /**
     * Delete a bubble at the specified index across all keyframes
     *
     * @param index Bubble index to delete (-1 = end)
     */
    deleteBubble(index = -1): void {
      for (const kf of Tools.iterateKeyframes()) {
        if (!kf.hurtbubbles || !Array.isArray(kf.hurtbubbles)) {
          continue;
        }
        const j = deleteBubbleOffset(kf.hurtbubbles, index);
        if (j === null) continue;
        kf.hurtbubbles.splice(j, 4);
      }
    },

    /**
     * Save current animation to file
     */
    async save(): Promise<boolean> {
      const animFile = getAnimFile();
      const parsed = getParsed();
      if (!parsed) return false;
      try {
        await saveAnimations(animFile, parsed);
        return true;
      } catch (error) {
        console.error('Tools.save failed', error);
        return false;
      }
    },
  };

  return Tools;
};
