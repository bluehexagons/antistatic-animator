/** Adding, renaming and removing whole animations. Each returns a new map in file order. */

import type { Animation, AnimationMap, EntityData } from '../types';

/** `base`, or `base-2` and so on when an animation already has that name. */
export const freeAnimationName = (parsed: AnimationMap, base: string): string => {
  if (!Object.hasOwn(parsed, base)) return base;
  for (let n = 2; ; n++) if (!Object.hasOwn(parsed, `${base}-${n}`)) return `${base}-${n}`;
};

/** A pose with every bubble the character expects, for its first animation. */
export const defaultPose = (character: EntityData): number[] => {
  const count = Math.max(0, ...character.hurtbubbles.flatMap(({ i1, i2 }) => [i1 + 1, i2 + 1]));
  return Array.from({ length: count }, (_, index) => [0, index * 10, 5, 1]).flat();
};

/** Add `animation` after the entry named `after`, or last. */
export const addAnimation = (
  parsed: AnimationMap,
  name: string,
  animation: Animation,
  after = ''
): AnimationMap => {
  const entries = Object.entries(parsed);
  const index = entries.findIndex(([key]) => key === after);
  entries.splice(index < 0 ? entries.length : index + 1, 0, [name, animation]);
  return Object.fromEntries(entries);
};

export const renameAnimation = (parsed: AnimationMap, from: string, to: string): AnimationMap =>
  Object.fromEntries(
    Object.entries(parsed).map(([key, value]) => [key === from ? to : key, value])
  );

export const removeAnimation = (parsed: AnimationMap, name: string): AnimationMap =>
  Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== name));

/** Fields whose text never names an animation, even when it matches one. */
const OTHER_NAMES = new Set([
  'audio',
  'effect',
  'effectPhase',
  'flags',
  'follow',
  'handler',
  'tween',
  'type',
]);

const mentions = (value: unknown, name: string): boolean => {
  if (typeof value === 'string') return value === name;
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([key, item]) => !OTHER_NAMES.has(key) && mentions(item, name));
};

/** Other animations that name this one, for example as a transition or cancel. */
export const animationsMentioning = (parsed: AnimationMap, name: string): string[] =>
  Object.keys(parsed).filter((key) => key !== name && mentions(parsed[key], name));
