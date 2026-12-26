import { parseJsoncValue } from '../parsing';

/** JSON Pointer paths are unambiguous even when a property contains a dot. */
export const pointer = (parts: (string | number)[]) =>
  parts.map((value) => '/' + String(value).replaceAll('~', '~0').replaceAll('/', '~1')).join('');

const unsafe = new Set(['__proto__', 'prototype', 'constructor']);

export interface PatchChange {
  op: string;
  path: string;
  before?: unknown;
  value?: unknown;
}

function checkNumbers(value: unknown) {
  if (typeof value === 'number' && !Number.isFinite(value))
    throw new Error('Expected finite JSON numbers');
  if (value && typeof value === 'object') Object.values(value).forEach(checkNumbers);
}

// JSON object member order is immaterial. Array order is significant.
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    )
  );
}

export function applyPatch<T extends object>(
  document: T,
  patches: unknown,
  changes?: PatchChange[]
): T {
  if (!Array.isArray(patches) || patches.length === 0)
    throw new Error('Expected a nonempty JSON Patch array');
  const result = structuredClone(document);
  for (const patch of patches) {
    const { op, path, value } = patch ?? {};
    if (
      !['add', 'replace', 'remove', 'test'].includes(op) ||
      typeof path !== 'string' ||
      !path.startsWith('/') ||
      /~(?![01])/.test(path)
    )
      throw new Error('Expected add, replace, remove or test with a JSON Pointer path');
    if (op !== 'remove' && value === undefined) throw new Error('Missing value for ' + path);
    checkNumbers(value);
    const parts = path
      .slice(1)
      .split('/')
      .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
    let parent: unknown = result;
    for (const [i, key] of parts.entries()) {
      if (unsafe.has(key) || parent === null || typeof parent !== 'object')
        throw new Error('Invalid path ' + path);
      const obj = parent as Record<string, unknown>;
      const last = i === parts.length - 1;
      const insert = last && op === 'add';
      if (
        Array.isArray(parent) &&
        !(insert && key === '-') &&
        (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > parent.length)
      )
        throw new Error('Invalid array index at ' + path);
      if (!insert && !Object.hasOwn(obj, key)) throw new Error('Missing field ' + path);
      if (!last) {
        parent = obj[key];
        continue;
      }
      if (changes && op !== 'test')
        changes.push({
          op,
          path,
          before:
            (insert && Array.isArray(parent)) || !Object.hasOwn(obj, key)
              ? undefined
              : structuredClone(obj[key]),
          value: op === 'remove' ? undefined : value,
        });
      if (op === 'test') {
        if (!sameValue(obj[key], value)) throw new Error('Precondition failed at ' + path);
      } else if (Array.isArray(parent) && op === 'add') {
        parent.splice(key === '-' ? parent.length : Number(key), 0, structuredClone(value));
      } else if (op === 'remove') {
        if (Array.isArray(parent)) parent.splice(Number(key), 1);
        else delete obj[key];
      } else obj[key] = structuredClone(value);
    }
  }
  return result;
}

/** Reject keys or non-finite values that cannot round-trip through the game's JSONC reader. */
export function assertRoundTrip(text: string, expected: unknown) {
  checkNumbers(expected);
  const decoded = parseJsoncValue(text);
  if (!sameValue(decoded, expected))
    throw new Error('Edited data did not round-trip. No file written.');
}
