/**
 * Character introspection helpers.
 *
 * Derives display + editing metadata from the character's bone rig:
 *  - which flat hurtbubble indices carry a named-bubble alias
 *    (`headbubble`, `corebubble`, …)
 *  - a human label for each bubble index (bone endpoints + aliases)
 *  - the 3D model name(s) attached to each bone via its prefab
 *  - left/right bone pairings used by the mirror tool
 *
 * Keep this pure (no React / DOM) so it can be unit-tested directly.
 */

import type { Animation, EntityData, HurtbubbleData } from '../types';

/** Map a flat bubble index to the character's named-bubble aliases.
 *  `character.headbubble = 3` → index 3 is labelled "head". */
export const namedBubbleAliases = (character: EntityData): Map<number, string[]> => {
  const out = new Map<number, string[]>();
  for (const k of Object.getOwnPropertyNames(character)) {
    if (!k.endsWith('bubble')) continue;
    const v = (character as Record<string, unknown>)[k];
    if (typeof v !== 'number') continue;
    // Strip the trailing "bubble" for a tidier label ("headbubble" → "head").
    const label = k.endsWith('bubble') && k.length > 6 ? k.slice(0, -6) : k;
    const list = out.get(v) ?? [];
    list.push(label);
    out.set(v, list);
  }
  return out;
};

/** Points the bones use. A pose can hold more. */
export const bonePointCount = (character: EntityData): number =>
  character.hurtbubbles.reduce((count, { i1, i2 }) => Math.max(count, i1 + 1, i2 + 1), 0);

/** Radii as the game draws them, for a pose shown in its authored positions.
 *  The game multiplies positions by `skeletonScale`, hurtbubble radii by
 *  `bubbleScale` and hitbubble radii by the root of `skeletonScale`. */
export const radiusScales = (character: EntityData): { hurt: number; hit: number } => {
  const skeleton = Number(character.skeletonScale) || 1;
  const bubble = Number(character.bubbleScale) || 1;
  return { hurt: bubble / skeleton, hit: 1 / Math.sqrt(skeleton) };
};

/** The full-energy shield in the same units. Its position is not scaled with the skeleton. */
export const shieldCapsule = (character: EntityData) => {
  const read = (key: string): number => Number(character[key]) || 0;
  const skeleton = read('skeletonScale') || 1;
  const at = (key: string) => read(key) / skeleton;
  return {
    x: at('shieldX'),
    y: at('shieldY'),
    x2: at('shieldX2'),
    y2: at('shieldY2'),
    radius: (read('shieldMinSize') + read('shieldGrowth') + 1) * Math.sqrt(skeleton),
  };
};

/** Label for the point that carries a held opponent. */
export const heldLabel = 'held';

/** While a fighter holds or throws, the game places the opponent at the last
 *  point of the pose. Returns -1 when no point is set aside for that. */
export const heldPoint = (
  character: EntityData,
  animation: Animation,
  pose: readonly number[]
): number => {
  const last = Math.floor(pose.length / 4) - 1;
  return animation.interact && last >= bonePointCount(character) ? last : -1;
};

/** Human-readable label for a flat bubble index: named-bubble aliases take
 *  priority, otherwise the owning bone's name (with `2` suffix for the i2
 *  endpoint). Returns `null` when the index isn't referenced by any bone. */
export const bubbleLabels = (character: EntityData): Map<number, string> => {
  const aliases = namedBubbleAliases(character);
  const out = new Map<number, string>();
  character.hurtbubbles.forEach((bone) => {
    if (!out.has(bone.i1)) out.set(bone.i1, bone.name);
    if (bone.i2 !== bone.i1 && !out.has(bone.i2)) out.set(bone.i2, `${bone.name}2`);
  });
  // Number the points no bone names.
  for (let i = 0; i < bonePointCount(character); i++) {
    if (!out.has(i)) out.set(i, String(i));
  }
  // Aliases win over derived bone names.
  for (const [idx, names] of aliases) {
    out.set(idx, names.join('/'));
  }
  return out;
};

/** Swap a left/right side token at the start of a bone or follow name.
 *  Handles `r`/`l` single-letter prefixes (rfoot→lfoot), `right`/`left`
 *  words (rightHand→leftHand), preserving case of the first character.
 *  Returns the input unchanged when no side token is present. */
export const mirrorName = (name: string): string => {
  // Full-word "right" / "left" (case-sensitive to avoid collision with r/l prefix)
  if (name.startsWith('right')) return 'left' + name.slice(5);
  if (name.startsWith('Right')) return 'Left' + name.slice(5);
  if (name.startsWith('left')) return 'right' + name.slice(4);
  if (name.startsWith('Left')) return 'Right' + name.slice(4);
  // Single-letter side prefix immediately followed by a word char (rfoot, lLeg, Rfoot, Lfoot).
  if (/^r[a-zA-Z]/.test(name)) return 'l' + name.slice(1);
  if (/^R[a-zA-Z]/.test(name)) return 'L' + name.slice(1);
  if (/^l[a-zA-Z]/.test(name)) return 'r' + name.slice(1);
  if (/^L[a-zA-Z]/.test(name)) return 'R' + name.slice(1);
  return name;
};

/** Build the flat-index permutation that swaps left/right bubbles when an
 *  animation is mirrored. `perm[a]` is the bubble index whose (negated-x)
 *  data should land at index `a`. Centre/unpaired bubbles map to themselves. */
export const mirrorBubblePermutation = (character: EntityData): number[] => {
  const bones = character.hurtbubbles;
  const byName = new Map<string, HurtbubbleData>();
  for (const b of bones) byName.set(b.name, b);

  let max = -1;
  for (const b of bones) max = Math.max(max, b.i1, b.i2);
  const perm = Array.from({ length: max + 1 }, (_, i) => i);

  for (const b of bones) {
    const partner = byName.get(mirrorName(b.name));
    if (!partner || partner === b) continue;
    perm[b.i1] = partner.i1;
    perm[b.i2] = partner.i2;
  }
  return perm;
};

/** Model name(s) attached to a bone via its prefab, joined for display. */
export const boneModelLabel = (bone: HurtbubbleData): string | null => {
  const models = bone.prefab?.models;
  if (!Array.isArray(models) || models.length === 0) return null;
  const names = models.map((m) => m?.name).filter((n): n is string => !!n);
  return names.length ? names.join(', ') : null;
};
