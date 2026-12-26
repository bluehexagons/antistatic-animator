/** Read a workspace as data. No game modules run during search, lint or edits. */
import {
  findAnimationFile,
  isCharacterDataFile,
  isStageDataFile,
  stripDataExtension,
} from '../app/file-names';
import { parseStageDocument, stageSceneItems, validateStageDocument } from '../stage/document';
import type { StageDocument, StageSelection } from '../stage/types';
import { dataFileKey } from '../utils';
import { parseAnimationDocument, parseCharacterDocument } from './parsing';
import { lintAnimation, type LintIssue } from './lint';
import { bodyLinks, moveLinks } from './operations/animation-map';
import { frameData, moveEvents } from './operations/frame-data';
import type { AnimationMap, EntityData } from './types';

export const kindOf = (body: EntityData) =>
  body.npc
    ? 'npc'
    : body.type === 2 || body.category
      ? 'item'
      : body.type === 1
        ? 'projectile'
        : 'fighter';
export type Kind = ReturnType<typeof kindOf> | 'stage';
export interface Pair {
  file: string;
  animFile: string;
  body: EntityData;
  moves: AnimationMap;
}
export interface Problem extends LintIssue {
  file: string;
  move?: string;
  path?: string;
}
export interface Project {
  pairs: Pair[];
  stages: Map<string, StageDocument>;
  problems: Problem[];
}

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function requiredMoves(body: EntityData): string[] {
  switch (kindOf(body)) {
    case 'projectile':
      return ['airborne'];
    case 'item':
      return [
        'airborne',
        'idle',
        'airborne-cancel',
        'held',
        ...(body.category === 'consumable' ? [] : ['tossed', 'thrown']),
        ...(body.category === 'throwable' && body.spikes ? ['laid', 'stuck'] : []),
        ...(body.category === 'throwable' && body.trap ? ['armed'] : []),
        ...(body.category === 'container' && body.prints ? ['printing'] : []),
      ];
    case 'npc': {
      const brain = record(body.brain).kind;
      return [
        'idle',
        'move',
        'airborne',
        'airborne-cancel',
        'hit',
        'airhit',
        'arrive',
        'leave',
        'defeated',
        ...(brain === 'still' ? [] : ['attack']),
        ...(brain === 'guard' ? ['quick', 'call'] : []),
        ...(body.hurtbubbles.some((b) => !record(b).ungrabbable)
          ? ['held', 'heldpivot', 'released', 'airreleased']
          : []),
      ];
    }
    default:
      // The game derives item actions from these poses and falls back to
      // idle for characters without an explicit opening move.
      return body.itemGrip
        ? ['idle', 'airborne', 'crouched']
        : body.defaultAnimation
          ? []
          : ['idle'];
  }
}

