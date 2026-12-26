/**
 * File operations
 * Save animation data to disk via the active storage backend.
 *
 * Strategy: do as little textual change as possible so that JSONC
 * comments and incidental formatting in the on-disk file survive a
 * round-trip. We re-parse the file as it sits on disk, compare each
 * top-level animation key against what's in memory, and use
 * `jsonc-parser.modify()` to surgically replace only the animations
 * that actually changed (or to add/remove entries). Everything
 * outside the touched ranges, including comments, is preserved
 * verbatim.
 */

import * as JSONC from 'jsonc-parser';
import { library } from '../../storage/library';
import { patchJson } from '../../patch-json';
import { parseAnimationDocument } from '../parsing';
import type { AnimationMap } from '../types';

const FORMAT_OPTS: JSONC.FormattingOptions = {
  tabSize: 2,
  insertSpaces: true,
  eol: '\n',
};

/** Pretty-format hurtbubble arrays on one line per (x,y,r,state) row. */
const reformatHurtbubbleArrays = (text: string): string =>
  text.replace(/("hurtbubbles":\s*\[\n)([^\]]*)(\n\s*\])/gm, (_match, head, body, tail) => {
    const compact = (body as string).replace(
      /(\s+-?[\d.]+),\n\s+(-?[\d.]+),\n\s+(-?[\d.]+),\n\s+(-?[\d.]+,?)/g,
      '$1, $2, $3, $4'
    );
    return head + compact + tail;
  });

/** Stable, comparable shape for an animation entry. */
const canonicalize = (v: unknown): string => JSON.stringify(v);

const parseAnimationMap = (text: string): AnimationMap | null => {
  try {
    return parseAnimationDocument(text);
  } catch {
    return null;
  }
};

const renderCleanAnimationFile = (parsed: AnimationMap): string => {
  const out = JSON.stringify(parsed, null, '  ');
  return reformatHurtbubbleArrays(out) + '\n';
};

const keyNode = (text: string, name: string): JSONC.Node | undefined => {
  const root = JSONC.parseTree(text);
  return root?.children?.find((property) => property.children?.[0]?.value === name)?.children?.[0];
};

/**
 * Bring `text` into agreement with `current`, one animation at a time.
 *
 * Only animations that changed are rewritten, which keeps the comments
 * everywhere else. A rename touches just the name. Each edit applies to the
 * result of the one before, since neighbouring entries share their commas.
 */
const patchAnimations = (text: string, original: AnimationMap, current: AnimationMap): string => {
  const set = (name: string, value: unknown, index?: number) => {
    const edits = JSONC.modify(text, [name], value, {
      formattingOptions: FORMAT_OPTS,
      getInsertionIndex: index === undefined ? undefined : () => index,
    });
    text = JSONC.applyEdits(text, edits);
  };
  const removed = new Set(Object.keys(original).filter((name) => !Object.hasOwn(current, name)));
  const renamed = new Set<string>();
  const keys = Object.keys(current);
  const previous = Object.keys(original);
  for (const [index, name] of keys.entries()) {
    if (Object.hasOwn(original, name)) continue;
    const content = canonicalize(current[name]);
    // A self-reference also changes when its move is renamed.
    const old =
      [...removed].find((key) => canonicalize(original[key]) === content) ??
      (removed.size === 1 && previous.length === keys.length && removed.has(previous[index])
        ? previous[index]
        : undefined);
    const node = old === undefined ? undefined : keyNode(text, old);
    if (old === undefined || !node) continue;
    text =
      text.slice(0, node.offset) + JSON.stringify(name) + text.slice(node.offset + node.length);
    text = patchJson(text, original[old], current[name], [name]);
    removed.delete(old);
    renamed.add(name);
  }
  for (const name of removed) set(name, undefined);
  // The entries left are all in `current`, so its order gives each new one its place.
  Object.keys(current).forEach((name, index) => {
    if (renamed.has(name)) return;
    if (!Object.hasOwn(original, name)) set(name, current[name], index);
    else text = patchJson(text, original[name], current[name], [name]);
  });
  return text;
};

/**
 * Render the new file contents for an animation map, preserving JSONC
 * comments from the original file where possible.
 */
export const renderAnimationFile = (
  originalText: string | undefined,
  parsed: AnimationMap
): string => {
  if (originalText) {
    const original = parseAnimationMap(originalText);
    if (!original) {
      return renderCleanAnimationFile(parsed);
    }
    const patched = patchAnimations(originalText, original, parsed);
    if (patched === originalText) return originalText;
    const text = reformatHurtbubbleArrays(patched);
    return text.endsWith('\n') ? text : `${text}\n`;
  }
  // No original text — fall back to a clean stringify.
  return renderCleanAnimationFile(parsed);
};

/**
 * Save current animation data via the active storage backend, preserving
 * JSONC comments from the on-disk file whenever possible.
 */
export const save = async (animFile: string, parsed: AnimationMap): Promise<void> => {
  if (!animFile) return;
  const original = library.get(animFile);
  const text = renderAnimationFile(original, parsed);
  await library.save(animFile, text);
};
