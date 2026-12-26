/**
 * Lightweight validation for animation data. Catches the mistakes the
 * engine would silently downgrade or refuse (dangling follow refs, mismatched
 * hurtbubble counts, unknown easing functions, and unanchored continuations).
 *
 * Not a substitute for actually loading the file in the game — the
 * engine validates more thoroughly. This is meant to surface issues
 * during authoring while the user is in the editor.
 */

import { objHas, followCandidates } from '../utils';
import {
  AnimationGroups,
  AnimationLists,
  AnimationReferences,
  AnimationTypeNames,
  HitbubbleTypes,
  HurtbubbleStateById,
  HurtbubbleStateId,
  PresenceFlags,
  TweenNames,
} from './schema';
import { bonePointCount } from './rendering/character-info';
import type { Animation, EntityData, Hitbubble, Keyframe } from './types';
import { modelTransformUnknownKeys } from './operations/model-transform-timeline';

export interface LintIssue {
  severity: 'error' | 'warn' | 'info';
  message: string;
  /** Optional keyframe index this issue points at, or `-1` for animation-level. */
  keyframe: number;
}

const knownTweens = new Set(TweenNames);
const knownTypes = new Set<string>(AnimationTypeNames);

/** Flags set to `false` that the game turns on anyway. */
const lintFlags = (
  source: Animation | Keyframe,
  keyframe: number,
  flags: readonly string[]
): LintIssue[] =>
  flags
    .filter((flag) => (source as Record<string, unknown>)[flag] === false)
    .map((flag) => ({
      severity: 'warn',
      keyframe,
      message: `The game applies "${flag}" whenever it is present, even as false. Remove it to turn it off.`,
    }));

/** Animations that a field names but the character does not have. */
const lintReferences = (
  source: Animation | Keyframe,
  keyframe: number,
  names: ReadonlySet<string>
): LintIssue[] => {
  const fields = source as Record<string, unknown>;
  const missing = (
    field: string,
    name: unknown,
    severity: LintIssue['severity'] = 'warn'
  ): LintIssue[] =>
    typeof name !== 'string' || !name || names.has(name)
      ? []
      : [
          {
            severity,
            keyframe,
            message: `"${field}" names a missing animation, "${name}".`,
          },
        ];
  return [
    ...Object.entries(AnimationReferences).flatMap(([field, words]) =>
      field === 'heldAnimation' || words.includes(String(fields[field]))
        ? []
        : missing(field, fields[field])
    ),
    ...AnimationLists.flatMap((field) =>
      Array.isArray(fields[field])
        ? fields[field]
            // `airjump` covers `airjump1`, which only some fighters have.
            .filter((name) => !AnimationGroups.some((group) => String(name).startsWith(group)))
            .flatMap((name) => missing(field, name, 'info'))
        : []
    ),
    ...(fields.redirect && typeof fields.redirect === 'object'
      ? Object.values(fields.redirect).flatMap((name) => missing('redirect', name))
      : []),
  ];
};