export function bodyProblems(body: EntityData, moves: AnimationMap, file: string): Problem[] {
  const issues: Problem[] = [];
  const error = (path: string, message: string) =>
    issues.push({ file, path, message, severity: 'error', keyframe: -1 });
  const numeric = (fields: string, object: Record<string, unknown> = body, prefix = '') => {
    for (const key of fields.split(' '))
      if (!Number.isFinite(object[key])) error(prefix + key, 'Expected a number');
  };
  const positiveInt = (path: string, value: unknown) => {
    if (!Number.isSafeInteger(value) || Number(value) < 1)
      error(path, 'Expected a positive integer');
  };
  const vector = (path: string, value: unknown, size: number) => {
    if (!Array.isArray(value) || value.length !== size || !value.every(Number.isFinite))
      error(path, 'Expected ' + size + ' numbers');
  };
  const weights = (path: string, entries: unknown) => {
    if (
      !Array.isArray(entries) ||
      entries.some((e) => !Number.isFinite(record(e).weight) || Number(record(e).weight) < 0) ||
      !entries.some((e) => Number(record(e).weight) > 0)
    )
      error(path, 'Expected non-negative weights with at least one positive entry');
  };
  if (
    body.projectileKind !== undefined &&
    (body.type !== 1 || (body.projectileKind !== 'shot' && body.projectileKind !== 'burst'))
  )
    error('projectileKind', 'Expected shot or burst on a projectile');
  if (
    body.defaultAnimation !== undefined &&
    (typeof body.defaultAnimation !== 'string' || !body.defaultAnimation.trim())
  )
    error('defaultAnimation', 'Expected an animation name');
  if (body.itemGrip) {
    const grip = record(body.itemGrip);
    for (const key of ['x', 'y']) if (grip[key] !== undefined) numeric(key, grip, 'itemGrip.');
    for (const key of ['forward', 'up'])
      if (typeof grip[key] !== 'string' || !grip[key])
        error('itemGrip.' + key, 'Expected a throw pose animation');
    const opening = moves.idle?.keyframes[0]?.hurtbubbles;
    if (
      !Number.isSafeInteger(grip.point) ||
      Number(grip.point) < 0 ||
      (Array.isArray(opening) && Number(grip.point) * 4 >= opening.length)
    )
      error('itemGrip.point', 'Expected a point in the idle pose');
  }
  if (body.npc || kindOf(body) === 'item') numeric('width height');
  for (const field of ['width', 'height', 'bubbleScale', 'skeletonScale']) {
    if (field in body && !(Number.isFinite(body[field]) && Number(body[field]) > 0))
      error(field, 'Expected a positive number');
  }
  for (const link of bodyLinks(body)) {
    if (!Object.hasOwn(moves, link.target))
      error(link.field, 'Missing animation "' + link.target + '"');
  }
  if (body.npc) {
    if (!Number.isFinite(body.health) || Number(body.health) < 0)
      error('health', 'Expected non-negative health');
    if (body.type !== 0 || body.npc !== true) error('npc', 'Expected a character with npc enabled');
    numeric('walkSpeed fallSpeed weight');
    const brain = record(body.brain);
    const { kind } = brain;
    if (kind !== 'still') numeric('sight pace cooldown', brain, 'brain.');
    if (kind === 'hover') numeric('range', brain, 'brain.');
    if (kind === 'patrol' || kind === 'guard') numeric('reach', brain, 'brain.');
    if (kind === 'guard') {
      numeric('limit cooldown distance bed', record(brain.calls), 'brain.calls.');
      numeric('always chance cooldown', record(brain.quick), 'brain.quick.');
    }
    if (!['patrol', 'hover', 'guard', 'still'].includes(String(kind)))
      error('brain.kind', 'Unknown NPC behavior');
    if ((kind === 'hover' || body.altitude !== undefined) && !Number.isFinite(body.altitude))
      error('altitude', 'Expected a numeric altitude');
  }
  if (kindOf(body) === 'item') {
    if (
      body.type !== 2 ||
      !['throwable', 'container', 'actionable', 'consumable'].includes(String(body.category))
    )
      error('category', 'Expected an item with a known category');
    // Two dedicated actions supply templates to every fighter.
    const actionKind = record(body.action).kind;
    const template =
      body.name === 'RamStick' ? 'swing' : body.name === 'BiosChip' ? 'summon' : undefined;
    if (template && (body.category !== 'actionable' || actionKind !== template))
      error('action.kind', body.name + ' requires the ' + template + ' action');
    if (!template && (actionKind === 'swing' || actionKind === 'summon'))
      issues.push({
        file,
        path: 'action.kind',
        severity: 'warn',
        keyframe: -1,
        message: 'The game needs a dedicated ' + actionKind + ' template for ' + body.name,
      });
    numeric('spawnWeight');
    vector('color', body.color, 4);
    if (body.category !== 'consumable') numeric('tossSpeed throwSpeed durability');
    const model = record(body.model);
    numeric('base', model, 'model.');
    if (model.grip !== undefined) vector('model.grip', model.grip, 2);
    if (
      model.parts !== undefined &&
      (!Array.isArray(model.parts) || model.parts.some((p) => typeof p !== 'string' || !p.trim()))
    )
      error('model.parts', 'Expected model part names');
    if (body.category === 'container') {
      if (body.prints) {
        // One model per movable part in printer-rendering.ts.
        if (!Array.isArray(model.parts) || model.parts.length !== 5)
          error('model.parts', 'The printer needs five moving parts');
        const prints = record(body.prints);
        for (const key of ['count', 'open', 'each', 'finish'])
          positiveInt('prints.' + key, prints[key]);
        weights('prints.menu', prints.menu);
      } else {
        weights('contents', body.contents);
        if (Array.isArray(body.contents))
          body.contents.forEach((e, i) => {
            if (!Array.isArray(record(e).items))
              error('contents.' + i + '.items', 'Expected an item list');
          });
      }
    }
    if (
      typeof model.name !== 'string' ||
      !model.name ||
      !Number.isFinite(model.scale) ||
      Number(model.scale) <= 0
    )
      error('model', 'A model needs a name and positive scale');
    if (body.category === 'actionable') {
      positiveInt('charges', body.charges);
      const action = record(body.action);
      if (action.kind === 'fire') {
        const shot = record(action.projectile);
        numeric('speed', shot, 'action.projectile.');
        vector('action.projectile.muzzle', shot.muzzle, 2);
      }
      if (action.kind === 'swing') {
        numeric('reach radius', action, 'action.');
        if (Number(action.radius) <= 0) error('action.radius', 'Expected a positive radius');
        for (const hit of ['swing', 'smash'])
          numeric('damage angle knockback growth', record(action[hit]), 'action.' + hit + '.');
      }
      if (action.kind === 'summon') {
        weights('action.boots', action.boots);
        numeric('stay distance', action, 'action.');
      }
      if (!['swing', 'fire', 'summon'].includes(String(action.kind)))
        error('action.kind', 'Unknown item action');
      if (action.kind === 'summon' && (!Number.isInteger(action.boot) || Number(action.boot) < 1))
        error('action.boot', 'Expected a positive number of ticks');
    }
  }
  return issues;
}

