import {
  applyPatch,
  assertRoundTrip,
  type PatchChange,
} from './animator/operations/document-patch';
import { renderAnimationFile } from './animator/operations/file-operations';
import { parseAnimationDocument, parseCharacterDocument } from './animator/parsing';
import { stripDataExtension } from './app/file-names';
import { readProject } from './animator/project';
import { patchJson } from './patch-json';
import { parseStageDocument, renderStageFile } from './stage/document';

export function batch(files: Map<string, string>, operations: unknown) {
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > 100)
    throw new Error('Batch requires 1–100 document edits');
  const project = readProject(files);
  const proposed = new Map(files);
  const summary: { file: string; edits: PatchChange[] }[] = [];
  for (const entry of operations) {
    const { target, field, patch } = entry ?? {};
    if (typeof target !== 'string' || !['body', 'moves', 'stage'].includes(field))
      throw new Error('Expected target, field and patch');
    const targets =
      field === 'stage'
        ? [...project.stages.keys()].filter(
            (file) => target === file || stripDataExtension(file) === target
          )
        : project.pairs
            .filter((p) => p.body.name === target)
            .map((p) => (field === 'moves' ? p.animFile : p.file));
    const file = targets[0];
    const original = proposed.get(file);
    if (targets.length !== 1 || !original) throw new Error('Unknown or ambiguous target ' + target);
    const edits: PatchChange[] = [];
    let text: string;
    let next: object;
    if (field === 'stage') {
      const stage = applyPatch(parseStageDocument(original).document!, patch, edits);
      next = stage;
      text = renderStageFile(original, stage);
    } else if (field === 'moves') {
      const moves = applyPatch(parseAnimationDocument(original), patch, edits);
      next = moves;
      text = renderAnimationFile(original, moves);
    } else {
      const body = parseCharacterDocument(original);
      const updated = applyPatch(body, patch, edits);
      for (const key of ['name', 'type', 'projectileKind', 'npc', 'category'])
        if (updated[key] !== body[key])
          throw new Error('Cannot change ' + key + ' on an existing entity');
      next = updated;
      text = patchJson(original, body, updated);
    }
    assertRoundTrip(text, next);
    proposed.set(file, text);
    summary.push({ file, edits });
  }
  const changes = new Map([...proposed].filter(([file, text]) => files.get(file) !== text));
  return { changes, summary, project: readProject(proposed) };
}
