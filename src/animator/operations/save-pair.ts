import { patchJson } from '../../patch-json';
import { library } from '../../storage/library';
import { parseAnimationDocument, parseCharacterDocument } from '../parsing';
import { dependencyProblems, pairProblems, type Pair, type Problem } from '../project';
import type { EntityData } from '../types';
import { assertRoundTrip } from './document-patch';
import { renderAnimationFile } from './file-operations';

export class InvalidEdit extends Error {}

/** Partial imports can already lack other entities or moves. Reject new failures
 * without making an unrelated animation impossible to edit in such a workspace. */
function validateEdit(
  original: Pair,
  current: Pair,
  bodies: readonly EntityData[],
  bodyChanged: boolean
) {
  const errors = pairProblems(current).filter((issue) => issue.severity === 'error');
  const dependencies = dependencyProblems(current, bodies);
  if (!errors.length && !dependencies.length) return;
  const previous = new Set(
    [...pairProblems(original), ...dependencyProblems(original, bodies)].map((issue) =>
      JSON.stringify(issue)
    )
  );
  const isNew = (issue: Problem) => !previous.has(JSON.stringify(issue));
  const blocking = [
    ...errors.filter((issue) => (issue.file === current.file && bodyChanged) || isNew(issue)),
    ...dependencies.filter(isNew),
  ];
  if (blocking.length) {
    const label = (issue: Problem) =>
      [issue.move, issue.path, issue.message].filter(Boolean).join(' ');
    throw new InvalidEdit(blocking.map(label).join('\n'));
  }
}

/** Render and validate the entire pair before the first write, including for
 * console saves and a rename which has just been committed on blur. */
export async function savePair(
  pair: Pair,
  bodies: readonly EntityData[],
  bodyChanged: boolean,
  movesChanged: boolean
) {
  const { file, animFile, body, moves } = pair;
  const source = library.get(file);
  if (source === undefined) throw new Error('Body file unavailable');
  const originalText = library.get(animFile);
  const original = {
    file,
    animFile,
    body: parseCharacterDocument(source),
    moves: originalText === undefined ? {} : parseAnimationDocument(originalText),
  };
  validateEdit(original, pair, bodies, bodyChanged);
  const bodyText = bodyChanged ? patchJson(source, original.body, body) : undefined;
  const moveText = movesChanged ? renderAnimationFile(originalText, moves) : undefined;
  if (bodyText !== undefined) assertRoundTrip(bodyText, body);
  if (moveText !== undefined) {
    assertRoundTrip(moveText, moves);
    parseAnimationDocument(moveText);
  }

  const version = library.backendVersion;
  const verify = () => {
    if (version !== library.backendVersion) throw new Error('Source changed while saving');
  };
  if (originalText === undefined) await library.verifySources([file], [animFile]);
  else await library.verifySources([file, animFile]);
  verify();
  if (moveText !== undefined) {
    await library.save(animFile, moveText);
    verify();
  }
  if (bodyText === undefined) return;
  try {
    await library.save(file, bodyText);
  } catch (error) {
    // Only roll back our own edit. The backend also compares disk contents
    // before replacement. Uploads are separate downloads with no rollback.
    if (
      moveText !== undefined &&
      originalText !== undefined &&
      version === library.backendVersion &&
      library.kind !== 'upload' &&
      library.get(animFile) === moveText
    ) {
      try {
        await library.save(animFile, originalText);
      } catch (rollback) {
        throw new Error(
          'Check both files. ' +
            String(error) +
            ' Reverting ' +
            animFile +
            ' failed. ' +
            String(rollback)
        );
      }
    }
    throw error;
  }
  verify();
}