export function pairProblems({ file, animFile, body, moves }: Pair): Problem[] {
  const issues = bodyProblems(body, moves, file);
  const names = Object.keys(moves);
  if (body.projectileKind === 'burst') {
    const hits = moves.airborne?.keyframes[0]?.hitbubbles;
    const hit = Array.isArray(hits) ? hits[0] : undefined;
    if (
      !hit ||
      ![hit.damage, hit.angle, hit.knockback, hit.growth, hit.radius].every(Number.isFinite) ||
      Number(hit.radius) <= 0 ||
      !Array.isArray(hit.color) ||
      hit.color.length !== 4 ||
      !hit.color.every(Number.isFinite) ||
      (hit.effect !== 'fire' && hit.effect !== 'electric')
    ) {
      issues.push({
        file: animFile,
        move: 'airborne',
        keyframe: 0,
        path: 'hitbubbles.0',
        severity: 'error',
        message:
          'A burst needs an opening hit with damage, angle, knockback, growth, positive radius, four color channels and a fire or electric effect',
      });
    }
  }
  for (const name of requiredMoves(body)) {
    if (!Object.hasOwn(moves, name))
      issues.push({
        file: animFile,
        move: name,
        message: 'Missing required animation "' + name + '"',
        severity: 'error',
        keyframe: -1,
      });
  }
  for (const [move, animation] of Object.entries(moves)) {
    try {
      for (const issue of lintAnimation(body, animation, names))
        issues.push({ ...issue, file: animFile, move });
      if (animation.keyframes.length < 2 || !Array.isArray(animation.keyframes[0]?.hurtbubbles))
        issues.push({
          file: animFile,
          move,
          keyframe: 0,
          severity: 'error',
          message: 'Expected an opening pose and a destination',
        });
    } catch (error) {
      issues.push({
        file: animFile,
        move,
        keyframe: -1,
        severity: 'error',
        message: String(error),
      });
    }
  }
  return issues;
}

type TargetKind = 'shot' | 'burst' | 'npc' | 'item';
interface Dependency {
  path: string;
  name: unknown;
  kind: TargetKind;
  move?: string;
  keyframe: number;
}

function dependencies(pair: Pair): Dependency[] {
  const { body } = pair;
  const links: Dependency[] = [];
  const check = (path: string, name: unknown, kind: TargetKind, move?: string, keyframe = -1) => {
    links.push({ path, name, kind, move, keyframe });
  };
  const action = record(body.action);
  if (action.kind === 'fire')
    check('action.projectile.name', record(action.projectile).name, 'shot');
  if (Array.isArray(action.boots))
    action.boots.forEach((entry, i) =>
      check('action.boots.' + i + '.npc', record(entry).npc, 'npc')
    );
  const brain = record(body.brain);
  if (brain.kind === 'guard') check('brain.calls.npc', record(brain.calls).npc, 'npc');
  const { menu } = record(body.prints);
  if (Array.isArray(menu))
    menu.forEach((entry, i) => check('prints.menu.' + i + '.name', record(entry).name, 'item'));
  if (Array.isArray(body.contents))
    body.contents.forEach((entry, i) => {
      const { items, burst } = record(entry);
      if (Array.isArray(items))
        items.forEach((item, j) => check('contents.' + i + '.items.' + j, item, 'item'));
      if (burst !== undefined) check('contents.' + i + '.burst', burst, 'burst');
    });
  for (const field of ['trap', 'bomb'])
    if (body[field]) check(field + '.burst', record(body[field]).burst, 'burst');
  for (const [move, animation] of Object.entries(pair.moves))
    animation.keyframes.forEach((frame, k) => {
      if (frame.start === 'fireShot') check('shot.name', record(frame.shot).name, 'shot', move, k);
    });
  return links;
}

