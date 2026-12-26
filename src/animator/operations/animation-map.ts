/** Adding, renaming and removing whole animations. Each returns a new map in file order. */

import { AnimationGroups, AnimationLists, AnimationReferences } from '../schema';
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

export const removeAnimation = (parsed: AnimationMap, name: string): AnimationMap =>
  Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== name));

export interface MoveLink {
  target: string;
  field: string;
  keyframe: number;
}

/** Only local targets. Redirect keys are controller requests and heldAnimation runs on the opponent. */
const visitTargets = (animation: Animation, visit: (link: MoveLink) => string) => {
  const scan = (fields: Record<string, unknown>, keyframe: number) => {
    for (const [field, reserved] of Object.entries(AnimationReferences)) {
      const target = fields[field];
      if (
        field === 'heldAnimation' ||
        typeof target !== 'string' ||
        !target ||
        reserved.includes(target)
      )
        continue;
      const next = visit({ target, field, keyframe });
      if (next !== target) fields[field] = next;
    }
    for (const field of [...AnimationLists, 'cancelAs']) {
      const list = fields[field];
      if (!Array.isArray(list)) continue;
      list.forEach((target, i) => {
        if (typeof target !== 'string' || AnimationGroups.some((group) => group === target)) return;
        const next = visit({ target, field: field + '[' + i + ']', keyframe });
        if (next !== target) list[i] = next;
      });
    }
    const redirect = fields.redirect;
    if (redirect && typeof redirect === 'object') {
      for (const [key, target] of Object.entries(redirect)) {
        if (typeof target !== 'string' || !target) continue;
        const next = visit({ target, field: 'redirect.' + key, keyframe });
        if (next !== target) (redirect as Record<string, unknown>)[key] = next;
      }
    }
  };
  scan(animation, -1);
  animation.keyframes.forEach(scan);
};

export const moveLinks = (animation: Animation): MoveLink[] => {
  const links: MoveLink[] = [];
  visitTargets(animation, (link) => {
    links.push(link);
    return link.target;
  });
  return links;
};

export const animationsMentioning = (parsed: AnimationMap, name: string): string[] =>
  Object.keys(parsed).filter(
    (key) => key !== name && moveLinks(parsed[key]).some((link) => link.target === name)
  );

export const renameAnimation = (parsed: AnimationMap, from: string, to: string): AnimationMap => {
  if (!Object.hasOwn(parsed, from) || !to.trim() || Object.hasOwn(parsed, to) || to === '__proto__')
    throw new Error('Choose an unused animation name');
  return Object.fromEntries(
    Object.entries(parsed).map(([key, value]) => {
      let updated = value;
      if (moveLinks(value).some((link) => link.target === from)) {
        updated = structuredClone(value);
        visitTargets(updated, (link) => (link.target === from ? to : link.target));
      }
      return [key === from ? to : key, updated];
    })
  );
};

export const bodyLinks = (body: EntityData): { field: string; target: string }[] => {
  const grip = body.itemGrip as Record<string, unknown> | undefined;
  return Object.entries({
    defaultAnimation: body.defaultAnimation,
    'itemGrip.forward': grip?.forward,
    'itemGrip.up': grip?.up,
  }).flatMap(([field, target]) =>
    typeof target === 'string' && target ? [{ field, target }] : []
  );
};

export const renameBodyLinks = (body: EntityData, from: string, to: string): EntityData => {
  const links = bodyLinks(body).filter((link) => link.target === from);
  if (!links.length) return body;
  const next = structuredClone(body);
  for (const { field } of links) {
    if (field === 'defaultAnimation') next.defaultAnimation = to;
    else (next.itemGrip as Record<string, unknown>)[field.split('.')[1]] = to;
  }
  return next;
};
