import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Ajv } from 'ajv';
import { kindOf, readProject, type Project } from '../animator/project';
import { writeFileAtomic } from '../storage/atomic-write';
import { workspace } from '../storage/workspace';
import { catalog, regular } from './catalog';
import {
  medalGoals,
  playable,
  reachable,
  scaled,
  type Catalog,
  type Fight,
  type Adventure,
  type Scale,
  type Source,
} from './data';

function asset(root: string, name: string) {
  const file = join(realpathSync(root), 'app/assets', name);
  return regular(file);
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
function validateFields(data: Adventure, schema: Source['schema']) {
  const validate = new Ajv().compile(schema);
  if (!validate(data))
    throw Error(validate.errors?.map((e) => e.instancePath + ' ' + e.message).join('\n'));
}

// Protect the recursive inspector. Leave loadAdventure available for CLI repair patches.
export function openAdventure(root: string): Source {
  const source = loadAdventure(root);
  validateFields(source.data, source.schema);
  return {
    ...source,
    catalog: { ...catalog(root), itemMoves: source.schema.definitions?.itemMove?.enum },
  };
}

export function checkLinks(d: Adventure, raw: Project, assets: Catalog = {}) {
  const project = playable(raw, assets);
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
  const hasMove = (p: Project['pairs'][number], name: string) =>
    Object.hasOwn(p.moves, name) || (p.body.itemGrip && assets.itemMoves?.includes(name));
  const abilities = (keys: string[] = [], bases: string[], fight?: Fight, granted?: string) => {
    for (const key of keys) {
      if (!Object.hasOwn(d.abilities, key)) throw Error('Unknown ability ' + key);
      const rule = d.abilities[key];
      if (
        rule.phase &&
        fight &&
        (granted ? rule.phase !== granted : !fight.phases?.some((p) => p.id === rule.phase))
      )
        throw Error(key + ' cannot run in phase ' + rule.phase);
      const users = bases
        .map((base) => entity(base, 'fighter'))
        .filter((user) => !rule.move || hasMove(user, rule.move));
      if (!users.length) throw Error('Unknown move ' + rule.move + ' for ' + bases.join(', '));
      for (const action of rule.actions)
        if (action.type === 'move')
          for (const user of users)
            if (!hasMove(user, action.name!))
              throw Error('Unknown move ' + action.name + ' for ' + user.body.name);
    }
  };
  for (const rule of Object.values(d.abilities)) {
    if (rule.held) entity(rule.held, 'item');
    for (const a of rule.actions) {
      if (a.type === 'sound' && assets.sounds && !assets.sounds.includes(a.name!))
        throw Error('Unknown sound ' + a.name);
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
      if (assets.models && !assets.models.includes(a.model))
        throw Error('Unknown model ' + a.model);
      const models = p.body.hurtbubbles.find((b) => b.name === a.bone)?.prefab?.models;
      if (!models || (a.replace !== undefined && !models[a.replace]))
        throw Error('Missing model socket on ' + a.bone);
    }
    abilities(v.abilities, [v.base]);
  }
  for (const { id, kind, stage, level, fight: f, score, medals, fighterMedals } of d.encounters) {
    const fail = (why: string) => {
      throw Error(id + ' · ' + why);
    };
    if (!!stage === !!level) fail('Choose a stage or a level');
    if (level) {
      if (f.entrances?.length !== 4) fail('Provide four level entrances');
      if (!level.pieces.some((p) => p.kind === 'girder' || p.kind === 'pier'))
        fail('Add a solid landing');
      const extents = level.pieces.map(({ kind, left, right, y, travel }) => {
        if (right - left < 60 || (travel && right - left > 180)) fail('Check platform width');
        if ((kind === 'lift') !== !!travel || (travel && !travel.x && !travel.y))
          fail('Only lifts require travel');
        const dx = travel?.x ?? 0,
          dy = travel?.y ?? 0;
        return {
          x0: Math.min(left, left + dx),
          x1: Math.max(right, right + dx),
          y0: Math.min(y, y + dy),
          y1: Math.max(y, y + dy) + (kind === 'pier' ? 58 : kind === 'girder' ? 33 : 0),
        };
      });
      for (const [i, a] of extents.entries()) {
        if (
          extents
            .slice(0, i)
            .some((b) => a.x1 >= b.x0 && b.x1 >= a.x0 && a.y1 >= b.y0 && b.y1 >= a.y0)
        )
          fail('Overlapping level pieces');
      }
    }
    if (stage && ![...project.stages.values()].some((s) => s.name === stage))
      fail('Unknown stage ' + stage);
    if (kind === 'minigame' && nodes.some((n) => n.encounter === id))
      fail('Mini-games must be standalone');
    const high = score === 'distance' || score === 'points';
    for (const name of Object.keys(fighterMedals ?? {})) entity(name, 'fighter');
    const overrides = Object.values(fighterMedals ?? {});
    for (const limits of [medals, ...overrides])
      if (limits?.some((v, i) => i > 0 && (high ? v <= limits[i - 1] : v >= limits[i - 1])))
        fail('Medal thresholds must get harder');
    if (f.dropStart && !f.entrances?.length) fail('Drop start needs entrances');
    if (f.relay && f.goal !== 'route') fail('Relay requires a route');
    if ((f.goal === 'sport') !== Boolean(f.sport) || (high && !f.sport))
      fail('Specify sport rules and goal together');
    if (f.sport) {
      const { mode, charge, travel, maxHits } = f.sport;
      const deck = level?.pieces.find((p) => p.kind === 'girder' || p.kind === 'pier');
      if (!level || !deck || deck.y !== 0) fail('Sports need a level with a solid deck at zero');
      else if (mode === 'egg') {
        if (
          deck.left > -220 ||
          deck.right < 220 ||
          level.pieces.some((p) => p !== deck && (p.kind !== 'walk' || p.y >= 0))
        )
          fail('Cover the egg drop zone with a deck and use fixed grating for shelves');
      } else if (deck.left !== -220 || deck.right !== 220 || level.pieces.length !== 1)
        fail('Sport equipment needs one clear deck from -220 to 220');
      if (
        !f.timeLimit ||
        kind !== 'minigame' ||
        f.fighters?.length ||
        f.waves?.length ||
        f.targets?.length
      )
        fail('Sports require a timed mini-game without other actors');
      if (score !== (mode === 'volley' ? 'time' : mode === 'launch' ? 'distance' : 'points'))
        fail('Wrong sport score');
      if (charge && maxHits && (maxHits - 1) * 14 >= charge) fail('Impossible launch hit count');
      if (mode === 'launch' ? !charge : Boolean(charge || travel || maxHits))
        fail('Check launch charge and flight time');
    }
    for (const target of f.targets ?? []) {
      if (target.fighter) entity(target.fighter, 'fighter');
      if (target.fade && f.goal !== 'route') fail('Fading requires a route');
      if (target.shot) entity(target.shot, 'projectile');
      if (f.goal === 'route' && target.shot) fail('Route markers cannot require a shot');
      if (f.goal !== 'route' && target.grounded) fail('Grounded markers require a route');
      if (target.round && !['break', 'route'].includes(f.goal))
        fail('Rounds require break or route');
    }
    if (f.goal === 'repair') {
      if (!f.ally || !f.repair || !f.timeLimit)
        fail('Specify an ally, repair settings and time limit');
      if (!f.player?.equip || entity(f.player.equip, 'item').body.category === 'consumable')
        fail('Equip a holdable repair item');
    } else if (f.repair) fail('Repair settings require a repair goal');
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
    const roster = project.pairs
      .filter((p) => kindOf(p.body) === 'fighter')
      .map((p) => p.body.name);
    abilities(f.player?.abilities, roster, f);
    const bases = (f.player?.variants ?? []).map((name) => {
      if (!Object.hasOwn(d.variants, name)) fail('Unknown player variant ' + name);
      abilities(d.variants[name].abilities, [d.variants[name].base], f);
      return d.variants[name].base;
    });
    unique(bases, 'player variant for the same fighter in ' + id);
    for (const c of [f.player, ...(f.fighters ?? [])]) {
      if (c?.equip) entity(c.equip, 'item');
    }
    for (const a of f.fighters ?? []) {
      if (a.character !== 'Mirror') entity(a.character, 'fighter');
      const users = a.character === 'Mirror' ? roster : [a.character];
      if (a.variant && d.variants[a.variant]?.base !== a.character)
        fail('Check variant ' + a.variant);
      if (a.variant) abilities(d.variants[a.variant].abilities, [a.character], f);
      abilities(a.abilities, users, f);
      if (a.marked) for (const p of f.phases ?? []) abilities(p.abilities, users, f, p.id);
    }
    for (const w of f.waves ?? []) for (const n of w.npcs) entity(n.name, 'npc');
    for (let i = 0; i < 6; i++) {
      const active = (v: { enabled?: Scale }) => scaled(v.enabled ?? 1, i) !== 0;
      if (level) {
        const spots = [
          ...(f.entrances ?? []),
          ...(f.targets ?? []).filter((t) => t.grounded && active(t)),
        ];
        for (const point of spots) {
          const x = scaled(point.x, i),
            y = scaled(point.y, i);
          if (
            !level.pieces.some(
              (p) =>
                p.kind !== 'lift' &&
                x >= p.left &&
                x <= p.right &&
                ('grounded' in point ? y === p.y : y < p.y)
            )
          )
            fail('Missing landing under entrance or pad');
        }
      }
      if (f.phases?.length && !f.fighters?.some((a) => active(a) && a.marked))
        fail('A phase needs a marked fighter');
      let marked = f.fighters?.some((a) => active(a) && a.marked);
      if (f.repair && f.timeLimit && scaled(f.repair.ticks, i) > scaled(f.timeLimit, i))
        fail('Repair takes longer than the time limit');
      // At full speed the core travels 36 units/tick for 76 ticks, plus any starting offset.
      const launchLimit = Math.round((36 * 76 + (f.sport?.travel ?? 0)) / 10);
      if (f.sport?.mode === 'launch' && scaled(f.sport.target, i) > launchLimit)
        fail('Impossible launch distance');
      for (const limits of i < 3 ? [medals, ...overrides] : [medals]) {
        if (!limits) continue;
        const source = high ? f.sport?.target : f.timeLimit;
        if (!source || score === 'damage' || kind !== 'minigame')
          fail('Medals require a timed or scored mini-game');
        const basis = scaled(source!, i);
        const goals = medalGoals(limits, basis, high);
        if (high ? goals[0] < basis : goals[0] > basis || goals[3] < 1)
          fail('Medal outside the scoring range');
        if (score === 'distance' && goals[3] > launchLimit) fail('Impossible launch distance');
      }
      if (f.sport?.charge && f.timeLimit && f.sport.charge + 80 > scaled(f.timeLimit, i))
        fail('Check launch charge and flight time');
      if (
        f.targets?.some((t) => t.fighter) &&
        roster.some(
          (name) => !f.targets?.some((t) => active(t) && (!t.fighter || t.fighter === name))
        )
      )
        fail('Missing fighter route');
      const waves = (f.waves ?? []).filter(active);
      for (const [j, w] of waves.entries()) {
        const group = w.npcs.filter(active);
        if (
          w.repeat &&
          (f.goal === 'defeat' ||
            j !== waves.length - 1 ||
            w.left !== undefined ||
            group.some((n) => n.marked))
        )
          fail('Only a final, unmarked wave without a left condition can repeat outside defeat');
        const count = group.reduce((sum, n) => sum + scaled(n.count, i), 0);
        if (!count || count > 8 || (!j && w.left !== undefined)) fail('Check wave ' + (j + 1));
        marked ||= group.some((n) => n.marked);
      }
      if (f.goal === 'defeat' && !marked) fail('Mark an enemy for each difficulty and party size');
      if ((f.goal === 'break' || f.goal === 'route') && !f.targets?.some(active))
        fail('Place targets');
    }
  }
}
export function saveAdventure(root: string, data: Adventure, revision: string, write = true) {
  const current = loadAdventure(root);
  if (current.revision !== revision)
    throw Error('Adventure changed on disk. Reopen before editing.');
  validateFields(data, current.schema);
  const assets = { ...catalog(root), itemMoves: current.schema.definitions?.itemMove?.enum };
  checkLinks(data, readProject(workspace(root).files), assets);
  if (write) {
    if (loadAdventure(root).revision !== revision)
      throw Error('Adventure changed during validation');
    writeFileAtomic(asset(root, 'adventure.json'), JSON.stringify(data, null, 2) + '\n');
    return { ...loadAdventure(root), catalog: assets };
  }
  return { ...current, catalog: assets };
}