/** Problems in one animation. Pass the character's animation names to check references to them. */
export function lintAnimation(
  character: EntityData,
  animation: Animation,
  animationNames?: Iterable<string>
): LintIssue[] {
  const issues: LintIssue[] = [];
  const bonePoints = bonePointCount(character);
  const validFollows = followCandidates(character);
  const names = animationNames && new Set(animationNames);

  // Animation-level checks
  if (animation.type !== undefined && !knownTypes.has(String(animation.type))) {
    issues.push({
      severity: 'warn',
      keyframe: -1,
      message: `Unknown animation type: "${animation.type}" — expected one of ${AnimationTypeNames.join(', ')}.`,
    });
  }
  issues.push(...lintFlags(animation, -1, PresenceFlags.animation));
  if (names) issues.push(...lintReferences(animation, -1, names));

  // Per-keyframe checks
  if (animation.keyframes.length === 0) {
    issues.push({
      severity: 'error',
      keyframe: -1,
      message: 'Animation has no keyframes.',
    });
  } else if (animation.keyframes.length === 1) {
    issues.push({
      severity: 'warn',
      keyframe: -1,
      message: 'Animation has one keyframe and cannot be played as a motion.',
    });
  }
  for (let i = 0; i < animation.keyframes.length; i++) {
    const kf: Keyframe = animation.keyframes[i];

    if (kf.hurtbubbles === true && !animation.keyframes[i - 1]?.hurtbubbles) {
      issues.push({
        severity: 'error',
        keyframe: i,
        message: 'A repeated pose needs hurtbubbles on the preceding keyframe.',
      });
    }
    if (Array.isArray(kf.hurtbubbles)) {
      const points = kf.hurtbubbles.length / 4;
      if (!Number.isInteger(points) || points < bonePoints) {
        issues.push({
          severity: 'error',
          keyframe: i,
          message: `Hurtbubble array has ${kf.hurtbubbles.length} numbers; character needs at least ${bonePoints * 4} (${bonePoints} points × 4 fields).`,
        });
      } else if (animation.interact && points === bonePoints) {
        issues.push({
          severity: 'warn',
          keyframe: i,
          message: `A held opponent follows the last point of the pose, and here that belongs to a bone. Add a point for them after the character's ${bonePoints}.`,
        });
      }
      // unknown state values
      for (let j = 3; j < kf.hurtbubbles.length; j += 4) {
        const s = kf.hurtbubbles[j];
        if (typeof s === 'number' && !HurtbubbleStateById.has(s as HurtbubbleStateId)) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Bubble ${(j - 3) / 4} has unknown state id ${s}.`,
          });
        }
      }
    }

    const hits = Array.isArray(kf.hitbubbles) ? kf.hitbubbles.length > 0 : kf.hitbubbles === true;
    if (i > 0 && i === animation.keyframes.length - 1 && hits) {
      issues.push({
        severity: 'warn',
        keyframe: i,
        message: 'The last keyframe is only a destination, so its hitbubbles never appear.',
      });
    }

    // hitbubble continuation requires a real previous one
    if (kf.hitbubbles === true) {
      if (i === 0) {
        issues.push({
          severity: 'error',
          keyframe: i,
          message: '`hitbubbles: true` on the first keyframe has nothing to continue from.',
        });
      } else {
        // Walk back through continuations to find an array.
        let j = i - 1;
        while (j >= 0 && animation.keyframes[j].hitbubbles === true) j--;
        if (j < 0 || !Array.isArray(animation.keyframes[j]?.hitbubbles)) {
          issues.push({
            severity: 'error',
            keyframe: i,
            message: '`hitbubbles: true` chain has no array predecessor.',
          });
        }
      }
    } else if (Array.isArray(kf.hitbubbles)) {
      for (let h = 0; h < kf.hitbubbles.length; h++) {
        const hb: Hitbubble = kf.hitbubbles[h];
        for (const key of [
          'radius',
          'damage',
          'start',
          'end',
          'x',
          'y',
          'knockback',
          'growth',
          'angle',
        ]) {
          if (hb[key] !== undefined && !Number.isFinite(hb[key]))
            issues.push({
              severity: 'error',
              keyframe: i,
              message: 'Hitbox #' + h + ' needs a finite number for ' + key + '.',
            });
        }
        if (hb.next) {
          if (i === animation.keyframes.length - 1) {
            issues.push({
              severity: 'error',
              keyframe: i,
              message: `Hitbox #${h} has \`next: true\` on the final keyframe.`,
            });
          } else if (animation.keyframes[i + 1].hitbubbles === true) {
            issues.push({
              severity: 'error',
              keyframe: i,
              message: `Hitbox #${h} cannot use \`next: true\` before a \`hitbubbles: true\` continuation.`,
            });
          }
        }
        if (hb.type && !(HitbubbleTypes as readonly string[]).includes(hb.type)) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Hitbox #${h} type "${hb.type}" not recognised.`,
          });
        }
        if (typeof hb.follow === 'string' && hb.follow && !validFollows.has(hb.follow)) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Hitbox #${h} follow target "${hb.follow}" not found on character.`,
          });
        }
        if (typeof hb.follow === 'number' && hb.follow !== 0) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Hitbox #${h} follows point ${hb.follow} by number, which the game ignores. Use a bone's name.`,
          });
        }
        const smear = hb.smear as { follow?: string } | undefined;
        if (
          smear &&
          typeof smear.follow === 'string' &&
          smear.follow &&
          !validFollows.has(smear.follow)
        ) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Hitbox #${h} smear.follow "${smear.follow}" not found on character.`,
          });
        }
        if (typeof hb.radius === 'number' && hb.radius <= 0) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Hitbox #${h} has non-positive radius (${hb.radius}).`,
          });
        }
      }
    }

    if (objHas(kf, 'hurtbubbleModelTransforms')) {
      const data = kf.hurtbubbleModelTransforms;
      if (data === true) {
        let j = i - 1;
        while (j >= 0 && animation.keyframes[j]?.hurtbubbleModelTransforms === true) j--;
        if (
          j < 0 ||
          !animation.keyframes[j] ||
          !objHas(animation.keyframes[j], 'hurtbubbleModelTransforms')
        ) {
          issues.push({
            severity: 'error',
            keyframe: i,
            message: '`hurtbubbleModelTransforms: true` chain has no anchor predecessor.',
          });
        }
      } else if (Array.isArray(data)) {
        const flatNumeric = data.every((value) => typeof value === 'number');
        if (flatNumeric && data.length !== character.hurtbubbles.length * 3) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Flat hurtbubbleModelTransforms has ${data.length} numbers; character expects ${character.hurtbubbles.length * 3} (${character.hurtbubbles.length} bones × 3 fields).`,
          });
        } else if (!flatNumeric && data.length > character.hurtbubbles.length) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Per-bone hurtbubbleModelTransforms has ${data.length} entries; character only has ${character.hurtbubbles.length} bones.`,
          });
        }
      } else {
        const unknown = modelTransformUnknownKeys(character, data);
        for (const key of unknown) {
          issues.push({
            severity: 'warn',
            keyframe: i,
            message: `Model transform target "${key}" not found on character.`,
          });
        }
      }
    }

    // tween must be known
    if (typeof kf.tween === 'string' && kf.tween && !knownTweens.has(kf.tween)) {
      issues.push({
        severity: 'warn',
        keyframe: i,
        message: `Unknown tween "${kf.tween}" — not in the easing table.`,
      });
    }

    issues.push(...lintFlags(kf, i, PresenceFlags.keyframe));
    if (names) issues.push(...lintReferences(kf, i, names));

    if (kf.footTransforms && typeof kf.footTransforms === 'object') {
      for (const name of Object.keys(kf.footTransforms)) {
        if (character.hurtbubbles.some((bone) => bone.name === name)) continue;
        issues.push({
          severity: 'warn',
          keyframe: i,
          message: `Foot "${name}" not found on character.`,
        });
      }
    }

    if (kf.start === 'fireShot') {
      const shot = kf.shot as Record<string, unknown> | undefined;
      if (!Number.isFinite(shot?.speed) || !Number.isFinite(shot?.muzzle))
        issues.push({
          severity: 'error',
          keyframe: i,
          message: 'fireShot needs a numeric shot speed and muzzle offset.',
        });
    }
    // duration sanity
    // The last keyframe is only a destination, so it may take no time.
    const last = i > 0 && i === animation.keyframes.length - 1;
    if (!Number.isSafeInteger(kf.duration) || kf.duration < 0 || (kf.duration === 0 && !last)) {
      issues.push({
        severity: 'error',
        keyframe: i,
        message: `Keyframe duration ${JSON.stringify(kf.duration)} must be a positive integer (zero is allowed for the destination).`,
      });
    }
  }

  return issues;
}
