import { patchJson } from '../../patch-json';
import { dataFileKey } from '../../utils';
import { parseAnimationDocument, parseCharacterDocument } from '../parsing';
import type { EntityData } from '../types';
import { assertRoundTrip } from './document-patch';
import { isCharacterDataFile } from '../../app/file-names';

function registrationFor(body: EntityData) {
  if (body.npc) return 'npcNames';
  if (body.type === 2) return 'itemNames';
  if (body.type !== 1) return 'a character module and the roster';
  if (body.projectileKind === 'shot') return 'shotNames';
  if (body.projectileKind === 'burst') return 'burstNames';
  return 'shotNames or burstNames';
}

/** Prepare a new, unregistered pair. Never rename or replace the source. */
export function clonePair(
  files: Map<string, string>,
  source: string,
  animSource: string,
  name: string
) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || /_anim$/i.test(name))
    throw new Error(
      'Start with a letter and use letters, numbers or underscores. The _anim suffix is reserved.'
    );
  const stem = name.toLowerCase();
  const file = stem + '.json';
  const animFile = stem + '_anim.json';
  for (const [key, text] of files) {
    if ([stem, stem + '_anim'].includes(dataFileKey(key)))
      throw new Error('File already exists: ' + key);
    if (isCharacterDataFile(key) && parseCharacterDocument(text).name.toLowerCase() === stem)
      throw new Error('Entity name already exists: ' + name);
  }
  const original = files.get(source);
  const moves = files.get(animSource);
  if (!original || !moves) throw new Error('Save both source files before cloning');
  const body = parseCharacterDocument(original);
  parseAnimationDocument(moves);
  const next = { ...body, name };
  const text = patchJson(original, body, next);
  assertRoundTrip(text, next);
  return { file, animFile, text, moves, registration: registrationFor(body) };
}