export function dependencyProblems(pair: Pair, bodies: readonly EntityData[]): Problem[] {
  const issues: Problem[] = [];
  for (const { path, name, kind, move, keyframe } of dependencies(pair)) {
    const target = bodies.find((body) => body.name === name);
    if (
      target &&
      (kind === 'shot' || kind === 'burst'
        ? kindOf(target) === 'projectile' &&
          (target.projectileKind === undefined || target.projectileKind === kind)
        : kindOf(target) === kind)
    )
      continue;
    issues.push({
      file: move ? pair.animFile : pair.file,
      path,
      move,
      keyframe,
      severity: 'error',
      message: 'Unknown ' + kind + ' "' + String(name) + '"',
    });
  }
  return issues;
}

export function readProject(
  files: Map<string, string>,
  live?: Partial<Pair> & { stageFile?: string; stage?: StageDocument | null; standalone?: boolean }
): Project {
  const project: Project = { pairs: [], stages: new Map(), problems: [] };
  const { pairs, stages, problems } = project;
  const fail = (file: string, message: string) =>
    problems.push({ file, message, keyframe: -1, severity: 'error' });
  // The game parses JSONC, but looks up exact .json filenames on disk.
  const checkFilename = (file: string, expected: string) => {
    if (!live?.standalone && file !== expected)
      problems.push({
        file,
        severity: 'warn',
        keyframe: -1,
        message: 'The game looks for ' + expected,
      });
  };
  // Report ambiguous filenames on both sides so a scoped check cannot
  // silently choose one of two animation maps or stage files.
  const canonical = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const file of files.keys()) {
    const stem = dataFileKey(file);
    const other = canonical.get(stem);
    if (other) {
      conflicts.add(other);
      conflicts.add(file);
    } else canonical.set(stem, file);
  }
  for (const file of conflicts) fail(file, 'Multiple data files with the same stem');
  const paired = new Set<string>();
  for (const [file, content] of files) {
    let current = file;
    try {
      if (isStageDataFile(file)) {
        const result =
          live?.stageFile === file && live.stage
            ? { document: live.stage, issues: validateStageDocument(live.stage) }
            : parseStageDocument(content);
        if (result.document) {
          stages.set(file, result.document);
          checkFilename(file, stripDataExtension(file) + '.json');
        }
        for (const issue of result.issues)
          problems.push({ ...issue, file, keyframe: -1, severity: 'error' });
      } else if (isCharacterDataFile(file)) {
        const animFile = findAnimationFile(file, (name) => files.has(name));
        paired.add(animFile);
        const selected = live?.file === file;
        const body = selected && live.body ? live.body : parseCharacterDocument(content);
        current = animFile;
        const text = files.get(animFile);
        if (text === undefined && !(selected && live.moves))
          fail(animFile, 'Missing animation file for ' + file);
        const moves =
          selected && live.moves
            ? live.moves
            : text === undefined
              ? {}
              : parseAnimationDocument(text);
        const stem = body.name.toLowerCase();
        checkFilename(file, stem + '.json');
        if (text !== undefined) checkFilename(animFile, stem + '_anim.json');
        const duplicate = pairs.find((p) => p.body.name.toLowerCase() === body.name.toLowerCase());
        if (duplicate) {
          const message = 'Duplicate entity name "' + body.name + '"';
          fail(duplicate.file, message);
          fail(file, message);
        }
        pairs.push({ file, animFile, body, moves });
      }
    } catch (error) {
      fail(current, error instanceof Error ? error.message : String(error));
    }
  }
  for (const file of files.keys())
    if (
      !isStageDataFile(file) &&
      /_anim\.jsonc?$/i.test(file) &&
      !paired.has(file) &&
      !conflicts.has(file)
    )
      fail(file, 'No matching body or duplicate animation file');
  const bodies = pairs.map((p) => p.body);
  for (const pair of pairs)
    problems.push(...pairProblems(pair), ...dependencyProblems(pair, bodies));
  return project;
}

