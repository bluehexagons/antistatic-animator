/** Data-only entry point for local authoring scripts and agents. */
import { auditStages } from './stage-audit';
import { analyze } from './animator/operations/analysis';
import { audit } from './audit';
import { batch } from './batch';
import { registration } from './registration';
import { entityLinks } from './animator/project';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { clonePair } from './animator/operations/clone-pair';
import { stripDataExtension } from './app/file-names';
import {
  bodyLinks,
  moveLinks,
  renameAnimation,
  renameBodyLinks,
} from './animator/operations/animation-map';
import {
  applyPatch,
  assertRoundTrip,
  type PatchChange,
} from './animator/operations/document-patch';
import { frameData, moveEvents, sampleFrame } from './animator/operations/frame-data';
import { renderAnimationFile } from './animator/operations/file-operations';
import {
  kindOf,
  matchesRow,
  projectRows,
  readProject,
  requiredMoves,
  type Pair,
} from './animator/project';
import { patchJson } from './patch-json';
import { renderStageFile } from './stage/document';
import { writeFileAtomic } from './storage/atomic-write';

const help = {
  usage: 'npm run --silent author -- COMMAND --game GAME_ROOT',
  commands: [
    'list',
    'find TEXT',
    'check [ENTITY | stages/NAME]',
    'inspect ENTITY [MOVE]',
    'inspect stages/NAME',
    'frame ENTITY MOVE FRAME',
    'patch ENTITY body|moves PATCH',
    'patch stages/NAME stage PATCH',
    'rename ENTITY MOVE NEW_NAME',
    'clone ENTITY NEW_NAME',
    'register ENTITY TEMPLATE',
    'references ENTITY',
    'audit [ENTITY]',
    'analyze ENTITY MOVE',
    'batch JSON',
  ],
  flags: [
    '--kind fighter|item|npc|projectile|stage',
    '--strict (include warnings as failures)',
    '--expect REVISION',
    '--write',
  ],
  notes: [
    'Frames start at 1. JSON paths and keyframe indices start at 0.',
    'PATCH is a JSON Patch array (test, add, replace, remove) or - for stdin.',
    'Edits are dry runs unless --write is present. Clone makes an unregistered file pair.',
    'Register previews changes to game TypeScript. Use the original registered template.',
    'Batch accepts [{target,field,patch}, ...] or - for stdin. Stage targets use stages/NAME.',
  ],
};

function workspace(root: string) {
  const files = new Map<string, string>();
  const paths = new Map<string, string>();
  for (const [prefix, folder] of [
    ['', 'app/characters/data'],
    ['stages/', 'app/assets/stages'],
  ]) {
    const directory = join(root, folder);
    if (!existsSync(directory)) continue;
    if (realpathSync(directory) !== directory)
      throw new Error('Refusing linked data directory ' + folder);
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name, 'en')
    )) {
      if (!/\.jsonc?$/i.test(entry.name)) continue;
      if (!entry.isFile()) throw new Error('Expected a regular file at ' + entry.name);
      const file = prefix + entry.name;
      const path = join(directory, entry.name);
      paths.set(file, path);
      files.set(file, readFileSync(path, 'utf8'));
    }
  }
  if (!files.size) throw new Error('No character or stage data under ' + root);
  return { files, paths };
}

const revision = (files: Map<string, string>, names: string[]) =>
  createHash('sha256')
    .update(JSON.stringify(names.map((name) => [name, files.get(name)])))
    .digest('hex');

function commit(
  paths: Map<string, string>,
  files: Map<string, string>,
  changes: Map<string, string>,
  read: string[]
) {
  const saved: string[] = [];
  const verify = (name: string) => {
    const path = paths.get(name);
    if (!path || !lstatSync(path).isFile() || readFileSync(path, 'utf8') !== files.get(name))
      throw new Error('Source changed, read it again: ' + name);
  };
  read.forEach(verify);
  try {
    for (const [name, content] of changes) {
      const path = paths.get(name)!;
      if (files.has(name)) {
        verify(name);
        writeFileAtomic(path, content);
      } else writeFileSync(path, content, { flag: 'wx' });
      saved.push(name);
    }
  } catch (error) {
    // A pair can span two files. Undo our first write only if it is still ours.
    for (const name of saved.reverse()) {
      const path = paths.get(name)!;
      if (readFileSync(path, 'utf8') !== changes.get(name)) continue;
      if (files.has(name)) writeFileAtomic(path, files.get(name)!);
      else unlinkSync(path);
    }
    throw error;
  }
}

const details = (pair: Pair, name: string) => {
  if (!Object.hasOwn(pair.moves, name))
    throw new Error('Unknown move ' + name + ' for ' + pair.body.name);
  const animation = pair.moves[name];
  const incoming = Object.entries(pair.moves).flatMap(([move, entry]) =>
    moveLinks(entry)
      .filter((link) => link.target === name)
      .map((link) => ({ move, ...link }))
  );
  return {
    name,
    animation,
    frames: frameData(animation),
    handlers: moveEvents(animation),
    outgoing: moveLinks(animation),
    incoming,
    bodyReferences: bodyLinks(pair.body).filter((ref) => ref.target === name),
  };
};

