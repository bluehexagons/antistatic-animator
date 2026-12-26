import { readFileSync, statSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Ajv } from 'ajv';
import { kindOf, readProject, type Project } from '../animator/project';
import { writeFileAtomic } from '../storage/atomic-write';
import { workspace } from '../storage/workspace';
import { reachable, scaled, type Adventure, type Scale, type Source } from './data';

function asset(root: string, name: string) {
  const file = join(realpathSync(root), 'app/assets', name);
  if (realpathSync(file) !== file || !statSync(file).isFile())
    throw Error('Expected regular file ' + name);
  return file;
}
export function loadAdventure(root: string): Source {
  const raw = readFileSync(asset(root, 'adventure.json'), 'utf8');
  const schema = readFileSync(asset(root, 'adventure.schema.json'), 'utf8');
  return {
    data: JSON.parse(raw),
    schema: JSON.parse(schema),
    revision: createHash('sha256').update(raw).update(schema).digest('hex'),
  };
}
export function checkLinks(d: Adventure, project: Project) {
  function unique(keys: string[], label: string) {
    if (keys.length !== new Set(keys).size) throw Error('Duplicate ' + label);
  }
  const { nodes } = d.campaign;
  unique(
    d.encounters.map((e) => e.id),
    'encounter'
  );
  unique(
    nodes.map((n) => n.id),
    'node'
  );
  unique(
    nodes.map((n) => n.encounter),
    'checkpoint encounter'
  );
  const opened = new Set<string>();
  for (let i = 0; i < nodes.length; i++) for (const n of reachable(nodes, opened)) opened.add(n.id);
  for (const n of nodes)
    if (
      !d.encounters.some((e) => e.id === n.encounter) ||
      ![n.id, ...n.after, ...(n.requires ?? [])].every((k) => opened.has(k))
    )
      throw Error('Missing or unreachable link at ' + n.id);
  const entity = (name: string, kind: string) => {
    const pair = project.pairs.find((p) => p.body.name === name && kindOf(p.body) === kind);
    if (!pair || (kind === 'projectile' && pair.body.projectileKind !== 'shot'))
      throw Error('Unknown ' + kind + ' ' + name);
    return pair;
  };
  const abilities = (keys: string[] = []) => {
    for (const key of keys)
      if (!Object.hasOwn(d.abilities, key)) throw Error('Unknown ability ' + key);
  };
  for (const rule of Object.values(d.abilities)) {
    if (rule.held) entity(rule.held, 'item');
    for (const a of rule.actions) {
      const kind = new Map([
        ['shot', 'projectile'],
        ['equip', 'item'],
        ['summon', 'npc'],
      ]).get(a.type);
      if (kind) entity(a.name!, kind);
    }
  }
  for (const v of Object.values(d.variants)) {
    const p = entity(v.base, 'fighter');
    for (const moves of Object.entries(v.moves ?? {}))
      for (const key of moves)
        if (!Object.hasOwn(p.moves, key)) throw Error('Unknown move ' + key + ' for ' + v.base);
    for (const a of v.attachments ?? []) {
      const models = p.body.hurtbubbles.find((b) => b.name === a.bone)?.prefab?.models;
      if (!models || (a.replace !== undefined && !models[a.replace]))
        throw Error('Missing model socket on ' + a.bone);
    }
    abilities(v.abilities);
  }
  for (const { id, stage, fight: f } of d.encounters) {
    const fail = (why: string) => {
      throw Error(id + ' · ' + why);
    };
    if (![...project.stages.values()].some((s) => s.name === stage)) fail('Unknown stage ' + stage);
    if (f.goal === 'protect' && !f.ally) fail('Choose an ally');
    if (f.goal === 'reach' && !f.beacon) fail('Place a beacon');
    if (['protect', 'survive'].includes(f.goal) && !f.timeLimit) fail('Set time limit');
    if (f.ally) entity(f.ally.name, 'npc');
    for (const n of f.items?.names ?? []) entity(n, 'item');
    for (const p of f.pickups ?? []) entity(p.name, 'item');
    unique(
      (f.pickups ?? []).map((p) => p.id),
      'pickup in ' + id
    );
    unique(
      (f.phases ?? []).map((p) => p.id),
      'phase in ' + id
    );
    if (f.phases?.some((phase, i) => i > 0 && phase.damage <= f.phases![i - 1].damage))
      fail('Phase thresholds must increase');
    for (const p of f.phases ?? []) abilities(p.abilities);
    const bases = (f.player?.variants ?? []).map((name) => {
      if (!Object.hasOwn(d.variants, name)) fail('Unknown player variant ' + name);
      return d.variants[name].base;
    });
    unique(bases, 'player variant for the same fighter in ' + id);
    for (const c of [f.player, ...(f.fighters ?? [])]) {
      if (c?.equip) entity(c.equip, 'item');
      abilities(c?.abilities);
    }
    for (const a of f.fighters ?? []) {
      entity(a.character, 'fighter');
      if (a.variant && d.variants[a.variant]?.base !== a.character)
        fail('Check variant ' + a.variant);
    }
    for (const w of f.waves ?? []) for (const n of w.npcs) entity(n.name, 'npc');
    for (let i = 0; i < 6; i++) {
      const active = (v: { enabled?: Scale }) => scaled(v.enabled ?? 1, i) !== 0;
      if (f.phases?.length && !f.fighters?.some((a) => active(a) && a.marked))
        fail('A phase needs a marked fighter');
      let marked = f.fighters?.some((a) => active(a) && a.marked);
      for (const [j, w] of (f.waves ?? []).filter(active).entries()) {
        const group = w.npcs.filter(active);
        const count = group.reduce((sum, n) => sum + scaled(n.count, i), 0);
        if (!count || count > 8 || (!j && w.left !== undefined)) fail('Check wave ' + (j + 1));
        marked ||= group.some((n) => n.marked);
      }
      if (f.goal === 'defeat' && !marked) fail('Mark an enemy for each difficulty and party size');
      if (f.goal === 'break' && !f.targets?.some(active)) fail('Place targets');
    }
  }
}
export function saveAdventure(root: string, data: Adventure, revision: string, write = true) {
  const current = loadAdventure(root);
  if (current.revision !== revision)
    throw Error('Adventure changed on disk. Reopen before editing.');
  const validate = new Ajv().compile(current.schema);
  if (!validate(data))
    throw Error(validate.errors?.map((e) => e.instancePath + ' ' + e.message).join('\n'));
  checkLinks(data, readProject(workspace(root).files));
  if (write) {
    if (loadAdventure(root).revision !== revision)
      throw Error('Adventure changed during validation');
    writeFileAtomic(asset(root, 'adventure.json'), JSON.stringify(data, null, 2) + '\n');
    return loadAdventure(root);
  }
  return current;
}