export interface SearchRow {
  file: string;
  entity: string;
  kind: Kind;
  move?: string;
  keyframe?: number;
  duration?: number;
  reference?: boolean;
  selection?: StageSelection;
  detail: string;
  severity?: LintIssue['severity'];
}

export function projectRows(project: Project): SearchRow[] {
  const rows: SearchRow[] = [];
  for (const pair of project.pairs) {
    const { body, moves, file } = pair;
    const base = { file, entity: body.name, kind: kindOf(body) } as const;
    rows.push({
      ...base,
      detail: [
        body.category,
        body.projectileKind,
        record(body.brain).kind,
        record(body.model).name,
        Object.keys(moves).length + ' moves',
      ]
        .filter(Boolean)
        .join(' · '),
    });
    for (const { path, name, move, keyframe } of dependencies(pair))
      rows.push({ ...base, move, keyframe, reference: true, detail: path + ' → ' + String(name) });
    for (const { field, target } of bodyLinks(body))
      rows.push({ ...base, reference: true, detail: field + ' → ' + target });
    for (const bone of body.hurtbubbles)
      if (Array.isArray(bone.prefab?.models)) {
        for (const model of bone.prefab.models)
          if (model?.name)
            rows.push({ ...base, reference: true, detail: bone.name + ' → ' + model.name });
      }
    for (const [move, animation] of Object.entries(moves)) {
      const { duration, windows } = frameData(animation);
      rows.push({
        ...base,
        move,
        duration,
        detail: [
          animation.type,
          duration + 'f',
          windows.length ? 'hits ' + windows.map((w) => w.first + '–' + w.last).join(', ') : '',
        ]
          .filter(Boolean)
          .join(' · '),
      });
      for (const { field, value, keyframe } of moveEvents(animation))
        rows.push({ ...base, move, keyframe, reference: true, detail: field + ' → ' + value });
      for (const { field, target, keyframe } of moveLinks(animation))
        rows.push({ ...base, move, keyframe, reference: true, detail: field + ' → ' + target });
    }
  }
  for (const [file, stage] of project.stages) {
    const base = {
      file,
      entity: stage.name || stripDataExtension(file.slice(7)),
      kind: 'stage' as const,
    };
    rows.push({ ...base, detail: file });
    const models = new Map(
      stage.scene.models?.map((item) => [item.id, item.name ?? item.primitive?.type])
    );
    for (const { selection, badge, label } of stageSceneItems(stage)) {
      if (selection.kind === 'stage') continue;
      const model = selection.kind === 'model' ? models.get(label) : undefined;
      rows.push({
        ...base,
        reference: true,
        selection,
        detail: [badge, label, model].filter(Boolean).join(' · '),
      });
    }
  }
  return rows;
}

export function problemRows(project: Project): SearchRow[] {
  return project.problems.map(({ file, move, keyframe, message, path, severity }) => {
    const pair = project.pairs.find((p) => p.file === file || p.animFile === file);
    return {
      file: pair?.file ?? file,
      entity: pair?.body.name ?? file,
      kind: pair ? kindOf(pair.body) : isStageDataFile(file) ? 'stage' : 'fighter',
      move,
      keyframe,
      detail: (path ? path + ' · ' : '') + message,
      severity,
    };
  });
}

export const matchesRow = (row: SearchRow, query: string) => {
  const text = [row.file, row.entity, row.kind, row.move, row.detail, row.severity]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((part) => text.includes(part));
};

/** Typed spawn edges, including unresolvable destinations, for navigation and scripts. */
export function entityLinks(pairs: Pair[], entity: string) {
  return pairs.flatMap((source) =>
    dependencies(source).flatMap((link) => {
      if (typeof link.name !== 'string' || (source.body.name !== entity && link.name !== entity))
        return [];
      const target = pairs.find((p) => p.body.name === link.name);
      return [
        {
          ...link,
          from: source.body.name,
          to: link.name,
          source: source.file,
          destination: target?.file,
        },
      ];
    })
  );
}