export async function author(args: string[], cwd: string) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      game: { type: 'string' },
      kind: { type: 'string' },
      strict: { type: 'boolean' },
      expect: { type: 'string' },
      write: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, target, field, argument] = positionals;
  if (!command || values.help || command === 'help') return { ok: true, ...help };
  const counts: Record<string, number[]> = {
    list: [1],
    find: [2],
    check: [1, 2],
    inspect: [2, 3],
    frame: [4],
    patch: [4],
    rename: [4],
    clone: [3],
    register: [3],
    references: [2],
    audit: [1, 2],
    analyze: [3],
    batch: [2],
  };
  if (!Object.hasOwn(counts, command) || !counts[command].includes(positionals.length))
    throw new Error('Invalid command or arguments. Use author --help.');
  if (values.write && !['patch', 'rename', 'clone', 'batch', 'register'].includes(command))
    throw new Error('--write requires an edit command');
  if (
    values.kind &&
    (!['list', 'find'].includes(command) ||
      !['fighter', 'item', 'npc', 'projectile', 'stage'].includes(values.kind))
  )
    throw new Error('Invalid --kind. See author --help.');
  const root = realpathSync(resolve(cwd, values.game ?? '../antistatic'));
  const { files, paths } = workspace(root);
  const project = readProject(files);
  const { pairs, stages, problems } = project;
  const fails = (issue: { severity: string }) =>
    issue.severity === 'error' || (values.strict && issue.severity === 'warn');
  const guarded = (
    changes: Map<string, string>,
    summary: unknown,
    problems: typeof project.problems
  ) => {
    const read = [...files.keys()];
    const current = createHash('sha256')
      .update(revision(files, read))
      .update(JSON.stringify([...changes]))
      .digest('hex');
    if ((values.write || values.expect !== undefined) && values.expect !== current)
      throw new Error('Revision changed or missing. Preview and supply --expect.');
    const ok = !problems.some(fails);
    const written = Boolean(ok && values.write && changes.size);
    if (written) commit(paths, files, changes, read);
    return { ok, revision: current, written, changes: [...changes.keys()], summary, problems };
  };
  if (command === 'check')
    await auditStages(
      root,
      project,
      target ? [target, target + '.json', target + '.jsonc'] : undefined
    );
  if (command === 'audit') {
    const selected = target ? pairs.filter((p) => p.body.name === target) : pairs;
    if (!selected.length) throw new Error('Unknown entity');
    const results = audit(root, selected);
    return { ok: results.every((r) => r.issues.length === 0), results };
  }
  if (command === 'batch') {
    const plan = batch(files, JSON.parse(target === '-' ? readFileSync(0, 'utf8') : target));
    const proposed = plan.project;
    await auditStages(root, proposed, [...plan.changes.keys()]);
    return guarded(plan.changes, plan.summary, proposed.problems);
  }
  if (command === 'list') {
    const entries = [
      ...pairs.map(({ body, file, animFile, moves }) => ({
        name: body.name,
        kind: kindOf(body),
        file,
        animFile,
        moves: Object.keys(moves).length,
        revision: revision(files, [file, animFile]),
      })),
      ...Array.from(stages.keys(), (file) => ({
        name: stripDataExtension(file),
        kind: 'stage',
        file,
        revision: revision(files, [file]),
      })),
    ].filter((row) => !values.kind || row.kind === values.kind);
    return { ok: true, entries, problems };
  }
  if (command === 'find')
    return {
      ok: true,
      results: projectRows(project).filter(
        (row) => (!values.kind || values.kind === row.kind) && matchesRow(row, target)
      ),
      problems,
    };
  if (command === 'check' && !target)
    return { ok: !problems.some(fails), entities: pairs.length, stages: stages.size, problems };
  const match = (file: string) => target === file || stripDataExtension(file) === target;
  const stage = [...stages.keys()].find(match);
  const candidates = pairs.filter((p) => match(p.file) || p.body.name === target);
  const pair = candidates[0];
  if (candidates.length > 1) throw new Error('Ambiguous entity ' + target);
  if (!stage && !pair) {
    const errors = problems.filter(
      (p) => match(p.file) || match(p.file.replace(/_anim(?=\.jsonc?$)/, ''))
    );
    if (errors.length) return { ok: false, problems: errors };
    throw new Error('Unknown entity or stage ' + target);
  }
  if (command === 'register') {
    const template = pairs.find((p) => p.body.name === field);
    if (!pair || !template) throw new Error('Choose the destination and its registered template');
    const plan = registration(root, pair, template);
    for (const [key, text] of plan.files) files.set(key, text);
    for (const [key, path] of plan.paths) paths.set(key, path);
    return guarded(plan.changes, plan.edits, problems);
  }
  if (command === 'references' && pair) {
    const references = entityLinks(pairs, pair.body.name);
    return {
      ok: true,
      references,
      registry: audit(root, [pair])[0],
      callbacks: Object.entries(pair.moves).flatMap(([move, m]) =>
        moveEvents(m).map((e) => ({ move, ...e }))
      ),
      registration: kindOf(pair.body),
      required: requiredMoves(pair.body),
    };
  }
  if (command === 'analyze' && pair)
    return { ok: true, ...analyze(pair.body, details(pair, field).animation) };
  const read = stage ? [stage] : [pair.file, pair.animFile];
  const current = revision(files, read);
  if (values.expect !== undefined && current !== values.expect)
    throw new Error('Revision changed. Inspect the current files before editing.');
  const scoped = problems.filter((p) => read.includes(p.file));
  const result = { ok: true, revision: current, files: read, problems: scoped };
  if (command === 'check') return { ...result, ok: !scoped.some(fails) };
  if (command === 'inspect') {
    if (stage && field) throw new Error('A stage has no character moves');
    if (stage) return { ...result, stage: stages.get(stage) };
    if (field) return { ...result, move: details(pair, field) };
    return {
      ...result,
      body: pair.body,
      required: requiredMoves(pair.body),
      moves: Object.entries(pair.moves).map(([name, move]) => ({
        name,
        type: move.type,
        ...frameData(move),
        handlers: moveEvents(move),
      })),
    };
  }
  if (stage && (command !== 'patch' || field !== 'stage'))
    throw new Error('Use patch stages/NAME stage PATCH');
  if (command === 'frame')
    return {
      ...result,
      ...sampleFrame(pair.body, details(pair, field).animation, Number(argument)),
    };
  if (!stage && !files.has(pair.animFile)) return { ...result, ok: false, written: false };
  const changes = new Map<string, string>();
  const change = (file: string, text: string, value: unknown) => {
    assertRoundTrip(text, value);
    if (text !== files.get(file)) changes.set(file, text);
  };
  let summary: unknown;
  if (command === 'patch') {
    const patch = JSON.parse(argument === '-' ? readFileSync(0, 'utf8') : argument);
    const edits: PatchChange[] = [];
    summary = edits;
    if (stage) {
      const next = applyPatch(stages.get(stage)!, patch, edits);
      change(stage, renderStageFile(files.get(stage), next), next);
    } else if (field === 'body') {
      const body = applyPatch(pair.body, patch, edits);
      for (const key of ['name', 'type', 'projectileKind', 'npc', 'category'])
        if (body[key] !== pair.body[key])
          throw new Error('Cannot change ' + key + ' on an existing entity');
      change(pair.file, patchJson(files.get(pair.file)!, pair.body, body), body);
    } else if (field === 'moves') {
      const moves = applyPatch(pair.moves, patch, edits);
      change(pair.animFile, renderAnimationFile(files.get(pair.animFile), moves), moves);
    } else throw new Error('Patch target must be body, moves or stage');
  } else if (command === 'rename') {
    if (requiredMoves(pair.body).includes(field)) throw new Error('The game requires ' + field);
    const moves = renameAnimation(pair.moves, field, argument);
    const body = renameBodyLinks(pair.body, field, argument);
    change(pair.animFile, renderAnimationFile(files.get(pair.animFile), moves), moves);
    if (body !== pair.body)
      change(pair.file, patchJson(files.get(pair.file)!, pair.body, body), body);
    summary = {
      from: field,
      to: argument,
      updated: Object.keys(moves).filter((name) => moves[name] !== pair.moves[name]),
      review: 'Check names in game code and other entities.',
    };
  } else {
    const { file, animFile, text, moves, registration } = clonePair(
      files,
      pair.file,
      pair.animFile,
      field
    );
    for (const name of [file, animFile]) paths.set(name, join(root, 'app/characters/data', name));
    changes.set(file, text);
    changes.set(animFile, moves);
    summary = {
      from: pair.body.name,
      name: field,
      registration,
      review: 'Register in the game. Review inherited labels, models, handlers and spawn targets.',
    };
  }
  const proposed = new Map([...files, ...changes]);
  const relevant = [...new Set([...read, ...changes.keys()])];
  const updated = readProject(proposed);
  if (stage) await auditStages(root, updated, [stage]);
  const issues = updated.problems.filter((p) => relevant.includes(p.file));
  const ok = !issues.some(fails);
  const written = Boolean(ok && values.write && changes.size);
  if (written) commit(paths, files, changes, read);
  return {
    ok,
    written,
    revision: current,
    nextRevision: revision(proposed, command === 'clone' ? [...changes.keys()] : read),
    changes: [...changes.keys()],
    summary,
    problems: issues,
  };
}
